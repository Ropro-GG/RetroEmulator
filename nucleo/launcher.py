# launcher.py - Abre un juego con el emulador configurado para su consola.
# Si hay varias versiones o discos con el mismo título, primero pide elegir uno.
import base64
import subprocess
import os
import threading
import time
from . import db_local

def ejecutar_juego(juego_id, al_iniciar=None, al_cerrar=None, variante=False):
    """
    Busca un juego por su ID. Si hay otros juegos con exactamente el mismo título
    (ej. varios discos o versiones), retorna las opciones para que el usuario elija.
    Con variante=True el usuario ya eligió: se abre justo ese ID.
    """
    with db_local.obtener_conexion() as conn:
        cursor = conn.cursor()
        
        # 1. Obtener el título y la consola del juego seleccionado
        cursor.execute("""
            SELECT j.titulo, j.ruta_rom, c.nombre, c.ruta_emulador, j.consola_id, c.identificativo
            FROM juegos j
            JOIN consolas c ON j.consola_id = c.id
            WHERE j.id = ?;
        """, (juego_id,))
        resultado = cursor.fetchone()

        if not resultado:
            return {"exito": False, "error": f"No se encontró el juego con ID {juego_id}."}

        titulo, ruta_rom, nombre_consola, ruta_emulador, consola_id, identificativo = resultado

        # 2. Buscar si hay otros juegos con el mismo título en la misma consola (ej: multidiscos o variantes)
        cursor.execute("""
            SELECT j.id, j.titulo, j.ruta_rom, c.ruta_emulador
            FROM juegos j
            JOIN consolas c ON j.consola_id = c.id
            WHERE j.titulo = ? AND j.consola_id = ?;
        """, (titulo, consola_id))
        coincidencias = cursor.fetchall()

    # Las entradas de la colección no tienen archivo: si hay alguno real, se usa ese
    reales = [c for c in coincidencias if not db_local.es_de_coleccion(c[2])]
    if not reales:
        return {"exito": False, "sin_archivo": True, "error": "Este juego está en tu colección sin su archivo."}
    if db_local.es_de_coleccion(ruta_rom):
        variante = False
    coincidencias = reales
    if len(reales) == 1:
        ruta_rom = reales[0][2]

    # Si hay múltiples variantes o discos con el mismo nombre, devolvemos la lista para elegir
    if len(coincidencias) > 1 and not variante:
        opciones = []
        for c_id, c_titulo, c_ruta, _ in coincidencias:
            # Extraer un nombre descriptivo (ej: Disc 1, Disc 2, etc.) del nombre del archivo o ruta
            nombre_archivo = os.path.basename(c_ruta)
            opciones.append({
                "id": c_id,
                "titulo": c_titulo,
                "ruta_rom": c_ruta,
                "descripcion": nombre_archivo
            })
        return {"exito": False, "requiere_seleccion": True, "opciones": opciones}

    # 3. Validar existencia de la ROM
    if not os.path.exists(ruta_rom):
        return {"exito": False, "error": f"El archivo de la ROM no existe: {ruta_rom}"}

    # 4. Sin emulador elegido, la Game Boy usa el de la app (ui/gameboy.js)
    if not ruta_emulador and identificativo in INTERNOS:
        return _abrir_interno(ruta_rom, titulo, nombre_consola, consola_id, al_iniciar, al_cerrar)

    # 5. Validar emulador
    if not ruta_emulador or not os.path.exists(ruta_emulador):
        return {"exito": False, "error": f"No hay emulador configurado para {nombre_consola}."}

    # 6. Lanzar el proceso
    try:
        proceso = subprocess.Popen([ruta_emulador, ruta_rom])
    except Exception as e:
        return {"exito": False, "error": f"Falló la ejecución del emulador: {e}"}

    # Se avisa cuando el juego arranca y cuando se cierra ("jugando ahora"), y se mide el tiempo de juego
    threading.Thread(
        target=_vigilar,
        args=(proceso, titulo, nombre_consola, consola_id, al_iniciar, al_cerrar),
        daemon=True
    ).start()
    return {"exito": True}

INTERNOS = {"gb", "gbc"}   # consolas con emulador propio dentro de la app
_interno = None     # juego abierto en el emulador de la app (uno a la vez)


class _JuegoInterno:
    """Hace de "proceso" para _vigilar: wait() espera a que la página cierre el juego."""
    def __init__(self, ruta_rom):
        self.ruta_sav = os.path.splitext(ruta_rom)[0] + ".sav"   # mismo nombre que usan los otros emuladores
        self._cerrado = threading.Event()

    def wait(self):
        self._cerrado.wait()

    def cerrar(self):
        self._cerrado.set()


# Devuelve la ROM y la partida guardada para que la página las corra, y mide el tiempo como con un emulador externo.
def _abrir_interno(ruta_rom, titulo, consola, consola_id, al_iniciar, al_cerrar):
    global _interno
    if _interno:
        return {"exito": False, "error": "Ya hay un juego abierto en el emulador de la app."}
    juego = _JuegoInterno(ruta_rom)
    with open(ruta_rom, "rb") as f:
        rom = f.read()
    partida = None
    if os.path.exists(juego.ruta_sav):
        with open(juego.ruta_sav, "rb") as f:
            partida = base64.b64encode(f.read()).decode()
    _interno = juego
    threading.Thread(target=_vigilar, args=(juego, titulo, consola, consola_id, al_iniciar, al_cerrar), daemon=True).start()
    return {"exito": True, "interno": "gb", "titulo": titulo, "rom": base64.b64encode(rom).decode(), "partida": partida}


# Escribe la partida del juego abierto en su .sav (primero a un archivo aparte, para no romperla si se corta a la mitad).
def guardar_partida_interna(datos_b64):
    if not _interno or not datos_b64:
        return False
    temporal = _interno.ruta_sav + ".tmp"
    with open(temporal, "wb") as f:
        f.write(base64.b64decode(datos_b64))
    os.replace(temporal, _interno.ruta_sav)
    return True


# La página cerró el juego: guarda la partida y deja que _vigilar sume el tiempo jugado.
def cerrar_interno(datos_b64=None):
    global _interno
    if not _interno:
        return False
    try:
        guardar_partida_interna(datos_b64)
    finally:
        _interno.cerrar()
        _interno = None
    return True


# Hilo por juego: avisa al iniciar, espera a que el emulador se cierre y guarda cuánto se jugó.
def _vigilar(proceso, titulo, consola, consola_id, al_iniciar, al_cerrar):
    usuario, inicio, segundos = db_local.usuario_id(), time.monotonic(), 0   # la sesión es de quien abrió el juego
    try:
        db_local.sumar_tiempo(usuario, consola_id, titulo, 0)
        if al_iniciar:
            al_iniciar(titulo, consola)
        proceso.wait()
        segundos = time.monotonic() - inicio
        db_local.sumar_tiempo(usuario, consola_id, titulo, segundos)
    except Exception as e:
        print(f"[LAUNCHER] Error vigilando el emulador: {e}")
    finally:
        if al_cerrar:
            try:
                al_cerrar(titulo, consola, segundos)
            except Exception as e:
                print(f"[LAUNCHER] Error al cerrar: {e}")
