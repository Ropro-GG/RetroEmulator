# gui_app.py - Punto de entrada de RetroEmulator.
# Crea la ventana con pywebview, carga ui/index.html y publica la clase API.
# Cada método público de API se puede llamar desde JavaScript como
# window.pywebview.api.nombre_del_metodo(...), y su resultado vuelve como una promesa.
# Esta clase casi no tiene lógica: valida lo básico y delega en los módulos de nucleo/.
import time
_INICIO = time.monotonic()   # para el modo medición (RETRO_TIEMPOS=1): cuenta desde antes de cargar las librerías
import html
import webview
from webview import FileDialog
import json
import os
import threading
from concurrent.futures import ThreadPoolExecutor
import time
import sys
import webbrowser
from urllib.parse import urlparse

from nucleo import boxart, catalogo, db_local, gifs, imagenes, launcher, noticias, ra_client, scanner
from nucleo.cloud_client import CloudClient, clave_juego
from nucleo.db_local import LocalDB
from nucleo.llamadas_cloud import Llamadas

VERSION = "BETA v1"
DESARROLLADOR = "Rocco Flores"
URL_GITHUB = "https://github.com/Ropro-GG/RetroEmulator"
HOSTS_PERMITIDOS = {"github.com", "retroachievements.org"} | noticias.HOSTS | catalogo.HOSTS

# Métodos que la interfaz puede llamar. Los que empiezan con "_" no se exponen a JavaScript.

def html_aviso_logro(logro):
    """Página del aviso que aparece encima del juego. Todo lo que llega de RetroAchievements se escapa."""
    e = lambda v: html.escape(str(v or ""))
    trofeo = ('<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#66FCF1" stroke-width="2" stroke-linecap="round" '
              'stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" /><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" /></svg>')   # trophy de ui/iconos.svg (Lucide, ISC)
    imagen = f'<img src="{e(logro.get("badge_url"))}" alt="">' if logro.get("badge_url") else trofeo
    titulo = "Logro desbloqueado (hardcore)" if logro.get("hardcore") else "Logro desbloqueado"
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
html, body {{ margin: 0; background: transparent; overflow: hidden; font-family: sans-serif; }}
.aviso {{ box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 372px; height: 88px; margin: 4px; padding: 12px 14px;
  background: linear-gradient(135deg, #1F2833, #0B0C10); border: 1px solid #45A29E; border-radius: 14px; animation: entra .35s ease-out; }}
.img {{ display: flex; align-items: center; justify-content: center; width: 56px; height: 56px; flex-shrink: 0; border-radius: 10px;
  background: #0B0C10; border: 1px solid #66FCF1; font-size: 26px; overflow: hidden; }}
.img img {{ width: 100%; height: 100%; object-fit: cover; }}
.txt {{ flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }}
small {{ color: #66FCF1; font-size: 10px; text-transform: uppercase; letter-spacing: .06em; }}
strong, span.j {{ white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}
strong {{ color: #fff; font-size: 15px; }} span.j {{ color: #7d8590; font-size: 12px; }}
.pts {{ flex-shrink: 0; padding: 4px 9px; border-radius: 999px; background: rgba(102,252,241,.15); color: #66FCF1; font-weight: bold; font-size: 13px; }}
@keyframes entra {{ from {{ opacity: 0; transform: translateX(40px); }} }}
</style></head><body><div class="aviso"><div class="img">{imagen}</div>
<div class="txt"><small>{titulo}</small><strong>{e(logro.get("titulo"))}</strong><span class="j">{e(logro.get("juego"))}</span></div>
<span class="pts">+{int(logro.get("puntos") or 0)} pts</span></div></body></html>"""

class API:
    # Crea los servicios una sola vez; la ventana se asigna después con set_window.
    def __init__(self):
        self.db = LocalDB()
        self.cloud = CloudClient()
        self._llamadas = Llamadas(self.cloud)   # '_' = no se expone al JS
        self._llaves = self.cloud.llaves
        self.window = None
        self._juegos_activos = 0          # emuladores abiertos desde el launcher
        self._imagen_elegida = ""         # archivo que elegiste para enviar o convertir en sticker
        self._imagen_publicacion = ""     # imagen elegida para la publicación que estás escribiendo
        self._imagen_comunidad = ""       # imagen para una publicación en la comunidad de un juego
        self._imagenes_guia = []          # imágenes elegidas para la guía que estás escribiendo
        self._lock_juegos = threading.Lock()
        self._hilo_logros = None          # vigía de logros nuevos mientras hay un juego abierto
        self._hilo_latido = None          # avisa "sigo conectado" cada minuto
        self._estado_elegido = "en_linea" # el que elegiste; el publicado puede ser "ausente" si estás inactivo

    # Guarda la ventana: hace falta para abrir los selectores de archivos.
    def set_window(self, window):
        self.window = window

    def _establecer_cuenta(self, resultado):
        """Registra qué cuenta está activa para separar los datos por cuenta en este equipo."""
        if resultado and resultado.get("exito"):
            uid = (resultado.get("usuario") or {}).get("id")
            if uid:
                db_local.establecer_usuario(uid)
                if db_local.adoptar_datos_antiguos(uid):
                    ra_client.adoptar_credenciales_antiguas(uid)

    # Crea la cuenta y la deja activa en este equipo.
    def registrar_usuario(self, email, password, username):
        resultado = self.cloud.registrar_usuario(email, password, username)
        self._establecer_cuenta(resultado)
        return resultado

    def _limpiar_presencia_vieja(self, resultado):
        """Al entrar, borra un 'jugando ahora' que haya quedado colgado (por ejemplo tras un cierre brusco)."""
        if resultado and resultado.get("exito") and self._juegos_activos == 0:
            threading.Thread(target=self.cloud.limpiar_jugando, daemon=True).start()

    # Entra con correo y contraseña; "recordar" inicia la confirmación por correo.
    def iniciar_sesion(self, email, password, recordar=False):
        resultado = self.cloud.iniciar_sesion(email, password, recordar)
        self._establecer_cuenta(resultado)
        self._limpiar_presencia_vieja(resultado)
        return resultado

    # Verifica el código del correo para recordar la sesión en este equipo.
    def confirmar_recordar(self, codigo):
        return self.cloud.confirmar_recordar(codigo)

    # Pide otro código de confirmación.
    def reenviar_codigo_recordar(self):
        return self.cloud.reenviar_codigo_recordar()

    # Al abrir la app, entra solo si había una sesión recordada y sigue siendo válida.
    def restaurar_sesion(self):
        resultado = self.cloud.restaurar_sesion()
        self._establecer_cuenta(resultado)
        self._limpiar_presencia_vieja(resultado)
        return resultado

    # Sale de la cuenta y olvida lo que dependía de ella.
    def cerrar_sesion(self):
        resultado = self.cloud.cerrar_sesion()
        db_local.establecer_usuario("")   # nada de la cuenta anterior queda activo
        self._imagen_elegida = ""
        self._imagen_publicacion = ""
        self._llaves.olvidar_en_pantalla()     # una frase en pantalla no debe pasar a otra cuenta
        self._llaves.adjuntos.clear()
        return resultado

    # Si esta cuenta ya tiene sus llaves en este equipo o falta crearlas o recuperarlas.
    def llaves_estado(self):
        return self._llaves.estado()

    # Crea una frase de recuperación para mostrarla; reemplazar=True es para quien la perdió.
    def llaves_generar(self, reemplazar=False):
        return self._llaves.generar(reemplazar)

    # Activa la frase mostrada, si el usuario la escribe bien.
    def llaves_confirmar(self, texto):
        return self._llaves.confirmar(texto)

    # Trae las llaves a este equipo con una frase ya existente.
    def llaves_recuperar(self, texto):
        return self._llaves.recuperar(texto)

    # Si la llave de un amigo sigue siendo la aceptada, y su código de seguridad.
    def llaves_amigo_estado(self, amigo_id):
        return self._llaves.estado_amigo(amigo_id)

    # Acepta la llave nueva de un amigo, si sigue siendo la del código mostrado.
    def llaves_amigo_aceptar(self, amigo_id, codigo):
        return self._llaves.aceptar_amigo(amigo_id, codigo)

    # Recuerda si comparaste el código de seguridad con ese amigo.
    def llaves_amigo_verificar(self, amigo_id, codigo, verificada):
        return self._llaves.verificar_amigo(amigo_id, codigo, bool(verificada))

    # Muestra la frase de este equipo, después de comprobar la contraseña.
    def llaves_ver_frase(self, password):
        return self._llaves.ver_frase(password)

    # Crea una frase nueva que reemplaza a la actual, después de comprobar la contraseña.
    def llaves_cambiar_frase(self, password):
        return self._llaves.cambiar_frase(password)

    # Olvida la frase al cerrar la ventana que la muestra.
    def llaves_cerrar(self):
        self._llaves.olvidar_en_pantalla()

    # Guarda la frase en pantalla en el archivo que elija el usuario. Solo el usuario decide la ruta.
    def llaves_guardar_archivo(self):
        texto = self._llaves.texto_para_archivo()
        if not texto or not self.window:
            return {"exito": False, "error": "No hay ninguna frase para guardar."}
        ruta = self.window.create_file_dialog(FileDialog.SAVE, save_filename="frase-retroemulator.txt")
        if isinstance(ruta, (list, tuple)):
            ruta = ruta[0] if ruta else ""
        if not ruta:
            return {"exito": False, "error": "cancelado"}
        try:
            fd = os.open(ruta, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(texto)
        except OSError as e:
            return {"exito": False, "error": f"No se pudo guardar el archivo: {e}"}
        return {"exito": True}

    # Perfil propio, o el de otro usuario si se indica su id.
    def obtener_perfil(self, user_id=None):
        return self.cloud.obtener_perfil(user_id)

    # Guarda la biografía y, si se indica, el nombre.
    def actualizar_perfil(self, bio, username=None):
        return self.cloud.actualizar_perfil(bio, username)

    # Cambia el nombre comprobando que no esté ocupado.
    def cambiar_username(self, nuevo_username):
        return self.cloud.cambiar_username(nuevo_username)

    # Guarda el color elegido para el banner (vacío = el de la app)
    def guardar_banner_color(self, color):
        return self.cloud.guardar_banner(color or None)

    def elegir_banner_imagen(self):
        """Elegir una imagen de tu equipo para el banner del perfil."""
        if not self.window:
            return {"exito": False, "error": "Ventana no inicializada."}
        elegido = self.window.create_file_dialog(FileDialog.OPEN, allow_multiple=False,
                                                 file_types=('Imágenes (*.png;*.jpg;*.jpeg;*.webp)', 'Todos los archivos (*.*)'))
        if not elegido:
            return {"exito": False, "cancelado": True}
        return self.cloud.subir_banner(elegido[0])

    def seleccionar_foto_avatar(self):
        """Abre el selector nativo usando FileDialog.OPEN sin advertencias."""
        if not self.window:
            return {"exito": False, "error": "Ventana no inicializada."}
            
        file_types = ('Archivos de Imagen (*.png;*.jpg;*.jpeg;*.webp)', 'Todos los archivos (*.*)')
        result = self.window.create_file_dialog(FileDialog.OPEN, allow_multiple=False, file_types=file_types)
        
        if result and len(result) > 0:
            ruta_imagen = result[0]
            return self.cloud.subir_avatar(ruta_imagen)
        return {"exito": False, "error": "No se seleccionó ninguna imagen."}

    def escanear_roms(self):
        """Lanza el escaneo (juegos + carátulas) en segundo plano."""
        iniciado = scanner.iniciar_escaneo()
        return {"exito": True, "ya_en_curso": not iniciado}

    def obtener_estado_escaneo(self):
        """La interfaz lo consulta periódicamente para mostrar el progreso."""
        return scanner.estado_escaneo()

    def obtener_portada_data_uri(self, ruta_portada):
        """La página se sirve por http y el navegador no le deja abrir file://: la imagen viaja en base64."""
        return boxart.leer_como_data_uri(ruta_portada)

    def obtener_juegos_filtrados(self, texto_busqueda="", consola_id=None):
        """Retorna juegos filtrados por búsqueda y/o consola para pywebview."""
        return self.db.obtener_juegos_filtrados(texto_busqueda, consola_id)

    def obtener_consolas(self):
        """Retorna las consolas registradas para llenar el selector/filtro de la UI."""
        return self.db.obtener_consolas()

    def lanzar_juego(self, game_id, variante=False):
        """'variante' = el usuario ya eligió una versión/disco en el selector."""
        return launcher.ejecutar_juego(
            game_id, al_iniciar=self._al_iniciar_juego, al_cerrar=self._al_cerrar_juego, variante=variante)

    def guardar_partida_interna(self, datos_b64):
        """Emulador de la app: guarda la partida (.sav) mientras se juega."""
        return launcher.guardar_partida_interna(datos_b64)

    def cerrar_juego_interno(self, datos_b64=None):
        """Emulador de la app: el juego se cerró; guarda la partida y suma el tiempo jugado."""
        return launcher.cerrar_interno(datos_b64)

    def _al_iniciar_juego(self, titulo, consola):
        """Avisa a tus amigos a qué jugás (si no lo desactivaste en Privacidad)."""
        with self._lock_juegos:
            self._juegos_activos += 1
            if ra_client.obtener_credenciales() and not (self._hilo_logros and self._hilo_logros.is_alive()):
                self._hilo_logros = threading.Thread(target=self._vigilar_logros, daemon=True)
                self._hilo_logros.start()
        if db_local.obtener_config_usuario("compartir_actividad", "1") == "1":
            self.cloud.establecer_jugando(titulo, consola)
        if db_local.obtener_config_usuario("compartir_historial", "1") == "1":
            identificativo = db_local.obtener_identificativo_por_consola(consola)
            self.cloud.registrar_jugada(identificativo, titulo, consola)

    INTERVALO_LOGROS = 60   # segundos entre consultas a RetroAchievements: es lo que tarda en reflejarse un logro

    def _vigilar_logros(self):
        """Mientras haya un juego abierto, pregunta a RetroAchievements por logros nuevos y los muestra en la app.
        Los que ya tenías al abrir el juego no se anuncian. Al cerrar el último emulador hace una revisión más."""
        vistos, ultima = None, False
        while True:
            try:
                recientes = ra_client.logros_recientes(60)
                if vistos is None:
                    vistos = {l["id"] for l in recientes}
                    self._actualizar_puntos_ra()
                else:
                    nuevos = ra_client.nuevos(recientes, vistos)
                    for logro in nuevos:
                        self._anunciar_logro(logro)
                    if nuevos:
                        self._actualizar_puntos_ra()
            except Exception as e:
                print(f"[LOGROS] No se pudieron revisar los logros: {e}")
            if ultima:
                return
            time.sleep(self.INTERVALO_LOGROS)
            with self._lock_juegos:
                ultima = self._juegos_activos == 0

    DURACION_AVISO = 4   # segundos que el aviso queda sobre el juego

    def _anunciar_logro(self, logro):
        """Si estás mirando la app, el aviso sale en ella; si no, sale encima del juego."""
        try:
            en_la_app = self.window.evaluate_js(f"mostrarLogro({json.dumps(logro)})")
        except Exception:
            en_la_app = False
        if not en_la_app:
            self._aviso_sobre_juego(logro)

    def _aviso_sobre_juego(self, logro):
        """Ventanita sin bordes, siempre encima y que no toma el foco: el juego sigue recibiendo tus controles."""
        try:
            pantalla = webview.screens[0]
            ancho, alto = 380, 96
            aviso = webview.create_window(
                "Logro desbloqueado", html=html_aviso_logro(logro), width=ancho, height=alto,
                x=pantalla.x + pantalla.width - ancho - 24, y=pantalla.y + 24, screen=pantalla,
                frameless=True, easy_drag=False, on_top=True, focus=False, transparent=True, resizable=False, shadow=False)
            time.sleep(self.DURACION_AVISO)
            aviso.destroy()
        except Exception as e:
            print(f"[LOGROS] No se pudo mostrar el aviso sobre el juego: {e}")

    def probar_aviso_logro(self, sobre_el_juego=False):
        """Un aviso de ejemplo. Con sobre_el_juego=True sale en la ventanita que aparece encima de los juegos."""
        logro = {"id": 0, "titulo": "Primer paso", "descripcion": "Así se ve un logro nuevo en la app.", "puntos": 10,
                 "juego": "RetroEmulator", "hardcore": False, "badge_url": ""}
        if sobre_el_juego:
            threading.Thread(target=self._aviso_sobre_juego, args=(logro,), daemon=True).start()
            return None
        return logro

    # Se llama cuando un emulador se cierra (desde el hilo que lo vigila).
    def _al_cerrar_juego(self, titulo, consola, segundos):
        # Solo se borra el aviso cuando ya no queda ningún emulador abierto
        with self._lock_juegos:
            self._juegos_activos = max(0, self._juegos_activos - 1)
            quedan = self._juegos_activos
        if quedan == 0:
            self.cloud.limpiar_jugando()
        if db_local.obtener_config_usuario("compartir_historial", "1") == "1":
            self.cloud.sumar_tiempo(db_local.obtener_identificativo_por_consola(consola), titulo, segundos)
        try:   # el tiempo ya se guardó: la biblioteca muestra la sesión sin tener que recargarla
            if self.window:
                self.window.evaluate_js("alCerrarJuego()")
        except Exception as e:
            print(f"[LAUNCHER] No se pudo actualizar la biblioteca: {e}")

    # --- SOCIAL ---

    # Amigos, solicitudes recibidas y solicitudes enviadas.
    def obtener_social(self):
        return self.cloud.obtener_social()

    def obtener_resumen_social(self):
        """Datos livianos para las insignias: solicitudes pendientes y mensajes sin leer."""
        return self.cloud.resumen_social()

    # --- CHAT ---

    # Lista de chats: último mensaje y cantidad sin leer.
    def obtener_conversaciones(self):
        return self.cloud.obtener_conversaciones()

    # Mensajes de un chat; "antes_id" trae los anteriores a ese mensaje.
    def obtener_mensajes(self, amigo_id, antes_id=None):
        return self.cloud.obtener_mensajes(amigo_id, antes_id)

    # Consulta periódica: mensajes nuevos y cuáles de los míos ya se vieron.
    def sincronizar_chat(self, amigo_id, ultimo_id, ids_pendientes):
        return self.cloud.sincronizar_chat(amigo_id, ultimo_id, ids_pendientes or [])

    # Envía un mensaje de texto.
    def enviar_mensaje(self, amigo_id, texto):
        return self.cloud.enviar_mensaje(amigo_id, texto)

    # --- CHAT: IMÁGENES Y STICKERS ---

    def _elegir_archivo_imagen(self):
        """Selector de imagen compartido. Devuelve (ruta, vista, None) o (None, None, error)."""
        if not self.window:
            return None, None, {"exito": False, "error": "Ventana no inicializada."}
        if not imagenes.disponible():
            return None, None, {"exito": False, "error": "Falta instalar Pillow: ejecutá  pip install pillow  y reiniciá el launcher."}
        resultado = self.window.create_file_dialog(
            FileDialog.OPEN, allow_multiple=False,
            file_types=('Imágenes (*.png;*.jpg;*.jpeg;*.webp;*.bmp)', 'Todos los archivos (*.*)'))
        if not resultado:
            return None, None, {"exito": False, "error": "cancelado"}
        ruta = resultado[0]
        try:
            vista = imagenes.miniatura_data_uri(ruta)
        except imagenes.ErrorImagen as e:
            return None, None, {"exito": False, "error": str(e)}
        return ruta, vista, None

    def seleccionar_imagen(self):
        """Abre el selector de archivos. Queda guardada la ruta elegida (Python no acepta rutas desde la página)."""
        ruta, vista, error = self._elegir_archivo_imagen()
        if error:
            return error
        self._imagen_elegida = ruta
        return {"exito": True, "nombre": os.path.basename(ruta), "vista": vista}

    # Olvida la imagen elegida sin enviarla.
    def descartar_imagen(self):
        self._imagen_elegida = ""
        return {"exito": True}

    # Reduce la imagen elegida, le quita los metadatos y la envía.
    def enviar_imagen(self, amigo_id):
        if not self._imagen_elegida:
            return {"exito": False, "error": "Primero elegí una imagen."}
        try:
            datos, *_ = imagenes.preparar_para_chat(self._imagen_elegida)
        except imagenes.ErrorImagen as e:
            return {"exito": False, "error": str(e)}
        resultado = self.cloud.enviar_imagen(amigo_id, datos)
        if resultado.get("exito"):
            self._imagen_elegida = ""
        return resultado

    # Genera la vista previa del sticker con las opciones actuales.
    def previsualizar_sticker(self, forma, ajuste, contorno):
        if not self._imagen_elegida:
            return {"exito": False, "error": "Primero elegí una imagen."}
        try:
            return {"exito": True, "vista": imagenes.vista_sticker(self._imagen_elegida, forma, ajuste, contorno)}
        except imagenes.ErrorImagen as e:
            return {"exito": False, "error": str(e)}

    # Crea el sticker definitivo y lo suma a tu colección.
    def crear_sticker(self, forma, ajuste, contorno):
        if not self._imagen_elegida:
            return {"exito": False, "error": "Primero elegí una imagen."}
        try:
            datos, *_ = imagenes.crear_sticker(self._imagen_elegida, forma, ajuste, contorno)
        except imagenes.ErrorImagen as e:
            return {"exito": False, "error": str(e)}
        return self.cloud.guardar_sticker(datos)

    # Stickers de tu colección.
    def obtener_stickers(self):
        return self.cloud.obtener_stickers()

    # Quita un sticker de tu colección.
    def eliminar_sticker(self, sticker_id):
        return self.cloud.eliminar_sticker(sticker_id)

    # Envía uno de tus stickers por el chat.
    def enviar_sticker(self, amigo_id, ruta):
        return self.cloud.enviar_sticker(amigo_id, ruta)

    # --- CHAT: GIFS Y EMOJIS ---

    def buscar_gifs(self, texto, pagina=1):
        """Busca en KLIPY (sin texto devuelve los GIFs del momento)."""
        try:
            resultado = gifs.buscar(texto, pagina, db_local.usuario_id())
        except gifs.ErrorGifs as e:
            return {"exito": False, "error": str(e)}
        except Exception:
            return {"exito": False, "error": "No se pudieron buscar GIFs. Probá de nuevo en un momento."}
        return {"exito": True, **resultado}

    # Envía un GIF de KLIPY por el chat.
    def enviar_gif(self, amigo_id, url):
        return self.cloud.enviar_gif(amigo_id, url)

    # Últimos emojis usados en esta cuenta.
    def obtener_emojis_recientes(self):
        try:
            lista = json.loads(db_local.obtener_config_usuario("emojis_recientes", "[]"))
        except ValueError:
            lista = []
        return [e for e in lista if isinstance(e, str)][:24]

    # Pone un emoji al principio de los recientes (máximo 24).
    def registrar_emoji_reciente(self, emoji):
        if not isinstance(emoji, str) or not emoji or len(emoji) > 16:
            return {"exito": False}
        lista = [e for e in self.obtener_emojis_recientes() if e != emoji]
        lista.insert(0, emoji)
        db_local.guardar_config_usuario("emojis_recientes", json.dumps(lista[:24], ensure_ascii=False))
        return {"exito": True}

    def obtener_imagen_chat(self, ruta):
        """Imagen o sticker de un mensaje, listo para mostrar (data URI), o None."""
        datos = self.cloud.descargar_imagen_chat(ruta)
        return imagenes.a_data_uri(datos) or None if datos else None

    # --- PUBLICACIONES ---

    # Elige la imagen de la publicación que se está escribiendo.
    def seleccionar_imagen_publicacion(self):
        ruta, vista, error = self._elegir_archivo_imagen()
        if error:
            return error
        self._imagen_publicacion = ruta
        return {"exito": True, "nombre": os.path.basename(ruta), "vista": vista}

    # Olvida la imagen elegida para la publicación.
    def descartar_imagen_publicacion(self):
        self._imagen_publicacion = ""
        return {"exito": True}

    def crear_publicacion(self, texto, gif_url=None):
        """Publica texto + (una imagen elegida antes, o un GIF de KLIPY). Es pública para todos."""
        imagen = None
        if not gif_url and self._imagen_publicacion:
            try:
                imagen = imagenes.preparar_para_chat(self._imagen_publicacion)
            except imagenes.ErrorImagen as e:
                return {"exito": False, "error": str(e)}
        resultado = self.cloud.crear_publicacion(texto, imagen, gif_url)
        if resultado.get("exito"):
            self._imagen_publicacion = ""
        return resultado

    # --- COMUNIDAD DE CADA JUEGO: publicaciones, guías y jugadores ---

    def comunidad_resumen(self, identificativo, titulo):
        """Números de la comunidad y tus amigos que jugaron (del resto, solo el total)."""
        return {"exito": True, **self.cloud.resumen_comunidad(identificativo, titulo),
                "amigos": self.cloud.obtener_amigos_que_jugaron(identificativo, titulo)}

    # Publicaciones o guías de la comunidad de un juego
    def comunidad_publicaciones(self, identificativo, titulo, tipo="post", antes_id=None):
        if tipo not in ("post", "guia"):
            return {"exito": False, "error": "Tipo no válido."}
        return self.cloud.obtener_publicaciones(antes_id, None, clave_juego(identificativo, titulo), tipo)

    # Elige la imagen que acompaña una publicación de la comunidad
    def seleccionar_imagen_comunidad(self):
        ruta, vista, error = self._elegir_archivo_imagen()
        if error:
            return error
        self._imagen_comunidad = ruta
        return {"exito": True, "nombre": os.path.basename(ruta), "vista": vista}

    # Olvida la imagen elegida para la publicación
    def descartar_imagen_comunidad(self):
        self._imagen_comunidad = ""
        return {"exito": True}

    # Publica en la comunidad del juego, con la imagen si hay
    def crear_publicacion_juego(self, identificativo, titulo_juego, texto):
        imagen = None
        if self._imagen_comunidad:
            try:
                imagen = imagenes.preparar_para_chat(self._imagen_comunidad)
            except imagenes.ErrorImagen as e:
                return {"exito": False, "error": str(e)}
        res = self.cloud.crear_publicacion(texto, imagen, None, clave_juego(identificativo, titulo_juego), titulo_juego)
        if res.get("exito"):
            self._imagen_comunidad = ""
        return res

    def elegir_imagenes_guia(self):
        """Suma imágenes a la guía (hasta 5). Devuelve las vistas previas de todas las elegidas."""
        if not self.window:
            return {"exito": False, "error": "Ventana no inicializada."}
        elegidas = self.window.create_file_dialog(FileDialog.OPEN, allow_multiple=True,
                                                  file_types=('Imágenes (*.png;*.jpg;*.jpeg;*.webp;*.bmp)', 'Todos los archivos (*.*)')) or []
        lugar = self.cloud.MAX_IMAGENES_GUIA - len(self._imagenes_guia)
        try:
            for ruta in list(elegidas)[:max(0, lugar)]:
                self._imagenes_guia.append((ruta, imagenes.miniatura_data_uri(ruta, 240)))
        except imagenes.ErrorImagen as e:
            return {"exito": False, "error": str(e)}
        aviso = f"Solo entran {self.cloud.MAX_IMAGENES_GUIA} imágenes por guía." if len(elegidas) > lugar else ""
        return {"exito": True, "vistas": [v for _, v in self._imagenes_guia], "aviso": aviso}

    # Saca una imagen de la guía que se está escribiendo
    def quitar_imagen_guia(self, indice):
        if 0 <= int(indice) < len(self._imagenes_guia):
            del self._imagenes_guia[int(indice)]
        return {"exito": True, "vistas": [v for _, v in self._imagenes_guia]}

    # Olvida todas las imágenes de la guía
    def descartar_imagenes_guia(self):
        self._imagenes_guia = []
        return {"exito": True}

    # Cambia el título o el texto de una guía propia
    def editar_guia(self, pub_id, titulo, texto):
        return self.cloud.editar_guia(pub_id, titulo, texto)

    # Publica una guía nueva con sus imágenes
    def crear_guia(self, identificativo, titulo_juego, titulo, texto):
        problema = self.cloud.validar_guia(titulo, texto, len(self._imagenes_guia))
        if problema:
            return {"exito": False, "error": problema}
        try:
            preparadas = [imagenes.preparar_para_chat(ruta) for ruta, _ in self._imagenes_guia]
        except imagenes.ErrorImagen as e:
            return {"exito": False, "error": str(e)}
        res = self.cloud.crear_guia(clave_juego(identificativo, titulo_juego), titulo_juego, titulo, texto, preparadas)
        if res.get("exito"):
            self._imagenes_guia = []
        return res

    # Página del feed; "autor_id" filtra por autor.
    def obtener_publicaciones(self, antes_id=None, autor_id=None):
        return self.cloud.obtener_publicaciones(antes_id, autor_id)

    # Una sola publicación.
    def obtener_publicacion(self, pub_id):
        return self.cloud.obtener_publicacion(pub_id)

    # Borra una publicación propia y su imagen.
    def eliminar_publicacion(self, pub_id):
        return self.cloud.eliminar_publicacion(pub_id)

    # Da o quita un me gusta / no me gusta.
    def alternar_reaccion(self, pub_id, tipo):
        return self.cloud.alternar_reaccion(pub_id, tipo)

    # Envía una publicación por chat a los amigos elegidos.
    def compartir_publicacion(self, pub_id, amigos_ids):
        return self.cloud.compartir_publicacion(pub_id, amigos_ids or [])

    # Quita tu "compartido"; los mensajes ya enviados quedan.
    def quitar_compartido(self, pub_id):
        return self.cloud.quitar_compartido(pub_id)

    # Comentarios de una publicación.
    def obtener_comentarios(self, pub_id):
        return self.cloud.obtener_comentarios(pub_id)

    # Agrega un comentario.
    def comentar_publicacion(self, pub_id, texto):
        return self.cloud.comentar_publicacion(pub_id, texto)

    # Borra un comentario (tuyo, o de una publicación tuya).
    def eliminar_comentario(self, comentario_id, pub_id):
        return self.cloud.eliminar_comentario(comentario_id, pub_id)

    # Busca usuarios por nombre.
    def buscar_usuarios(self, texto):
        return self.cloud.buscar_usuarios(texto)

    # Perfil de otro usuario y su relación contigo.
    def obtener_perfil_social(self, user_id):
        return self.cloud.obtener_perfil_social(user_id)

    # Envía una solicitud de amistad.
    def enviar_solicitud_amistad(self, user_id):
        return self.cloud.enviar_solicitud_amistad(user_id)

    # Acepta o rechaza una solicitud recibida.
    def responder_solicitud_amistad(self, friendship_id, aceptar):
        return self.cloud.responder_solicitud_amistad(friendship_id, aceptar)

    # Quita a un amigo o cancela una solicitud enviada.
    def eliminar_amistad(self, friendship_id):
        return self.cloud.eliminar_amistad(friendship_id)

    # --- BLOQUEAR Y DENUNCIAR ---

    # Bloquea a un usuario y elimina la amistad entre ambos.
    def bloquear_usuario(self, user_id):
        return self.cloud.bloquear_usuario(user_id)

    # Quita un bloqueo; para volver a ser amigos hace falta otra solicitud.
    def desbloquear_usuario(self, user_id):
        return self.cloud.desbloquear_usuario(user_id)

    # Lista de usuarios bloqueados, para Privacidad.
    def obtener_bloqueados(self):
        return self.cloud.obtener_bloqueados()

    # Registra una denuncia, que se revisa en el panel de Supabase.
    def denunciar_usuario(self, user_id, motivo, detalle="", mensajes_ids=None, publicacion_id=None):
        return self.cloud.denunciar_usuario(user_id, motivo, detalle, mensajes_ids, publicacion_id)

    # Mensajes con esa persona que se pueden adjuntar a una denuncia.
    def mensajes_para_denunciar(self, user_id):
        return self.cloud.mensajes_para_denunciar(user_id)

    # --- LISTA DE DESEADOS ---

    def buscar_titulos(self, identificativo, texto):
        """Sugerencias de títulos de una consola (para agregar a deseados)."""
        nombre = db_local.obtener_nombre_consola(identificativo)
        return boxart.buscar_titulos(identificativo, nombre, texto)

    # Tu lista de deseados.
    def obtener_mis_deseados(self):
        return self.cloud.obtener_mis_deseados()

    def agregar_deseado(self, identificativo, titulo):
        """Solo se aceptan juegos que existan en el catálogo de la consola; se guarda con su nombre oficial."""
        nombre = db_local.obtener_nombre_consola(identificativo)
        if not (titulo or "").strip():
            return {"exito": False, "error": "Escribí el nombre del juego y elegí uno de los sugeridos."}
        oficial, motivo = boxart.validar_titulo(identificativo, nombre, titulo)
        if not oficial:
            mensajes = {
                "no_existe": f'No encontramos "{(titulo or "").strip()}" en el catálogo de {nombre}. '
                             'Elegí uno de los juegos sugeridos.',
                "sin_conexion": "No se pudo consultar el catálogo (sin conexión). Probá de nuevo en un momento.",
                "sin_catalogo": "Todavía no hay catálogo de juegos para esta consola.",
            }
            return {"exito": False, "error": mensajes.get(motivo, "No se pudo verificar el juego.")}
        publica = db_local.obtener_config_usuario("compartir_deseados", "1") == "1"
        return self.cloud.agregar_deseado(identificativo, oficial, nombre, publica)

    def obtener_consolas_catalogo(self):
        """Solo las consolas que tienen catálogo de juegos (para elegir en la lista de deseados)."""
        con_catalogo = boxart.consolas_con_catalogo()
        return [c for c in self.db.obtener_consolas() if c["identificativo"] in con_catalogo]

    def obtener_portada_juego(self, identificativo, titulo):
        """Carátula de un juego por título (también para juegos que no tenés)."""
        nombre = db_local.obtener_nombre_consola(identificativo)
        ruta = boxart.portada_de_juego(identificativo, nombre, titulo)
        url = boxart.leer_como_data_uri(ruta) if ruta else ""
        return {"url": url} if url else None

    # Juegos recientes y deseados para tu perfil.
    def obtener_mi_actividad(self):
        return self.cloud.obtener_mi_actividad()

    # Quita un juego de tu lista de deseados.
    def quitar_deseado(self, clave):
        return self.cloud.quitar_deseado(clave)

    # --- PRIVACIDAD ---

    def obtener_privacidad(self):
        """Ajustes de privacidad de la cuenta actual (cada cuenta tiene los suyos)."""
        return {
            "actividad": db_local.obtener_config_usuario("compartir_actividad", "1") == "1",
            "historial": db_local.obtener_config_usuario("compartir_historial", "1") == "1",
            "deseados": db_local.obtener_config_usuario("compartir_deseados", "1") == "1",
        }

    # Ajuste de Privacidad: mostrar a qué juegas y si estás en una llamada.
    def guardar_compartir_actividad(self, activo):
        db_local.guardar_config_usuario("compartir_actividad", "1" if activo else "0")
        if not activo:
            self.cloud.limpiar_jugando()   # se borra lo que ya estuviera publicado
        self._llamadas.actualizar_presencia()   # "en llamada" sigue el mismo ajuste
        return {"exito": True}

    def guardar_compartir_deseados(self, activo):
        """La visibilidad se aplica en Supabase a toda tu lista (y a lo que agregues después)."""
        resultado = self.cloud.actualizar_visibilidad_deseados(activo)
        if resultado.get("exito"):
            db_local.guardar_config_usuario("compartir_deseados", "1" if activo else "0")
        return resultado

    # Ajuste de Privacidad: compartir el historial; al apagarlo se borra el publicado.
    def guardar_compartir_historial(self, activo):
        db_local.guardar_config_usuario("compartir_historial", "1" if activo else "0")
        if not activo:
            self.cloud.borrar_historial()   # se borra lo que ya estuviera publicado
        return {"exito": True}

    # --- CONFIGURACIÓN: RUTAS Y EMULADORES ---

    # Carpetas de la app y consolas con juegos, para Configuración.
    def obtener_config_rutas(self):
        return {
            "roms_base": os.path.abspath(boxart.CARPETA_ROMS_BASE),
            "boxarts": os.path.abspath(boxart.CARPETA_BOXARTS),
            "consolas": db_local.obtener_consolas_con_juegos(),
        }

    def seleccionar_ejecutable_emulador(self):
        """Abre el selector de archivos y devuelve la ruta elegida ('' si se cancela)."""
        if not self.window:
            return ""
        resultado = self.window.create_file_dialog(
            FileDialog.OPEN, allow_multiple=False,
            file_types=('Todos los archivos (*.*)',))
        return resultado[0] if resultado else ""

    # Guarda el emulador de una consola, comprobando que exista y se pueda ejecutar.
    def guardar_ruta_emulador(self, consola_id, ruta):
        ruta = os.path.expanduser((ruta or "").strip())
        if ruta:
            if not os.path.isfile(ruta):
                return {"exito": False, "error": "Ese archivo no existe."}
            if not os.access(ruta, os.X_OK):
                return {"exito": False, "error": "El archivo no tiene permiso de ejecución (en Linux: chmod +x)."}
        db_local.actualizar_rutas_consola(consola_id, ruta_emulador=ruta)
        return {"exito": True, "ruta": ruta}

    # --- CONFIGURACIÓN: INFORMACIÓN ---

    # Datos de la sección Información.
    def obtener_info_launcher(self):
        return {
            "version": VERSION,
            "desarrollador": DESARROLLADOR,
            "juegos": db_local.contar_juegos(),
            "emuladores": db_local.contar_emuladores(),
            "github": URL_GITHUB,
        }

    def abrir_enlace(self, url):
        """Abre un enlace en el navegador (solo sitios de la lista permitida)."""
        try:
            partes = urlparse(url)
            if partes.scheme == "https" and (partes.hostname in HOSTS_PERMITIDOS or catalogo.es_enlace_de_itch(partes.hostname)):
                webbrowser.open(url)
                return {"exito": True}
        except ValueError:
            pass
        return {"exito": False, "error": "Enlace no permitido."}

    # --- NOTICIAS ---

    # Avisos oficiales y titulares de los sitios de gaming retro.
    def obtener_noticias(self, forzar=False):
        avisos = self.cloud.obtener_avisos()
        return {"exito": True, "avisos": avisos, "noticias": noticias.obtener(bool(forzar))}

    # --- CATÁLOGO ---

    def catalogo_inicio(self):
        """Portada de la tienda: juegos gratis y lo que juegan tus amigos."""
        # Homebrew Hub, itch.io y lo de tus amigos vienen de lugares distintos: se piden a la vez
        with ThreadPoolExecutor(max_workers=3) as hilos:
            f_gratis = hilos.submit(catalogo.gratis_recientes)
            f_itch = hilos.submit(lambda: catalogo.gratis("itch-homebrew").get("juegos", [])[:12])
            amigos = self.cloud.juegos_de_amigos()
            with ThreadPoolExecutor(max_workers=6) as portadas:
                for j, url in zip(amigos, portadas.map(lambda j: catalogo.portada(j["identificativo"], j["consola"], j["titulo"]), amigos)):
                    j["portada"] = url
        return {"exito": True, "gratis": f_gratis.result(), "itch": f_itch.result(), "amigos": amigos}

    # Juegos del catálogo de una consola, con búsqueda, género y página
    def catalogo_listar(self, identificativo, texto="", genero="", pagina=1):
        return catalogo.listar(identificativo, db_local.obtener_nombre_consola(identificativo), texto, genero, pagina)

    # Juegos gratis de Homebrew Hub e itch.io para una plataforma
    def catalogo_gratis(self, plataforma, pagina=1):
        return catalogo.gratis(plataforma, pagina)

    def catalogo_ficha(self, identificativo, titulo):
        """Ficha de un juego: sus datos, si ya lo tenés y qué opinan tus amigos."""
        nombre = db_local.obtener_nombre_consola(identificativo)
        res = catalogo.ficha(identificativo, nombre, titulo)
        if not res.get("exito"):
            return res
        juego = res["juego"]
        juego["id_biblioteca"] = self._id_en_biblioteca(identificativo, juego["clave"], juego["titulo"])
        juego["jugaron"] = self.cloud.obtener_amigos_que_jugaron(identificativo, juego["titulo"])
        juego["deseado"] = self.cloud.obtener_amigos_con_deseado(identificativo, juego["titulo"])
        juego["opiniones"] = self.cloud.obtener_opiniones(identificativo, juego["titulo"])
        return res

    # Número interno de la consola a partir de su identificativo
    def _consola_id(self, identificativo):
        return next((c["id"] for c in self.db.obtener_consolas() if c["identificativo"] == identificativo), None)

    # Logros de RetroAchievements de un juego del catálogo
    def catalogo_logros(self, identificativo, titulo):
        return ra_client.obtener_logros(identificativo, self._consola_id(identificativo), titulo)

    def catalogo_agregar_biblioteca(self, identificativo, titulo):
        """Agrega el juego a tu colección sin archivo; al jugarlo se elige el archivo. La carátula se baja aparte."""
        consola = self._consola_id(identificativo)
        if consola is None or not (titulo or "").strip():
            return {"exito": False, "error": "No se pudo agregar este juego."}
        existente = self._id_en_biblioteca(identificativo, boxart.analizar_titulo(titulo)[0], titulo)
        if existente:
            return {"exito": True, "id": existente}
        juego_id = db_local.agregar_a_coleccion(consola, identificativo, titulo)
        nombre = db_local.obtener_nombre_consola(identificativo)
        trabajo = {"identificativo": identificativo, "consola": nombre, "nombre_rom": titulo, "titulo": titulo,
                   "ruta_rom": f"coleccion:{identificativo}:{titulo}"}
        threading.Thread(target=boxart.descargar_lote, args=([trabajo], db_local.actualizar_portada), daemon=True).start()
        return {"exito": True, "id": juego_id}

    # Dónde quedaste: vista, consola y orden de la biblioteca. Solo estas claves, para no tocar otros ajustes.
    RECUERDOS = {"vista": ("biblioteca", "social", "noticias", "catalogo"), "consola": None, "orden": ("alfabetico", "recientes", "tiempo"),
                 # Emulador de Game Boy de la app
                 "gb_filtro": ("nitido", "suave", "lineas", "crt", "lcd", "estela"),
                 "gb_paleta": ("verde", "original", "pocket", "light", "byn", "app"),
                 "gb_marco": ("si", "no"),
                 "gb_volumen": tuple(str(v) for v in range(0, 101, 5))}

    def marcar_arranque(self, etapa):
        """Modo medición: la página avisa cada etapa del arranque."""
        if MEDIR:
            print(f"[ARRANQUE] {time.monotonic() - _INICIO:6.2f} s  {str(etapa)[:60]}")

    # --- ESTADO DE CONEXIÓN: en línea, ausente, no molestar, desconectado ---

    INTERVALO_LATIDO = 60   # segundos. Lo manda Python: la página frena sus temporizadores con la ventana minimizada

    def obtener_mi_estado(self):
        """El estado que elegiste la última vez (se guarda en este equipo, por cuenta). Arranca el aviso de conexión."""
        estado = db_local.obtener_config_usuario("estado_conexion", "en_linea")
        self._estado_elegido = self.cloud.estado_conexion = estado if estado in self.cloud.ESTADOS else "en_linea"
        if self._hilo_latido and self._hilo_latido.is_alive():
            self.cloud.latido_conexion(None)   # otra cuenta en la misma sesión de la app: que la vean ya
        else:
            self._hilo_latido = threading.Thread(target=self._latir, daemon=True)   # avisa enseguida y después cada minuto
            self._hilo_latido.start()
        return {"exito": True, "estado": self._estado_elegido}

    # Hilo que avisa cada minuto que seguís conectado
    def _latir(self):
        while True:
            if self.cloud.usuario_actual:
                self.cloud.latido_conexion(None)
            time.sleep(self.INTERVALO_LATIDO)

    def latido_conexion(self, estado=None):
        """Elegir un estado a mano."""
        res = self.cloud.latido_conexion(estado)
        if estado and res.get("exito"):
            self._estado_elegido = estado
            db_local.guardar_config_usuario("estado_conexion", estado)
        return res

    def marcar_inactividad(self, inactivo):
        """Ausente automático: solo si elegiste "En línea" y no estás jugando. Al volver, de nuevo "En línea"."""
        with self._lock_juegos:
            jugando = self._juegos_activos > 0
        if self._estado_elegido != "en_linea":
            return {"exito": True, "estado": self._estado_elegido}
        publicado = "ausente" if inactivo and not jugando else "en_linea"
        if publicado != self.cloud.estado_conexion:
            self.cloud.latido_conexion(publicado)
        return {"exito": True, "estado": publicado}

    # Preferencias de pantalla guardadas (pestañas, orden, etc.)
    def obtener_recuerdos(self):
        return {clave: db_local.obtener_config_usuario("recuerdo_" + clave) for clave in self.RECUERDOS}

    # Guarda una preferencia de pantalla, solo si es de las permitidas
    def recordar(self, clave, valor):
        permitidos = self.RECUERDOS.get(clave, ())
        valor = str(valor)[:20]
        if clave in self.RECUERDOS and (permitidos is None or valor in permitidos):
            db_local.guardar_config_usuario("recuerdo_" + clave, valor)

    # Opiniones de un juego del catálogo
    def catalogo_opiniones(self, identificativo, titulo):
        return self.cloud.obtener_opiniones(identificativo, titulo)

    def catalogo_guardar_opinion(self, identificativo, titulo, puntuacion, texto, publica=True, para_todos=False):
        """Opinión desde el Catálogo, sin tener el juego en la biblioteca."""
        consola = self._consola_id(identificativo)
        if consola is None:
            return {"exito": False, "error": "Consola no válida."}
        if len(texto or "") > 2000:
            return {"exito": False, "error": "La opinión es demasiado larga (máximo 2000 caracteres)."}
        db_local.guardar_opinion(consola, titulo, puntuacion, texto, publica, para_todos)
        publicada = self.cloud.publicar_opinion(identificativo, titulo, db_local.obtener_nombre_consola(identificativo),
                                                max(0, min(5, int(puntuacion or 0))), texto, publica, para_todos)
        return publicada if not publicada.get("exito") else {"exito": True}

    def elegir_archivo_juego(self, game_id):
        """Para un juego de la colección: elegir su archivo y dejarlo listo para jugar."""
        if not self.window:
            return {"exito": False, "error": "Ventana no inicializada."}
        elegido = self.window.create_file_dialog(FileDialog.OPEN, allow_multiple=False)
        if not elegido or not os.path.isfile(elegido[0]):
            return {"exito": False, "error": "No se eligió ningún archivo."}
        return {"exito": True, "id": db_local.asignar_archivo(game_id, elegido[0])}

    # Saca un juego de la biblioteca (no borra el archivo)
    def quitar_de_biblioteca(self, game_id):
        juego = db_local.obtener_juego_detalle(game_id)
        if not juego:
            return {"exito": False, "error": "No se encontró el juego."}
        db_local.quitar_de_coleccion(juego["consola_id"], juego["titulo"])
        return {"exito": True}

    # Busca si un juego del catálogo ya está en la biblioteca
    def _id_en_biblioteca(self, identificativo, clave, titulo):
        consola = next((c["id"] for c in self.db.obtener_consolas() if c["identificativo"] == identificativo), None)
        if consola is None:
            return None
        # Se busca por la primera palabra: en la biblioteca el título puede venir con región o versión
        for j in self.db.obtener_juegos_filtrados(titulo.split()[0], consola):
            if boxart.analizar_titulo(j["titulo"])[0] == clave:
                return j["id"]
        return None

    # --- DETALLE DE JUEGO ---

    # Datos de un juego para su pantalla de detalle.
    def obtener_detalle_juego(self, game_id):
        juego = db_local.obtener_juego_detalle(game_id)
        if not juego:
            return {"exito": False, "error": "No se encontró el juego."}
        juego["opinion"] = db_local.obtener_opinion(juego["consola_id"], juego["titulo"])
        juego.update(db_local.obtener_tiempo(juego["consola_id"], juego["titulo"]))
        return {"exito": True, "juego": juego}

    def guardar_opinion(self, game_id, puntuacion, texto, publica=True, para_todos=False):
        """Guarda la opinión en tu equipo y la publica según quién elegiste que la vea."""
        juego = db_local.obtener_juego_detalle(game_id)
        if not juego:
            return {"exito": False, "error": "No se encontró el juego."}
        db_local.guardar_opinion(juego["consola_id"], juego["titulo"], puntuacion, texto, publica, para_todos)
        publicada = self.cloud.publicar_opinion(
            juego["identificativo"], juego["titulo"], juego["consola"],
            puntuacion, texto, publica, para_todos)
        if not publicada.get("exito"):
            return {"exito": True, "aviso": publicada.get("error")}
        return {"exito": True}

    # Logros de RetroAchievements de un juego.
    def obtener_logros_juego(self, game_id):
        juego = db_local.obtener_juego_detalle(game_id)
        if not juego:
            return {"exito": False, "motivo": "error", "error": "No se encontró el juego."}
        return ra_client.obtener_logros(juego["identificativo"], juego["consola_id"], juego["titulo"])

    def obtener_amigos_juego(self, game_id):
        """Amigos que jugaron o desean este juego, y las opiniones que podés ver."""
        juego = db_local.obtener_juego_detalle(game_id)
        if not juego:
            return {"exito": False, "jugaron": [], "deseado": []}
        return {
            "exito": True,
            "jugaron": self.cloud.obtener_amigos_que_jugaron(juego["identificativo"], juego["titulo"]),
            "deseado": self.cloud.obtener_amigos_con_deseado(juego["identificativo"], juego["titulo"]),
            "opiniones": self.cloud.obtener_opiniones(juego["identificativo"], juego["titulo"]),
        }

    # --- RETROACHIEVEMENTS ---

    # Indica si hay una cuenta de RetroAchievements conectada.
    def obtener_estado_ra(self):
        return ra_client.estado_credenciales()

    # Prueba las credenciales de RetroAchievements y las guarda si funcionan.
    def guardar_credenciales_ra(self, usuario, api_key):
        res = ra_client.guardar_credenciales(usuario, api_key)
        if res.get("exito"):
            threading.Thread(target=self._actualizar_puntos_ra, daemon=True).start()
        return res

    # Sube a la nube los puntos de RetroAchievements
    def _actualizar_puntos_ra(self):
        try:
            self.cloud.guardar_puntos_ra(ra_client.puntos_totales())
        except Exception as e:
            print(f"[LOGROS] No se pudieron leer los puntos de RetroAchievements: {e}")

    # Desconecta la cuenta de RetroAchievements.
    def borrar_credenciales_ra(self):
        self.cloud.guardar_puntos_ra(0)   # sin cuenta conectada los logros dejan de sumar al perfil
        return ra_client.borrar_credenciales()

    # --- LLAMADAS (la conexión de audio va por ui/llamadas.js; esto solo habla con Supabase) ---
    # Sella los datos de conexión de una llamada para una persona.
    def llamada_sellar(self, llamada_id, amigo_id, datos):
        return self._llaves.sellar_senal(llamada_id, amigo_id, datos)

    # Abre y comprueba los datos de conexión recibidos.
    def llamada_abrir(self, llamada_id, de, sellada):
        return self._llaves.abrir_senal(llamada_id, de, sellada)

    # Datos para conectarse al canal en vivo de llamadas
    def obtener_config_llamadas(self):
        return self._llamadas.config_realtime()

    # Cierra llamadas que quedaron abiertas tras un cierre brusco.
    def limpiar_llamadas_colgadas(self):
        return self._llamadas.limpiar_colgadas()

    def obtener_audio_llamadas(self):
        """Micrófono y altavoz elegidos en este equipo ('' = el predeterminado del sistema)."""
        return {"mic": db_local.obtener_config("audio_mic", ""),
                "altavoz": db_local.obtener_config("audio_altavoz", "")}

    # Guarda el micrófono y el altavoz elegidos (por nombre).
    def guardar_audio_llamadas(self, mic, altavoz):
        if not all(isinstance(v, str) and len(v) <= 200 for v in (mic, altavoz)):
            return {"exito": False, "error": "Dispositivo no válido."}
        db_local.guardar_config("audio_mic", mic)
        db_local.guardar_config("audio_altavoz", altavoz)
        return {"exito": True}

    # Inicia una llamada; los amigos invitados reciben el timbre.
    def crear_llamada(self, amigo_ids, con_video=False):
        return self._llamadas.crear_llamada(amigo_ids, con_video)

    # Datos de una llamada y quién participa.
    def obtener_llamada(self, llamada_id):
        return self._llamadas.obtener_llamada(llamada_id)

    # Acepta o rechaza una invitación.
    def responder_llamada(self, llamada_id, aceptar):
        return self._llamadas.responder_llamada(llamada_id, aceptar)

    # Sale de una llamada; si no queda nadie, se cierra.
    def salir_llamada(self, llamada_id, terminar=False):
        return self._llamadas.salir_llamada(llamada_id, terminar)

    # Llamadas terminadas con un amigo, para mostrarlas en el chat.
    def obtener_historial_llamadas(self, amigo_id):
        return self._llamadas.historial_con(amigo_id)

    # Agrega amigos a una llamada en curso (máximo 10 personas).
    def invitar_a_llamada(self, llamada_id, amigo_ids):
        return self._llamadas.invitar(llamada_id, amigo_ids)

    # Hace sonar a todos los miembros de un grupo.
    def llamar_a_grupo(self, chat_id, con_video=False):
        return self._llamadas.crear_llamada_grupo(chat_id, con_video)

    # Grupos: el creador invita y quita; cada persona acepta y puede salir.
    def obtener_grupos(self):
        return self.cloud.grupos.listar()

    # Crea un grupo con los amigos elegidos
    def crear_grupo(self, nombre, amigo_ids):
        return self.cloud.grupos.crear(nombre, amigo_ids)

    # Miembros de un grupo con su foto y nombre
    def obtener_miembros_grupo(self, chat_id):
        return self.cloud.grupos.miembros_con_perfil(chat_id)

    # Invita amigos a un grupo
    def invitar_a_grupo(self, chat_id, amigo_ids):
        return self.cloud.grupos.invitar(chat_id, amigo_ids)

    # Acepta o rechaza la invitación a un grupo
    def responder_invitacion_grupo(self, grupo_id, aceptar):
        return self.cloud.grupos.responder(grupo_id, aceptar)

    # Saca a alguien del grupo (solo el creador)
    def quitar_de_grupo(self, chat_id, usuario_id):
        return self.cloud.grupos.quitar(chat_id, usuario_id)

    # Sale del grupo
    def salir_de_grupo(self, chat_id):
        return self.cloud.grupos.salir(chat_id)


def _elegir_motor():
    """Linux: Qt WebEngine (Chromium) porque WebKitGTK no trae WebRTC en muchas distros.
    Windows: motor por defecto (WebView2, también Chromium)."""
    if sys.platform.startswith("linux"):
        try:
            from qtpy import QtWebEngineWidgets  # noqa: F401
        except Exception:
            print("[LLAMADAS] Falta Qt WebEngine: pip install PyQt6 PyQt6-WebEngine qtpy. "
                  "Sin él, las llamadas no funcionan en Linux.")
            return None
        try:
            from nucleo import pantalla_qt
            pantalla_qt.activar()
        except Exception as e:   # las llamadas siguen funcionando aunque no se pueda compartir pantalla
            print(f"[LLAMADAS] Compartir pantalla no disponible: {e}")
        return "qt"
    return None


MEDIR = os.environ.get("RETRO_TIEMPOS") == "1"


def _medir_llamadas():
    """Modo medición: cada función que la página llama a Python escribe cuánto tardó (si pasa de 50 ms)."""
    import functools

    # Envuelve una función de la API para medir cuánto tarda (RETRO_TIEMPOS=1)
    def envolver(nombre, funcion):
        @functools.wraps(funcion)
        # Corre la función y anota su tiempo
        def medida(*args, **kwargs):
            inicio = time.monotonic()
            try:
                return funcion(*args, **kwargs)
            finally:
                dur = time.monotonic() - inicio
                if dur >= 0.05:
                    print(f"[ARRANQUE] {time.monotonic() - _INICIO:6.2f} s  {nombre} tardó {dur:.2f} s")
        return medida

    for nombre, funcion in list(vars(API).items()):
        if callable(funcion) and not nombre.startswith("_") and nombre != "marcar_arranque":
            setattr(API, nombre, envolver(nombre, funcion))


def _barra_del_color_de_la_app(window):
    """Windows: barra de título con los colores de la barra superior de la app, en vez de blanca."""
    if sys.platform != "win32":
        return   # en Linux la barra la dibuja el escritorio
    try:
        import ctypes
        hwnd = window.native.Handle.ToInt64()
        dwm = ctypes.windll.dwmapi
        # 20: modo oscuro (Windows 10 y 11); 35/36/34: fondo, texto y borde (solo Windows 11). Colores en 0xBBGGRR
        for atributo, valor in ((20, 1), (35, 0x0033281F), (36, 0x00C7C6C5), (34, 0x009EA245)):
            dato = ctypes.c_int(valor)
            dwm.DwmSetWindowAttribute(ctypes.c_void_p(hwnd), atributo, ctypes.byref(dato), ctypes.sizeof(dato))
    except Exception as e:   # sin color la app funciona igual
        print(f"[VENTANA] No se pudo pintar la barra de título: {e}")


# Prepara la carpeta de trabajo, crea la ventana y deja la app funcionando hasta que se cierre.
def main():
    # La base local, las ROMs y la caché usan rutas relativas: desde otra carpeta aparecerían vacías
    # Como .exe, los datos quedan en la carpeta del programa y la interfaz viene empaquetada adentro
    congelado = getattr(sys, "frozen", False)
    raiz = os.path.dirname(sys.executable) if congelado else os.path.dirname(os.path.abspath(__file__))
    os.chdir(raiz)
    if MEDIR:
        _medir_llamadas()
        print(f"[ARRANQUE] {time.monotonic() - _INICIO:6.2f} s  librerías cargadas")
    api = API()
    carpeta_ui = os.path.join(sys._MEIPASS if congelado else raiz, 'ui')
    html_path = os.path.join(carpeta_ui, 'index.html')
    icono = os.path.join(carpeta_ui, 'icono.ico' if sys.platform == 'win32' else 'icono.png')   # mando de la barra de título

    window = webview.create_window(
        title='RetroEmulator',
        url=html_path,
        js_api=api,
        width=1024,
        height=720,
        resizable=True
    )
    api.set_window(window)
    window.events.shown += lambda: _barra_del_color_de_la_app(window)
    # RETRO_DEBUG=1 abre las herramientas de desarrollo (en Qt abre una ventana extra)
    try:
        webview.start(debug=os.environ.get("RETRO_DEBUG") == "1", gui=_elegir_motor(), http_server=True, icon=icono)
    finally:   # también al cerrar con Ctrl+C en la terminal
        api._llamadas.salir_activa()  # ni una llamada abierta
        api.cloud.limpiar_jugando()   # ni un "jugando ahora" publicado
        api.cloud.salir_de_conexion() # ni un "en línea" de una app cerrada

if __name__ == '__main__':
    main()