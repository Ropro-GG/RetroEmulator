// app.js - Toda la interfaz salvo las llamadas: login, biblioteca, detalle de juego, Configuración,
// amigos, deseados, chat, publicaciones y menú de cada amigo.
// Habla con Python mediante window.pywebview.api.<método> (ver la clase API en gui_app.py).
// Regla de seguridad: lo que escribe un usuario se muestra con textContent, nunca con innerHTML.

let usuarioActual = null;
let perfilActual = null;
let consolaSeleccionada = 'todas';

// Alterna entre los formularios de entrar y registrarse.
function toggleAuth(isRegister) {
    document.getElementById('login-form').style.display = isRegister ? 'none' : 'block';
    document.getElementById('register-form').style.display = isRegister ? 'block' : 'none';
    document.getElementById('auth-error').innerText = '';
}

// Formulario de entrar. Si se pidió recordar la sesión, luego pide el código del correo.
async function login() {
    const email = document.getElementById('login-email').value;
    const pass = document.getElementById('login-pass').value;
    const err = document.getElementById('auth-error');

    if (!email || !pass) {
        err.innerText = "Completá todos los campos.";
        return;
    }

    try {
        const recordar = document.getElementById('login-remember').checked;
        const res = await window.pywebview.api.iniciar_sesion(email, pass, recordar);
        if (res && res.exito) {
            usuarioActual = res.usuario;
            await cargarPantallaPrincipal();
            if (res.requiere_codigo) {
                abrirModalCodigo(email);
            } else if (res.aviso) {
                alert(res.aviso);
            }
        } else {
            err.innerText = res ? res.error : "Error de autenticación.";
        }
    } catch (e) {
        err.innerText = "Error en login: " + e;
    }
}

// Formulario de registro.
async function registrar() {
    const username = document.getElementById('reg-username').value;
    const email = document.getElementById('reg-email').value;
    const pass = document.getElementById('reg-pass').value;
    const err = document.getElementById('auth-error');

    if (!username || !email || !pass) {
        err.innerText = "Completá todos los campos.";
        return;
    }

    try {
        const res = await window.pywebview.api.registrar_usuario(email, pass, username);
        if (res && res.exito) {
            usuarioActual = res.usuario;
            await cargarPantallaPrincipal();
        } else {
            err.innerText = res ? res.error : "Error al registrar.";
        }
    } catch (e) {
        err.innerText = "Error en registro: " + e;
    }
}

// Muestra u oculta la pantalla de carga de toda la app.
function mostrarPantallaCarga(visible) {
    const pantalla = document.getElementById('pantalla-carga');
    clearTimeout(pantalla.ocultar);
    if (visible) {
        pantalla.classList.remove('saliendo');
        pantalla.style.display = 'flex';
    } else if (pantalla.style.display !== 'none') {
        pantalla.classList.add('saliendo');   // se va con un fundido (styles.css)
        pantalla.ocultar = setTimeout(() => { pantalla.style.display = 'none'; }, 350);
    }
}

// Por si Python no llega a responder: nunca dejar la app tapada para siempre.
setTimeout(() => mostrarPantallaCarga(false), 30000);

// Pasa del login a la app y carga los datos de la cuenta.
async function cargarPantallaPrincipal() {
    mostrarPantallaCarga(true);
    reiniciarEstadoUI();   // arranca siempre limpio: nada de la cuenta anterior
    document.getElementById('auth-screen').style.display = 'none';
    document.getElementById('app-screen').style.display = 'flex';

    let recuerdos = {};
    try { recuerdos = await window.pywebview.api.obtener_recuerdos() || {}; } catch (e) { /* se arranca en la biblioteca */ }
    if (recuerdos.consola) consolaSeleccionada = recuerdos.consola === 'todas' ? 'todas' : Number(recuerdos.consola);
    if (recuerdos.orden) document.getElementById('biblio-orden').value = recuerdos.orden;
    try {
        await cargarPerfilUsuario();
        await cargarConsolas();
        await filtrarCatalogo();
    } finally {
        mostrarPantallaCarga(false);
    }
    if (recuerdos.vista && recuerdos.vista !== 'biblioteca') mostrarVista(recuerdos.vista);
    iniciarInsignias();
    iniciarEstado();
    llamadasIniciar();
    llavesIniciar();
}

// Pinta nombre y foto; si no hay perfil usa los datos del registro.
async function cargarPerfilUsuario() {
    try {
        const res = await window.pywebview.api.obtener_perfil();
        
        if (res && res.exito && res.perfil) {
            perfilActual = res.perfil;
        } else if (usuarioActual && usuarioActual.user_metadata) {
            perfilActual = {
                username: usuarioActual.user_metadata.username || usuarioActual.email.split('@')[0],
                bio: '',
                avatar_url: ''
            };
        }

        if (perfilActual) {
            const username = perfilActual.username || "Usuario";
            
            document.getElementById('header-username').innerText = username;
            document.getElementById('profile-username').innerText = username;
            document.getElementById('profile-bio').value = perfilActual.bio || '';
            pintarMiBio(perfilActual.bio);

            const avatarUrl = (perfilActual.avatar_url && perfilActual.avatar_url.trim() !== "") 
                ? perfilActual.avatar_url 
                : `https://ui-avatars.com/api/?name=${encodeURIComponent(username)}&background=45A29E&color=fff`;

            document.getElementById('header-avatar').src = avatarUrl;
            document.getElementById('profile-avatar').src = avatarUrl;
        }
    } catch (e) {
        console.error("Error al cargar perfil:", e);
    }
}

// Abre tu perfil.
function abrirPerfil() {
    document.getElementById('profile-modal').style.display = 'flex';
    pestanaPerfil(document.querySelector('#profile-modal .perfil-pestana'));
    pintarBanner(document.getElementById('mi-fondo'), perfilActual && perfilActual.banner);
    cargarMiActividad();
}

// Banner de un perfil: un color, una imagen o, si no eligió nada, el degradé de la app.
function pintarBanner(el, banner) {
    el.style.background = '';
    if (banner && banner.startsWith('#')) el.style.background = `linear-gradient(135deg, ${banner}, #0B0C10)`;
    else if (banner && banner.startsWith('https://')) el.style.background = `center / cover no-repeat url("${banner}")`;
}

const COLORES_BANNER = ['#45A29E', '#66FCF1', '#1F6FEB', '#8957E5', '#DB2777', '#E5534B', '#F0883E', '#D4A72C', '#2DA44E'];


// Guarda el banner (color o imagen) y muestra el resultado
async function aplicarBanner(promesa) {
    const msg = document.getElementById('banner-msg');
    msg.textContent = 'Guardando…';
    let res;
    try { res = await promesa; } catch (e) { res = { exito: false, error: String(e) }; }
    if (res && res.cancelado) { msg.textContent = ''; return; }
    if (!res || !res.exito) { msg.textContent = (res && res.error) || 'No se pudo guardar el banner.'; return; }
    if (perfilActual) perfilActual.banner = res.banner;
    pintarBanner(document.getElementById('mi-fondo'), res.banner);
    pintarBanner(document.getElementById('vista-fondo'), res.banner);
    mensajeOk(msg, 'Banner guardado');
}

// Banner de un color
const guardarBannerColor = color => aplicarBanner(window.pywebview.api.guardar_banner_color(color));
// Banner con una imagen propia
const subirBannerImagen = () => aplicarBanner(window.pywebview.api.elegir_banner_imagen());

// Cierra tu perfil.
function cerrarPerfil() {
    document.getElementById('profile-modal').style.display = 'none';
}

// La biografía se lee como texto en "Información"; se edita desde los ajustes del perfil.
function pintarMiBio(bio) {
    const p = document.getElementById('mi-bio');
    p.textContent = (bio || '').trim() || 'Todavía no escribiste una biografía. Podés hacerlo desde los ajustes (el engranaje).';
    p.className = (bio || '').trim() ? 'pa-bio' : 'empty-state';
}

// Engranaje del perfil: lleva a Parámetros → Perfil (foto, nombre, banner y biografía).
function abrirAjustesDePerfil() {
    cerrarPerfil();
    abrirConfiguracion('perfil');
}

// Parámetros → Perfil: carga los campos y la vista previa.
function cargarSeccionPerfil() {
    const colores = document.getElementById('banner-colores');
    if (!colores.children.length) {
        COLORES_BANNER.forEach(color => {
            const b = nodo('button', 'banner-muestra');
            b.type = 'button';
            b.style.background = color;
            b.title = color;
            b.setAttribute('aria-label', 'Banner de color ' + color);
            b.onclick = () => guardarBannerColor(color);
            colores.appendChild(b);
        });
    }
    document.getElementById('perfil-nombre').value = (perfilActual && perfilActual.username) || '';
    document.getElementById('profile-bio').value = (perfilActual && perfilActual.bio) || '';
    ['banner-msg', 'perfil-config-msg'].forEach(id => { document.getElementById(id).textContent = ''; });
    actualizarVistaPerfil();
}

// Vista previa de la columna izquierda del perfil, al día con lo que vas escribiendo.
function actualizarVistaPerfil() {
    const p = perfilActual || {};
    const avatar = document.getElementById('vista-avatar');
    avatar.onerror = () => { avatar.onerror = null; avatar.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(p.username || '?')}&background=45A29E&color=fff`; };
    avatar.src = avatarDe(p);
    document.getElementById('vista-nombre').textContent = document.getElementById('perfil-nombre').value.trim() || p.username || 'Usuario';
    const bio = document.getElementById('profile-bio').value.trim();
    const vistaBio = document.getElementById('vista-bio');
    vistaBio.textContent = bio || 'Todavía no escribiste una biografía.';
    vistaBio.className = bio ? 'pa-bio' : 'empty-state';
    pintarBanner(document.getElementById('vista-fondo'), p.banner);
}

// Cambia tu nombre de usuario desde Parámetros → Perfil
async function guardarNombrePerfil() {
    const msg = document.getElementById('perfil-config-msg');
    const nuevo = document.getElementById('perfil-nombre').value.trim();
    if (!nuevo || (perfilActual && nuevo === perfilActual.username)) return;
    let res;
    try { res = await window.pywebview.api.cambiar_username(nuevo); } catch (e) { res = { exito: false, error: String(e) }; }
    if (!res || !res.exito) { msg.textContent = 'No se pudo cambiar el nombre: ' + ((res && res.error) || 'error desconocido'); return; }
    if (res.perfil) perfilActual = res.perfil;
    await cargarPerfilUsuario();
    mensajeOk(msg, 'Nombre guardado');
    actualizarVistaPerfil();
}

// Guarda la biografía.
async function guardarPerfil() {
    const nuevaBio = document.getElementById('profile-bio').value;
    const res = await window.pywebview.api.actualizar_perfil(nuevaBio);
    if (res && res.exito) {
        if (res.perfil) perfilActual = res.perfil;
        pintarMiBio(nuevaBio);
        mensajeOk(document.getElementById('perfil-config-msg'), 'Biografía guardada');
        await cargarPerfilUsuario();
    } else {
        alert("Error al actualizar biografía: " + (res ? res.error : "error desconocido"));
    }
}


// Abre el selector de archivos y actualiza la foto.
async function subirNuevaFoto() {
    try {
        const res = await window.pywebview.api.seleccionar_foto_avatar();
        if (res && res.exito) {
            if (res.perfil) {
                perfilActual = res.perfil;
            } else {
                if (!perfilActual) perfilActual = {};
                perfilActual.avatar_url = res.avatar_url;
            }
            
            document.getElementById('header-avatar').src = res.avatar_url;
            document.getElementById('profile-avatar').src = res.avatar_url;
            document.getElementById('vista-avatar').src = res.avatar_url;
            avisoPost('Foto de perfil actualizada.');
        } else if (res && res.error && res.error !== "No se seleccionó ninguna imagen.") {
            alert("Error al subir foto: " + res.error);
        }
    } catch (e) {
        alert("Error al abrir selector de imagen: " + e);
    }
}

// Llena la lista de consolas de la barra lateral.
async function cargarConsolas() {
    try {
        const consolas = await window.pywebview.api.obtener_consolas();
        const list = document.getElementById('console-list');
        list.innerHTML = `<li class="${consolaSeleccionada === 'todas' ? 'active' : ''}" onclick="seleccionarConsola('todas', this)">Todas</li>`;

        if (consolas && consolas.length > 0) {
            consolas.forEach(c => {
                const consolaId = c.id || (Array.isArray(c) ? c[0] : null);
                const nombreConsola = c.nombre || (Array.isArray(c) ? c[1] : "Consola");
                
                const li = document.createElement('li');
                li.innerText = nombreConsola;
                if (consolaId === consolaSeleccionada) li.classList.add('active');
                li.onclick = () => seleccionarConsola(consolaId, li);
                list.appendChild(li);
            });
        }
    } catch (e) {
        console.error("Error al cargar consolas:", e);
    }
}

// Filtra la biblioteca por la consola elegida.
function seleccionarConsola(id, elemento) {
    consolaSeleccionada = id;
    window.pywebview.api.recordar('consola', id).catch(() => {});
    volverABiblioteca();
    
    const items = document.querySelectorAll('#console-list li');
    items.forEach(item => item.classList.remove('active'));
    if (elemento) elemento.classList.add('active');

    filtrarCatalogo();
}

// Vuelve a pedir los juegos según la búsqueda y la consola.
async function filtrarCatalogo() {
    try {
        const textoBusqueda = document.getElementById('search-input').value;
        const juegos = await window.pywebview.api.obtener_juegos_filtrados(textoBusqueda, consolaSeleccionada);
        renderizarJuegos(ordenarJuegos(juegos || []));
        pintarRecientes(juegos || []);
    } catch (e) {
        console.error("Error al filtrar catálogo:", e);
    }
}

// Abre un juego; si tiene varias versiones o discos, pide elegir primero.
async function lanzarJuego(gameId) {
    try {
        const res = await window.pywebview.api.lanzar_juego(gameId);
        
        if (res && res.exito) {
            if (res.interno) abrirGameBoy(res);
            return;
        } else if (res && res.requiere_seleccion) {
            let mensaje = "Se encontraron varias opciones para este juego. Elegí cuál abrir:\n\n";
            res.opciones.forEach((op, index) => {
                mensaje += `${index + 1}: ${op.descripcion}\n`;
            });

            const seleccion = prompt(mensaje, "1");
            if (seleccion !== null) {
                const indice = parseInt(seleccion.trim()) - 1;
                if (!isNaN(indice) && indice >= 0 && indice < res.opciones.length) {
                    const elegido = await window.pywebview.api.lanzar_juego(res.opciones[indice].id, true);
                    if (elegido && elegido.interno) abrirGameBoy(elegido);
                    else if (!elegido || !elegido.exito) {
                        alert("No se pudo iniciar el juego: " + (elegido ? elegido.error : "Error desconocido"));
                    }
                }
            }
        } else if (res && res.sin_archivo) {
            if (!confirm('Este juego está en tu biblioteca sin su archivo. ¿Querés elegir el archivo del juego en tu PC?')) return;
            const elegido = await window.pywebview.api.elegir_archivo_juego(gameId);
            if (!elegido || !elegido.exito) return;
            filtrarCatalogo();
            if (juegoDetalleActual && juegoDetalleActual.id === gameId) await abrirDetalle({ id: elegido.id });
            await lanzarJuego(elegido.id);
        } else {
            alert("No se pudo iniciar el juego: " + (res ? res.error : "Error desconocido"));
        }
    } catch (e) {
        console.error("Error al lanzar juego:", e);
    }
}

// Pide cada carátula al acercarse a la pantalla: con muchos juegos, pedirlas todas juntas trabaría la app.
const observadorPortadas = new IntersectionObserver(entradas => {
    entradas.filter(e => e.isIntersecting).forEach(e => {
        observadorPortadas.unobserve(e.target);
        e.target.cargarPortada();
    });
}, { rootMargin: '300px' });

// Crea la carátula; si no hay imagen, queda el emoji.
function crearPortada(juego, nombre) {
    const wrapper = document.createElement('div');
    wrapper.className = 'game-cover-wrapper';

    const fallback = document.createElement('div');
    fallback.className = 'game-cover-fallback';
    fallback.appendChild(icono('gamepad-2'));

    if (!juego.portada_path) {
        wrapper.appendChild(fallback);
        return wrapper;
    }

    wrapper.cargarPortada = async () => {
        let dataUri = '';
        try {
            dataUri = await window.pywebview.api.obtener_portada_data_uri(juego.portada_path);
        } catch (e) { /* se muestra el emoji */ }
        if (!dataUri) {
            wrapper.appendChild(fallback);
            return;
        }
        const img = document.createElement('img');
        img.alt = nombre;
        img.src = dataUri;
        wrapper.appendChild(img);
    };
    observadorPortadas.observe(wrapper);
    return wrapper;
}

// Dibuja la grilla de juegos.
// "Menos de un minuto", "45 minutos" o "3,5 horas", como en Steam.
function formatearTiempo(segundos) {
    if (!segundos) return '';
    if (segundos < 60) return 'Menos de un minuto';
    if (segundos < 3600) return `${Math.round(segundos / 60)} minutos`;
    return `${(segundos / 3600).toLocaleString('es-AR', { maximumFractionDigits: 1 })} horas`;
}

// La base guarda la fecha en UTC sin zona: "2026-11-11 22:10:05".
const fechaLocal = texto => texto ? formatearFecha(texto.replace(' ', 'T') + 'Z') : '';

// Ordena la biblioteca según el selector (nombre, recientes o tiempo)
function ordenarJuegos(juegos) {
    const orden = document.getElementById('biblio-orden').value;
    if (orden === 'recientes') return [...juegos].sort((a, b) => (b.ultima_vez || '').localeCompare(a.ultima_vez || ''));
    if (orden === 'tiempo') return [...juegos].sort((a, b) => (b.segundos || 0) - (a.segundos || 0));
    return juegos;   // la base ya los da en orden alfabético
}

// Python avisa cuando se cierra un emulador: se actualizan el estante, el orden y la pantalla del juego abierto.
async function alCerrarJuego() {
    await filtrarCatalogo();
    if (!juegoDetalleActual) return;
    const id = juegoDetalleActual.id;
    let res;
    try { res = await window.pywebview.api.obtener_detalle_juego(id); } catch (e) { return; }
    if (!res || !res.exito || !juegoDetalleActual || juegoDetalleActual.id !== id) return;
    document.getElementById('detail-ultima').textContent = fechaLocal(res.juego.ultima_vez) || 'Nunca';
    document.getElementById('detail-tiempo').textContent = formatearTiempo(res.juego.segundos) || 'Sin registrar';
}

// Estante de arriba: los últimos jugados de lo que se está mostrando.
function pintarRecientes(juegos) {
    const recientes = juegos.filter(j => j.ultima_vez).sort((a, b) => b.ultima_vez.localeCompare(a.ultima_vez)).slice(0, 8);
    const fila = document.getElementById('biblio-recientes-fila');
    fila.innerHTML = '';
    document.getElementById('biblio-recientes').style.display = recientes.length ? '' : 'none';
    recientes.forEach(j => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'biblio-reciente';
        card.appendChild(crearPortada(j, j.titulo));
        const info = nodo('div', 'biblio-reciente-info');
        info.append(nodo('strong', '', j.titulo), nodo('span', '', [fechaLocal(j.ultima_vez), formatearTiempo(j.segundos)].filter(Boolean).join(' · ')));
        card.appendChild(info);
        card.onclick = () => abrirDetalle(j);
        fila.appendChild(card);
    });
}

// Dibuja las tarjetas de la biblioteca
function renderizarJuegos(juegos) {
    const grid = document.getElementById('game-grid');
    observadorPortadas.disconnect();   // las tarjetas anteriores ya no se muestran
    grid.innerHTML = '';
    document.getElementById('biblio-total').textContent = juegos && juegos.length ? `(${juegos.length})` : '';

    if (!juegos || juegos.length === 0) {
        grid.innerHTML = '<p style="color: #a0a0a0;">No se encontraron juegos.</p>';
        return;
    }

    juegos.forEach(juego => {
        const nombreJuego = juego.nombre || juego.titulo || juego.title || juego.name || '';
        const consolaJuego = juego.nombre_consola || juego.consola || '';

        const card = document.createElement('div');
        card.className = 'game-card';
        card.appendChild(crearPortada(juego, nombreJuego));

        const info = document.createElement('div');
        info.className = 'game-info';
        const titulo = document.createElement('h3');
        titulo.textContent = nombreJuego;
        titulo.title = nombreJuego;
        const consola = document.createElement('p');
        consola.style.cssText = 'color: #45A29E; font-size: 0.82em;';
        consola.textContent = consolaJuego;
        info.append(titulo, consola);
        if (juego.segundos) info.appendChild(nodo('p', 'game-tiempo', formatearTiempo(juego.segundos)));
        card.appendChild(info);

        card.onclick = () => abrirDetalle(juego);
        grid.appendChild(card);
    });
}

let escaneoEnCurso = false;

// Botón Escanear: inicia el proceso en segundo plano.
async function escanearRoms() {
    if (escaneoEnCurso) return;
    try {
        const res = await window.pywebview.api.escanear_roms();
        if (!res || !res.exito) {
            alert("No se pudo iniciar el escaneo.");
            return;
        }
        seguirEscaneo();
    } catch (e) {
        console.error("Error al escanear ROMs:", e);
        alert("Hubo un error al iniciar el escaneo.");
    }
}

// Consulta el progreso y refresca la biblioteca cuando hay novedades.
async function seguirEscaneo() {
    escaneoEnCurso = true;
    const btn = document.getElementById('btn-scan');
    // El progreso se muestra en la cabecera y también dentro de Configuración
    const label = { set textContent(t) {
        ['scan-status', 'scan-status-config'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = t;
        });
    } };
    btn.disabled = true;

    let ultimo = '';
    let estado = null;
    try {
        do {
            await new Promise(r => setTimeout(r, 1500));
            estado = await window.pywebview.api.obtener_estado_escaneo();
            if (!estado) break;

            if (estado.portadas_total > 0) {
                label.textContent = `Carátulas ${estado.portadas_hechas}/${estado.portadas_total}`;
            } else {
                label.textContent = `${estado.fase || 'Escaneando…'} ${estado.juegos || ''}`.trim();
            }

            // Refrescar el catálogo solo cuando hay novedades
            const firma = `${estado.juegos}|${estado.portadas_ok}`;
            if (firma !== ultimo) {
                ultimo = firma;
                await cargarConsolas();
                await filtrarCatalogo();
            }
        } while (estado && estado.activo);

        await cargarConsolas();
        await filtrarCatalogo();
        if (document.getElementById('settings-modal').style.display === 'flex') cargarRutasConfig();
        label.textContent = estado && estado.portadas_total > 0
            ? `Listo: ${estado.portadas_ok}/${estado.portadas_total} carátulas`
            : 'Escaneo finalizado';
    } catch (e) {
        console.error("Error siguiendo el escaneo:", e);
        label.textContent = '';
    } finally {
        btn.disabled = false;
        escaneoEnCurso = false;
        setTimeout(() => { label.textContent = ''; }, 5000);
    }
}

// ============================================================================
// SESIÓN RECORDADA ("Recuérdame")
// ============================================================================

// Al abrir la app, entra solo si había una sesión recordada.
// Modo medición (RETRO_TIEMPOS=1): sin él, Python no escribe nada.
const marcarArranque = etapa => window.pywebview.api.marcar_arranque(etapa).catch(() => {});

// Al abrir la app, entra solo si quedó la sesión recordada
async function intentarRestaurarSesion() {
    marcarArranque('ventana lista');
    try {
        const res = await window.pywebview.api.restaurar_sesion();
        marcarArranque(res && res.exito ? 'sesión restaurada' : 'sin sesión guardada');
        if (res && res.exito) {
            usuarioActual = res.usuario;
            await cargarPantallaPrincipal();
            marcarArranque('biblioteca visible');
        }
    } catch (e) {
        console.error("Error al restaurar sesión:", e);
    } finally {
        mostrarPantallaCarga(false);
    }
}
window.addEventListener('pywebviewready', intentarRestaurarSesion);

// Pide el código enviado por correo.
function abrirModalCodigo(email) {
    document.getElementById('code-email').textContent = email;
    document.getElementById('code-input').value = '';
    document.getElementById('code-msg').textContent = '';
    document.getElementById('code-modal').style.display = 'flex';
    document.getElementById('code-input').focus();
}

// Cierra esa ventana sin recordar la sesión.
function omitirCodigo() {
    document.getElementById('code-modal').style.display = 'none';
}

// Verifica el código.
async function confirmarCodigo() {
    const codigo = document.getElementById('code-input').value.trim();
    const msg = document.getElementById('code-msg');
    if (!codigo) {
        msg.textContent = 'Ingresá el código que te llegó por correo.';
        return;
    }
    try {
        const res = await window.pywebview.api.confirmar_recordar(codigo);
        if (res && res.exito) {
            omitirCodigo();
            alert('¡Listo! La próxima vez entrarás automáticamente.');
        } else {
            msg.textContent = res ? res.error : 'No se pudo verificar el código.';
        }
    } catch (e) {
        msg.textContent = 'Error: ' + e;
    }
}

// Pide un código nuevo.
async function reenviarCodigo() {
    const msg = document.getElementById('code-msg');
    try {
        const res = await window.pywebview.api.reenviar_codigo_recordar();
        msg.textContent = res && res.exito ? 'Te enviamos un código nuevo.' : (res ? res.error : 'No se pudo reenviar.');
    } catch (e) {
        msg.textContent = 'Error: ' + e;
    }
}

// Corta las llamadas, sale de la cuenta y limpia la pantalla.
async function cerrarSesion() {
    if (!confirm('¿Cerrar sesión? Dejará de recordarse tu cuenta en este equipo.')) return;
    try { await llamadasDetener(); } catch (e) { /* se sigue igual */ }
    try { await window.pywebview.api.cerrar_sesion(); } catch (e) { /* se sigue igual */ }

    usuarioActual = null;
    perfilActual = null;
    consolaSeleccionada = 'todas';
    llavesCerrar();
    cerrarCodigoSeguridad();
    cerrarConfiguracion();
    volverABiblioteca();
    detenerInsignias();
    detenerLatido();
    reiniciarEstadoUI();
    mostrarVista('biblioteca', false);
    document.getElementById('app-screen').style.display = 'none';
    document.getElementById('auth-screen').style.display = 'flex';
    document.getElementById('login-pass').value = '';
    document.getElementById('login-remember').checked = false;
}

// ============================================================================
// ENLACES
// ============================================================================

// Abre un enlace en el navegador; Python solo permite sitios de confianza.
function abrirEnlace(url) {
    window.pywebview.api.abrir_enlace(url);
}

// ============================================================================
// CONFIGURACIÓN (estilo "Parámetros" de Steam)
// ============================================================================

// Abre Configuración en la sección indicada.
function abrirConfiguracion(seccion) {
    document.getElementById('settings-modal').style.display = 'flex';
    seleccionarSeccionConfig(seccion || 'paths');
}

// Cierra Configuración.
function cerrarConfiguracion() {
    document.getElementById('settings-modal').style.display = 'none';
}

// Muestra una sección de Configuración y carga sus datos.
function seleccionarSeccionConfig(nombre) {
    document.querySelectorAll('.settings-section').forEach(s => s.style.display = 'none');
    document.getElementById('settings-' + nombre).style.display = 'block';
    document.querySelectorAll('.settings-nav li').forEach(li => {
        li.classList.toggle('active', li.dataset.section === nombre);
    });

    if (nombre === 'perfil') cargarSeccionPerfil();
    else if (nombre === 'paths') cargarRutasConfig();
    else if (nombre === 'audio') cargarConfigAudio();
    else if (nombre === 'ra') cargarEstadoRA();
    else if (nombre === 'privacy') cargarPrivacidad();
    else if (nombre === 'info') cargarInfoLauncher();
}

// Fila de texto "etiqueta: ruta".
function filaRuta(etiqueta, valor) {
    const fila = document.createElement('div');
    fila.className = 'path-row';
    const label = document.createElement('span');
    label.textContent = etiqueta;
    const code = document.createElement('code');
    code.textContent = valor;
    fila.append(label, code);
    return fila;
}

// Sección Rutas: carpetas y una tarjeta por cada consola con juegos.
async function cargarRutasConfig() {
    const cont = document.getElementById('paths-content');
    cont.replaceChildren(mensajeCargando());
    try {
        const cfg = await window.pywebview.api.obtener_config_rutas();
        cont.innerHTML = '';
        cont.append(
            filaRuta('Carpeta base de ROMs', cfg.roms_base),
            filaRuta('Carpeta de carátulas', cfg.boxarts)
        );

        const titulo = document.createElement('h3');
        titulo.className = 'settings-subtitle';
        titulo.textContent = 'Emuladores por consola';
        cont.appendChild(titulo);

        if (!cfg.consolas || cfg.consolas.length === 0) {
            const vacio = document.createElement('p');
            vacio.className = 'settings-help';
            vacio.textContent = 'Todavía no hay juegos escaneados. Poné tus ROMs en la carpeta de cada consola y tocá "Escanear ROMs": las consolas con juegos aparecerán acá.';
            cont.appendChild(vacio);
            return;
        }
        cfg.consolas.forEach(c => cont.appendChild(tarjetaEmulador(c)));
    } catch (e) {
        cont.textContent = 'Error al cargar la configuración: ' + e;
    }
}

// Tarjeta para elegir y guardar el emulador de una consola.
function tarjetaEmulador(c) {
    const card = document.createElement('div');
    card.className = 'emu-card';

    const cabecera = document.createElement('div');
    cabecera.className = 'emu-card-head';
    const nombre = document.createElement('strong');
    nombre.textContent = c.nombre;
    const cantidad = document.createElement('span');
    cantidad.textContent = `${c.total_juegos} juego${c.total_juegos === 1 ? '' : 's'}`;
    cabecera.append(nombre, cantidad);

    const roms = document.createElement('p');
    roms.className = 'emu-card-roms';
    roms.textContent = 'ROMs: ' + (c.ruta_roms || '(sin definir)');

    const fila = document.createElement('div');
    fila.className = 'emu-card-row';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'settings-input';
    input.placeholder = 'Ruta del emulador (ej: /usr/bin/retroarch)';
    input.value = c.ruta_emulador || '';

    const btnExaminar = document.createElement('button');
    btnExaminar.className = 'btn-secondary-sm';
    btnExaminar.textContent = 'Examinar…';
    btnExaminar.onclick = async () => {
        const ruta = await window.pywebview.api.seleccionar_ejecutable_emulador();
        if (ruta) input.value = ruta;
    };

    const msg = document.createElement('span');
    msg.className = 'settings-msg';

    const btnGuardar = document.createElement('button');
    btnGuardar.className = 'btn-primary-sm';
    btnGuardar.textContent = 'Guardar';
    btnGuardar.onclick = async () => {
        const res = await window.pywebview.api.guardar_ruta_emulador(c.id, input.value);
        if (res && res.exito) mensajeOk(msg, 'Guardado'); else msg.textContent = res ? res.error : 'Error';
        msg.style.color = res && res.exito ? '#66FCF1' : '#ff4d4d';
    };

    fila.append(input, btnExaminar, btnGuardar);
    card.append(cabecera, roms, fila, msg);
    return card;
}

// Sección RetroAchievements: muestra si hay una cuenta conectada.
async function cargarEstadoRA() {
    try {
        const est = await window.pywebview.api.obtener_estado_ra();
        document.getElementById('ra-user').value = est.usuario || '';
        const key = document.getElementById('ra-key');
        key.value = '';
        key.placeholder = est.configurado ? '•••••••• (guardada)' : 'Tu Web API Key';
        const status = document.getElementById('ra-status');
        status.textContent = est.configurado ? `Cuenta conectada: ${est.usuario}` : 'Sin cuenta conectada.';
        status.style.color = est.configurado ? '#66FCF1' : '#a0a0a0';
    } catch (e) {
        console.error(e);
    }
}

// Prueba y guarda las credenciales.
async function guardarCredencialesRA() {
    const status = document.getElementById('ra-status');
    status.style.color = '#a0a0a0';
    status.textContent = 'Comprobando…';
    const res = await window.pywebview.api.guardar_credenciales_ra(
        document.getElementById('ra-user').value,
        document.getElementById('ra-key').value
    );
    if (res && res.exito) {
        document.getElementById('ra-key').value = '';
        await cargarEstadoRA();
    } else {
        status.style.color = '#ff4d4d';
        status.textContent = res ? res.error : 'No se pudo guardar.';
    }
}

// Desconecta la cuenta.
async function borrarCredencialesRA() {
    await window.pywebview.api.borrar_credenciales_ra();
    await cargarEstadoRA();
}

// Sección Información.
async function cargarInfoLauncher() {
    try {
        const info = await window.pywebview.api.obtener_info_launcher();
        document.getElementById('info-version').textContent = info.version;
        document.getElementById('info-dev').textContent = info.desarrollador;
        document.getElementById('info-juegos').textContent = info.juegos;
        document.getElementById('info-emus').textContent = info.emuladores;
        const gh = document.getElementById('info-github');
        gh.textContent = info.github;
        gh.dataset.url = info.github;
    } catch (e) {
        console.error(e);
    }
}

// ============================================================================
// DETALLE DE JUEGO (estilo biblioteca de Steam)
// ============================================================================

let juegoDetalleActual = null;
let opinionPuntuacion = 0;
let scrollBiblioteca = 0;

// Al escribir en el buscador: vuelve a la biblioteca y filtra.
function alBuscar() {
    volverABiblioteca();
    filtrarCatalogo();
}

// Abre la pantalla de un juego y recuerda la posición de la biblioteca.
async function abrirDetalle(juego) {
    const biblioteca = document.querySelector('.game-grid-container');
    scrollBiblioteca = biblioteca.scrollTop;

    let res;
    try {
        res = await window.pywebview.api.obtener_detalle_juego(juego.id);
    } catch (e) {
        alert("No se pudo abrir el juego: " + e);
        return;
    }
    if (!res || !res.exito) {
        alert(res ? res.error : "No se pudo abrir el juego.");
        return;
    }

    juegoDetalleActual = res.juego;
    pintarDetalle(juegoDetalleActual);

    biblioteca.style.display = 'none';
    const detalle = document.getElementById('game-detail');
    detalle.style.display = 'block';
    detalle.scrollTop = 0;

    cargarLogros(juegoDetalleActual.id);
    cargarAmigos(juegoDetalleActual.id);
}

// Cierra el detalle y restaura la posición.
function volverABiblioteca() {
    const detalle = document.getElementById('game-detail');
    if (detalle.style.display === 'none') return;
    detalle.style.display = 'none';
    const biblioteca = document.querySelector('.game-grid-container');
    biblioteca.style.display = '';
    biblioteca.scrollTop = scrollBiblioteca;
    juegoDetalleActual = null;
}

// Llena la pantalla de detalle con los datos del juego.
function pintarDetalle(j) {
    document.getElementById('detail-title').textContent = j.titulo;
    document.getElementById('detail-console').textContent =
        j.consola + (j.sin_archivo ? ' · Sin archivo: al jugar lo elegís' : (j.total_variantes > 1 ? ` · ${j.total_variantes} versiones/discos` : ''));
    document.getElementById('detail-quitar').style.display = j.sin_archivo ? '' : 'none';
    document.getElementById('detail-ultima').textContent = fechaLocal(j.ultima_vez) || 'Nunca';
    document.getElementById('detail-tiempo').textContent = formatearTiempo(j.segundos) || 'Sin registrar';
    document.getElementById('detail-logros').textContent = '—';
    document.getElementById('detail-logros-barra').style.width = '0%';

    const cover = document.getElementById('detail-cover');
    cover.innerHTML = '';
    cover.appendChild(crearPortada(j, j.titulo));

    const fondo = document.getElementById('detail-hero-bg');
    fondo.style.backgroundImage = 'none';
    fondo.dataset.juego = j.titulo;
    if (j.portada_path) {
        window.pywebview.api.obtener_portada_data_uri(j.portada_path).then(uri => {
            if (uri && fondo.dataset.juego === j.titulo) fondo.style.backgroundImage = `url("${uri}")`;   // pudo cambiar de juego
        }).catch(() => { /* queda sin fondo */ });
    }

    opinionPuntuacion = (j.opinion && j.opinion.puntuacion) || 0;
    document.getElementById('opinion-alcance').value = !j.opinion ? 'todos' : (!j.opinion.publica ? 'privada' : (j.opinion.para_todos ? 'todos' : 'amigos'));
    document.getElementById('opinion-text').value = (j.opinion && j.opinion.texto) || '';
    document.getElementById('opinion-msg').textContent = '';
    pintarEstrellas();
}

// Quita de la biblioteca un juego agregado desde el Catálogo sin su archivo.
async function quitarDeBiblioteca() {
    if (!juegoDetalleActual || !confirm(`¿Quitar "${juegoDetalleActual.titulo}" de tu biblioteca?`)) return;
    const res = await window.pywebview.api.quitar_de_biblioteca(juegoDetalleActual.id);
    if (!res || !res.exito) return alert((res && res.error) || 'No se pudo quitar.');
    volverABiblioteca();
    filtrarCatalogo();
}

// Botón Jugar del detalle.
function jugarDesdeDetalle() {
    if (juegoDetalleActual) lanzarJuego(juegoDetalleActual.id);
}

// Elige estrellas; tocar la misma las quita.
function elegirPuntuacion(valor) {
    opinionPuntuacion = (opinionPuntuacion === valor) ? 0 : valor;
    pintarEstrellas();
}

// Rellena las estrellas según la puntuación.
function pintarEstrellas() {
    document.querySelectorAll('#opinion-stars span').forEach(s => {
        s.classList.toggle('on', Number(s.dataset.v) <= opinionPuntuacion);
    });
}

// Guarda la opinión del juego.
async function guardarOpinion() {
    if (!juegoDetalleActual) return;
    const msg = document.getElementById('opinion-msg');
    const alcance = document.getElementById('opinion-alcance').value;
    try {
        const res = await window.pywebview.api.guardar_opinion(
            juegoDetalleActual.id,
            opinionPuntuacion,
            document.getElementById('opinion-text').value,
            alcance !== 'privada',
            alcance === 'todos'
        );
        if (res && res.exito) {
            mensajeOk(msg, res.aviso ? `Guardada en tu equipo. No se pudo publicar: ${res.aviso}` : 'Opinión guardada');
            cargarAmigos(juegoDetalleActual.id);
        } else {
            msg.textContent = (res && res.error) || 'Error al guardar.';
        }
    } catch (e) {
        msg.textContent = 'Error: ' + e;
    }
}

// Explica por qué no hay logros para mostrar.
function mensajeLogros(cont, res) {
    const p = document.createElement('p');
    p.className = 'settings-help';
    const motivo = res ? res.motivo : 'error';

    if (motivo === 'sin_credenciales') {
        p.textContent = 'Conectá tu cuenta de RetroAchievements para ver los logros de este juego.';
        const btn = document.createElement('button');
        btn.className = 'btn-primary-sm';
        btn.textContent = 'Conectar RetroAchievements';
        btn.onclick = () => abrirConfiguracion('ra');
        cont.append(p, btn);
        return;
    }
    if (motivo === 'consola_no_soportada') {
        p.textContent = 'RetroAchievements no tiene soporte para esta consola.';
    } else if (motivo === 'sin_logros') {
        p.textContent = 'No se encontraron logros de RetroAchievements para este juego. (Más adelante: logros personalizados.)';
    } else {
        p.textContent = (res && res.error) || 'No se pudieron cargar los logros.';
    }
    cont.appendChild(p);
}

// Trae los logros de un juego de la biblioteca.
async function cargarLogros(id) {
    const cont = document.getElementById('achievements-content');
    cont.replaceChildren(mensajeCargando('Cargando logros…'));

    let res;
    try {
        res = await window.pywebview.api.obtener_logros_juego(id);
    } catch (e) {
        res = { exito: false, motivo: 'error', error: String(e) };
    }
    if (!juegoDetalleActual || juegoDetalleActual.id !== id) return;  // el usuario ya cambió de pantalla
    pintarLogros(cont, res);
    if (res && res.exito) {
        document.getElementById('detail-logros').textContent = `${res.obtenidos}/${res.total}`;
        document.getElementById('detail-logros-barra').style.width = Math.round(res.obtenidos * 100 / (res.total || 1)) + '%';
    }
}

// Dibuja los logros con la barra de progreso.
function pintarLogros(cont, res) {
    cont.innerHTML = '';
    if (!res || !res.exito) {
        mensajeLogros(cont, res);
        return;
    }

    const pct = res.total ? Math.round((res.obtenidos / res.total) * 100) : 0;
    const resumen = document.createElement('div');
    resumen.className = 'ach-summary';
    const texto = document.createElement('span');
    texto.textContent = `${res.obtenidos}/${res.total} logros · ${res.puntos_obtenidos}/${res.puntos_total} pts (${pct}%)`;
    const enlace = document.createElement('button');
    enlace.className = 'btn-secondary-sm';
    enlace.textContent = 'Ver en RetroAchievements';
    enlace.onclick = () => abrirEnlace(res.url);
    resumen.append(texto, enlace);

    const barra = document.createElement('div');
    barra.className = 'ach-bar';
    const relleno = document.createElement('div');
    relleno.className = 'ach-bar-fill';
    relleno.style.width = pct + '%';
    barra.appendChild(relleno);

    const lista = document.createElement('div');
    lista.className = 'ach-list';
    res.logros.forEach(l => {
        const item = document.createElement('div');
        item.className = 'ach-item' + (l.obtenido ? '' : ' locked');

        if (l.badge_url) {
            const img = document.createElement('img');
            img.src = l.badge_url;
            img.alt = '';
            img.loading = 'lazy';
            img.onerror = () => { img.style.visibility = 'hidden'; };
            item.appendChild(img);
        }

        const info = document.createElement('div');
        info.className = 'ach-info';
        const t = document.createElement('strong');
        t.textContent = l.titulo;
        const d = document.createElement('small');
        d.textContent = l.descripcion;
        info.append(t, d);

        const meta = document.createElement('div');
        meta.className = 'ach-meta';
        // Un dato por línea (styles.css: white-space: pre-line) para que la columna no aplaste el nombre del logro
        meta.textContent = [`${l.puntos} pts`, l.obtenido ? (l.fecha || '').slice(0, 10) : '',
            l.porcentaje === null || l.porcentaje === undefined ? '' : `${l.porcentaje}% de los jugadores`].filter(Boolean).join('\n');
        if (l.obtenido && l.hardcore) meta.prepend(icono('flame', 'icono-fuego'), ' ');

        item.append(info, meta);
        lista.appendChild(item);
    });

    cont.append(resumen, barra, lista);
}

// Amigos: la parte de servidor todavía no existe (se desarrollará más adelante).
// La interfaz ya consulta la API y muestra las listas cuando lleguen datos.
async function cargarAmigos(id) {
    let res = null;
    try {
        res = await window.pywebview.api.obtener_amigos_juego(id);
    } catch (e) { /* se muestran los vacíos */ }
    if (!juegoDetalleActual || juegoDetalleActual.id !== id) return;

    pintarAmigos(document.getElementById('friends-played'), res && res.jugaron,
        'Ninguno de tus amigos jugó este juego todavía.');
    pintarAmigos(document.getElementById('friends-wishlist'), res && res.deseado,
        'Ninguno de tus amigos lo tiene en su lista de deseados.');
    pintarOpiniones(document.getElementById('friends-opiniones'), res && res.opiniones, juegoDetalleActual.titulo);
}

// Lista de amigos que jugaron o desean el juego.
function pintarAmigos(el, amigos, textoVacio) {
    el.innerHTML = '';
    if (!amigos || amigos.length === 0) {
        const p = document.createElement('p');
        p.className = 'empty-state';
        p.textContent = textoVacio;
        el.appendChild(p);
        return;
    }
    amigos.forEach(a => {
        const fila = document.createElement('div');
        fila.className = 'friend-item';

        const img = document.createElement('img');
        img.src = avatarDe(a);
        img.alt = '';
        img.onerror = () => { img.style.visibility = 'hidden'; };

        const info = document.createElement('div');
        info.className = 'friend-info';
        const nombre = document.createElement('span');
        nombre.textContent = a.username || String(a);
        const sub = document.createElement('small');
        sub.textContent = a.veces
            ? `${a.veces} ${a.veces === 1 ? 'vez' : 'veces'} · ${formatearFecha(a.ultima_vez)}`
            : (a.agregado_en ? `Lo quiere desde ${formatearFecha(a.agregado_en)}` : '');
        info.append(nombre, sub);

        fila.append(img, info);
        if (a.user_id) {
            fila.classList.add('clickable');
            fila.onclick = () => irAPerfilAmigo(a.user_id);
        }
        el.appendChild(fila);
    });
}

// ============================================================================
// NAVEGACIÓN PRINCIPAL (SOCIAL · BIBLIOTECA · NOTICIAS · CATÁLOGO)
// ============================================================================

let vistaActual = 'biblioteca';

// Cambia de pestaña principal y detiene lo que deja de verse.
// "recordar" es false cuando la app vuelve sola a la biblioteca (al cerrar o abrir sesión): no es una elección tuya.
function mostrarVista(nombre, recordar = true) {
    vistaActual = nombre;
    if (recordar) window.pywebview.api.recordar('vista', nombre).catch(() => {});
    document.querySelectorAll('.view').forEach(v => {
        const visible = v.id === 'view-' + nombre;
        if (visible && v.style.display === 'none') {   // aparece con un fundido; se reinicia aunque ya se haya usado
            v.classList.remove('vista-entra');
            void v.offsetWidth;
            v.classList.add('vista-entra');
        }
        v.style.display = visible ? '' : 'none';
    });
    document.querySelectorAll('.nav-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.view === nombre);
    });

    if (nombre === 'noticias') cargarNoticias();
    if (nombre === 'catalogo') abrirCatalogo();
    if (nombre === 'social') {
        abrirSocial();
    } else {
        detenerSocial();
        detenerChat();
        cerrarPicker();
    }
}

// ============================================================================
// SOCIAL
// ============================================================================

let socialSeccion = 'amigos';
let socialTimer = null;
let busquedaTimer = null;

// Entra a Social y refresca cada 30 s qué juegan tus amigos.
function abrirSocial() {
    seleccionarSeccionSocial(socialSeccion);
    detenerSocial();
    // Se refresca solo para ver qué juegan tus amigos
    socialTimer = setInterval(() => {
        if (vistaActual === 'social' && socialSeccion === 'amigos') {
            if (perfilAjenoId) cargarPerfilAjeno(); else cargarSocial();
        }
    }, 30000);
}

// Detiene ese refresco.
function detenerSocial() {
    if (socialTimer) clearInterval(socialTimer);
    socialTimer = null;
}

// Muestra una sección de Social y carga sus datos.
function seleccionarSeccionSocial(nombre) {
    socialSeccion = nombre;
    if (nombre !== 'chat') detenerChat();
    if (nombre !== 'publicaciones') cerrarPicker();
    document.querySelector('.social-content').classList.toggle('chat-vista', nombre === 'chat');
    perfilAjenoId = null;
    document.getElementById('social-perfil').style.display = 'none';
    document.querySelectorAll('.social-nav li').forEach(li => {
        li.classList.toggle('active', li.dataset.social === (nombre === 'chat' ? 'amigos' : nombre));
    });

    const reales = { amigos: 'social-amigos', deseados: 'social-deseados', chat: 'social-chat', publicaciones: 'social-publicaciones' };
    Object.values(reales).forEach(id => document.getElementById(id).style.display = 'none');

    document.getElementById(reales[nombre]).style.display = 'block';
    if (nombre === 'amigos') cargarSocial();
    else if (nombre === 'deseados') abrirDeseados();
    else if (nombre === 'chat') abrirChat();
    else if (nombre === 'publicaciones') abrirPublicaciones();
}

// Foto del usuario, o una generada con su nombre si no tiene.
function avatarDe(u) {
    return (u.avatar_url && u.avatar_url.trim() !== '')
        ? u.avatar_url
        : `https://ui-avatars.com/api/?name=${encodeURIComponent(u.username || '?')}&background=45A29E&color=fff`;
}

// Crea un botón que se desactiva mientras se procesa, para evitar dobles clics.
function boton(texto, clase, accion) {
    const b = document.createElement('button');
    b.className = clase;
    b.append(...[].concat(texto));   // texto o [icono(...), ' texto']
    b.onclick = async () => {
        b.disabled = true;   // evita dobles clics mientras se procesa
        try { await accion(); } finally { b.disabled = false; }
    };
    return b;
}

// "En llamada · Jugando a X · PS1" (cualquiera de las dos partes puede faltar)
// Lo que está haciendo; si no está jugando ni en llamada, su estado (solo se conoce el de tus amigos).
function textoActividad(enLlamada, jugando, estado) {
    const juego = jugando ? `Jugando a ${jugando.titulo}` + (jugando.consola ? ` · ${jugando.consola}` : '') : '';
    return [enLlamada ? 'En llamada' : '', juego].filter(Boolean).join(' · ') || (ESTADOS[estado] ? ESTADOS[estado].texto : '');
}

// Fila de un usuario: foto, nombre, estado y acciones.
function filaUsuario(u, subtitulo, jugando, acciones) {
    const fila = document.createElement('div');
    fila.className = 'user-row';

    const img = document.createElement('img');
    img.src = avatarDe(u);
    img.alt = '';
    img.onerror = () => { img.style.visibility = 'hidden'; };

    const info = document.createElement('div');
    info.className = 'user-row-info';
    const nombre = document.createElement('span');
    nombre.className = 'user-row-name';
    nombre.textContent = u.username || 'Usuario';
    const sub = document.createElement('span');
    sub.className = 'user-row-sub' + (jugando ? ' playing' : '');
    sub.textContent = subtitulo || '';
    info.append(nombre, sub);

    const cont = document.createElement('div');
    cont.className = 'user-row-actions';
    acciones.forEach(a => cont.appendChild(a));

    if (u.user_id) {
        img.onclick = info.onclick = () => abrirPerfilAjeno(u.user_id);
    }
    // Amigos: punto de color con su estado sobre la foto
    let foto = img;
    if (u.estado) {
        foto = nodo('span', 'avatar-con-estado');
        foto.append(img, puntoEstado(u.estado));
    }
    fila.append(foto, info, cont);
    return fila;
}

// Título de una lista, con contador opcional.
function tituloBloque(texto, cantidad) {
    const h = document.createElement('h3');
    h.className = 'social-block-title';
    h.textContent = texto;
    if (cantidad !== undefined) {
        const c = document.createElement('span');
        c.className = 'count-badge';
        c.textContent = cantidad;
        h.appendChild(c);
    }
    return h;
}

// Texto para una lista vacía o que está cargando.
function mensajeVacio(texto) {
    const p = document.createElement('p');
    p.className = 'empty-state';
    p.textContent = texto;
    return p;
}

// Cubo animado para una lista que está cargando. Aparece con retraso (styles.css) para no parpadear si carga rápido.
function mensajeCargando(texto = 'Cargando…') {
    const cont = document.createElement('div');
    cont.className = 'cargador-lista';
    cont.setAttribute('role', 'status');
    cont.innerHTML = '<div class="cube-loader cube-loader-chico" aria-hidden="true"><div class="cube-top"></div><div class="cube-wrapper">' +
        '<span class="cube-span" style="--i:0"></span><span class="cube-span" style="--i:1"></span>' +
        '<span class="cube-span" style="--i:2"></span><span class="cube-span" style="--i:3"></span></div></div>';
    const p = document.createElement('p');
    p.textContent = texto;
    cont.appendChild(p);
    return cont;
}

// Dibuja solicitudes, amigos y solicitudes enviadas.
async function cargarSocial() {
    const cont = document.getElementById('friend-lists');
    if (!cont.children.length) cont.appendChild(mensajeCargando());
    let res;
    try {
        res = await window.pywebview.api.obtener_social();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }

    if (!res || !res.exito) {
        cont.innerHTML = '';
        const err = document.createElement('p');
        err.className = 'error-msg';
        err.textContent = (res && res.error) || 'No se pudo cargar la sección social.';
        cont.appendChild(err);
        return;
    }
    actualizarInsignias();   // también cuenta las invitaciones a grupos
    res.amigos.forEach(a => { estadosConocidos[a.user_id] = a.estado; });
    let grupos;
    try { grupos = await window.pywebview.api.obtener_grupos(); } catch (e) { grupos = null; }
    cont.innerHTML = '';
    pintarGrupos(cont, grupos);

    // Solicitudes recibidas (solo si hay)
    if (res.recibidas.length > 0) {
        cont.appendChild(tituloBloque('Solicitudes de amistad', res.recibidas.length));
        res.recibidas.forEach(u => {
            cont.appendChild(filaUsuario(u, 'Quiere ser tu amigo', false, [
                boton('Aceptar', 'btn-primary-sm', () => responderSolicitud(u.friendship_id, true)),
                boton('Rechazar', 'btn-secondary-sm', () => responderSolicitud(u.friendship_id, false)),
            ]));
        });
    }

    // Amigos
    cont.appendChild(tituloBloque('Amigos', res.amigos.length));
    if (res.amigos.length === 0) {
        cont.appendChild(mensajeVacio('Todavía no tenés amigos agregados. Buscá a alguien por su nombre de usuario en el cuadro de arriba.'));
    }
    res.amigos.forEach(u => {
        cont.appendChild(marcarNoLeidos(filaUsuario(u, textoActividad(u.en_llamada, u.jugando, u.estado), !!u.jugando || u.en_llamada, [
            conNoLeidos(botonIcono('message-circle', 'Enviar mensaje', () => irAlChat(u.user_id)), u.no_leidos),
            botonIcono('phone', 'Llamada de voz', () => llamarAmigo(u.user_id, u.username)),
            botonIcono('video', 'Videollamada', () => llamarAmigo(u.user_id, u.username, true)),
            menuAmigo(u),
        ]), u.no_leidos));
    });

    // Enviadas (solo si hay)
    if (res.enviadas.length > 0) {
        cont.appendChild(tituloBloque('Solicitudes enviadas', res.enviadas.length));
        res.enviadas.forEach(u => {
            cont.appendChild(filaUsuario(u, 'Esperando respuesta', false, [
                boton('Cancelar', 'btn-secondary-sm', () => quitarAmistad(u.friendship_id, null)),
            ]));
        });
    }
}

// Espera a que dejes de escribir antes de buscar.
function buscarUsuariosConRetraso() {
    clearTimeout(busquedaTimer);
    busquedaTimer = setTimeout(buscarUsuarios, 350);
}

// Busca usuarios por nombre y muestra la acción posible con cada uno.
async function buscarUsuarios() {
    const texto = document.getElementById('friend-search').value.trim();
    const cont = document.getElementById('friend-search-results');
    if (texto.length < 2) {
        cont.innerHTML = '';
        if (texto.length === 1) cont.appendChild(mensajeVacio('Escribí al menos 2 letras para buscar.'));
        return;
    }

    let res;
    try {
        res = await window.pywebview.api.buscar_usuarios(texto);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    // Si mientras tanto cambió el texto, esta respuesta ya no sirve
    if (document.getElementById('friend-search').value.trim() !== texto) return;

    cont.innerHTML = '';
    if (!res || !res.exito) {
        const err = document.createElement('p');
        err.className = 'error-msg';
        err.textContent = (res && res.error) || 'No se pudo buscar.';
        cont.appendChild(err);
        return;
    }

    cont.appendChild(tituloBloque('Resultados'));
    if (res.usuarios.length === 0) {
        cont.appendChild(mensajeVacio('No se encontró ningún usuario con ese nombre.'));
        return;
    }
    res.usuarios.forEach(u => {
        let accion;
        if (u.relacion === 'amigos') {
            accion = boton([icono('user-check'), ' Amigos'], 'btn-secondary-sm', () => {});
            accion.disabled = true;
        } else if (u.relacion === 'enviada') {
            accion = boton('Solicitud enviada', 'btn-secondary-sm', () => {});
            accion.disabled = true;
        } else if (u.relacion === 'recibida') {
            accion = boton('Aceptar solicitud', 'btn-primary-sm', () => responderSolicitud(u.friendship_id, true));
        } else {
            accion = boton('Agregar', 'btn-primary-sm', () => agregarAmigo(u.user_id));
        }
        cont.appendChild(filaUsuario(u, '', false, [accion]));
    });
}

// Vuelve a dibujar todo lo que depende de una amistad.
async function refrescarSocialYBusqueda() {
    await cargarSocial();
    await buscarUsuarios();
    if (perfilAjenoId) await cargarPerfilAjeno();
}

// Envía una solicitud de amistad.
async function agregarAmigo(userId) {
    const res = await window.pywebview.api.enviar_solicitud_amistad(userId);
    if (!res || !res.exito) alert(res ? res.error : 'No se pudo enviar la solicitud.');
    await refrescarSocialYBusqueda();
}

// Acepta o rechaza una solicitud.
async function responderSolicitud(friendshipId, aceptar) {
    const res = await window.pywebview.api.responder_solicitud_amistad(friendshipId, aceptar);
    if (!res || !res.exito) alert(res ? res.error : 'No se pudo responder la solicitud.');
    await refrescarSocialYBusqueda();
}

// Quita a un amigo, o cancela una solicitud si no se indica nombre.
async function quitarAmistad(friendshipId, nombre) {
    if (nombre && !confirm(`¿Quitar a ${nombre} de tus amigos?`)) return;
    const res = await window.pywebview.api.eliminar_amistad(friendshipId);
    if (!res || !res.exito) alert(res ? res.error : 'No se pudo completar la acción.');
    await refrescarSocialYBusqueda();
}

// ============================================================================
// BLOQUEAR Y DENUNCIAR
// ============================================================================

// Bloquea a un usuario y quita de la pantalla todo lo que dependía de esa relación.
async function bloquearUsuario(userId, nombre) {
    if (!confirm(`¿Bloquear a ${nombre}? Dejarán de ser amigos, y no podrán escribirse, llamarse ni ver sus publicaciones. Podés deshacerlo en Configuración → Privacidad.`)) return false;
    let res;
    try {
        res = await window.pywebview.api.bloquear_usuario(userId);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!res || !res.exito) {
        alert((res && res.error) || 'No se pudo bloquear al usuario.');
        return false;
    }
    if (chatAmigo && chatAmigo.user_id === userId) {
        chatAmigo = null;
        document.getElementById('chat-activo').style.display = 'none';
        document.getElementById('chat-vacio').style.display = '';
    }
    if (perfilAjenoId === userId) cerrarPerfilAjeno();
    avisoPost(`Bloqueaste a ${nombre}.`);
    if (socialSeccion === 'chat') cargarConversaciones();
    else if (socialSeccion === 'publicaciones') cargarPublicaciones(true);
    else await refrescarSocialYBusqueda();
    return true;
}

let denunciaActual = null;   // { userId, nombre }

// Abre el formulario de denuncia, siempre vacío.
// Con "publicacion", la denuncia lleva adjunta esa publicación o guía (texto y copia de sus imágenes).
function abrirDenuncia(userId, nombre, publicacion = null) {
    denunciaActual = { userId, nombre, publicacion };
    document.getElementById('denuncia-titulo').textContent = publicacion
        ? `Denunciar ${publicacion.tipo === 'guia' ? 'la guía' : 'la publicación'} de ${nombre}` : `Denunciar a ${nombre}`;
    document.getElementById('denuncia-motivo').value = '';
    document.getElementById('denuncia-detalle').value = '';
    document.getElementById('denuncia-bloquear').checked = false;
    document.getElementById('denuncia-msg').textContent = '';
    document.getElementById('denuncia-enviar').disabled = false;
    document.getElementById('denuncia-modal').style.display = 'flex';
    document.getElementById('denuncia-motivo').focus();
    if (publicacion) {   // no hace falta elegir mensajes: va la publicación
        const seccion = document.getElementById('denuncia-adjuntos');
        seccion.style.display = 'none';
        document.getElementById('denuncia-mensajes').replaceChildren();
        document.getElementById('denuncia-motivo').value = 'contenido';
    } else {
        cargarMensajesDenuncia(userId);
    }
}

// Lista los mensajes que se pueden adjuntar. Si no hay, la sección no aparece.
async function cargarMensajesDenuncia(userId) {
    const seccion = document.getElementById('denuncia-adjuntos');
    const lista = document.getElementById('denuncia-mensajes');
    seccion.style.display = 'none';
    lista.replaceChildren();
    let res = null;
    try {
        res = await window.pywebview.api.mensajes_para_denunciar(userId);
    } catch (e) { /* se puede denunciar sin adjuntar */ }
    if (!denunciaActual || denunciaActual.userId !== userId || !res || !res.exito || !res.mensajes.length) return;
    lista.replaceChildren(...res.mensajes.map(m => {
        const fila = document.createElement('label');
        fila.className = 'denuncia-mensaje';
        const marca = document.createElement('input');
        marca.type = 'checkbox';
        marca.value = m.id;
        const texto = document.createElement('span');
        texto.textContent = `${m.mio ? 'Vos' : denunciaActual.nombre}: ${m.texto}`;
        if (m.ruta) {
            const img = document.createElement('img');
            img.className = 'denuncia-miniatura';
            img.alt = '';
            cargarImagenEn(img, m.ruta);
            texto.appendChild(img);
        }
        fila.append(marca, texto);
        return fila;
    }));
    seccion.style.display = 'block';
}

// Cierra el formulario sin enviar.
function cerrarDenuncia() {
    denunciaActual = null;
    document.getElementById('denuncia-modal').style.display = 'none';
}

// Envía la denuncia y, si se pidió, bloquea también a esa persona.
async function confirmarDenuncia() {
    if (!denunciaActual) return;
    const { userId, nombre } = denunciaActual;
    const msg = document.getElementById('denuncia-msg');
    const motivo = document.getElementById('denuncia-motivo').value;
    if (!motivo) { msg.textContent = 'Elegí un motivo.'; return; }
    const btn = document.getElementById('denuncia-enviar');
    btn.disabled = true;
    msg.textContent = 'Enviando…';
    let res;
    try {
        const ids = [...document.querySelectorAll('#denuncia-mensajes input:checked')].map(m => Number(m.value));
        res = await window.pywebview.api.denunciar_usuario(userId, motivo, document.getElementById('denuncia-detalle').value, ids,
            denunciaActual.publicacion ? denunciaActual.publicacion.id : null);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    btn.disabled = false;
    if (!res || !res.exito) {
        msg.textContent = (res && res.error) || 'No se pudo enviar la denuncia.';
        return;
    }
    const tambienBloquear = document.getElementById('denuncia-bloquear').checked;
    cerrarDenuncia();
    avisoPost(res.ya_existia ? 'Ya tenías una denuncia pendiente contra este usuario.' : 'Denuncia enviada. Gracias por avisar.');
    if (tambienBloquear) bloquearUsuario(userId, nombre);
}

// Lista de usuarios bloqueados en Configuración → Privacidad.
async function cargarBloqueados() {
    const cont = document.getElementById('bloqueados-lista');
    let res;
    try {
        res = await window.pywebview.api.obtener_bloqueados();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    cont.innerHTML = '';
    if (!res || !res.exito) {
        cont.appendChild(mensajeVacio((res && res.error) || 'No se pudo cargar la lista.'));
        return;
    }
    if (res.bloqueados.length === 0) {
        cont.appendChild(mensajeVacio('No bloqueaste a nadie.'));
        return;
    }
    res.bloqueados.forEach(u => {
        // Sin user_id: la fila no abre el perfil, porque un usuario bloqueado no se puede ver
        cont.appendChild(filaUsuario({ username: u.username, avatar_url: u.avatar_url }, '', false, [
            boton('Desbloquear', 'btn-secondary-sm', () => desbloquearUsuario(u.user_id)),
        ]));
    });
}

// Quita un bloqueo y actualiza la lista.
async function desbloquearUsuario(userId) {
    const res = await window.pywebview.api.desbloquear_usuario(userId);
    if (!res || !res.exito) alert((res && res.error) || 'No se pudo desbloquear.');
    await cargarBloqueados();
}

// ============================================================================
// PRIVACIDAD
// ============================================================================

// Sección Privacidad: marca las casillas guardadas.
async function cargarPrivacidad() {
    try {
        const p = await window.pywebview.api.obtener_privacidad();
        document.getElementById('privacy-share').checked = !!p.actividad;
        document.getElementById('privacy-history').checked = !!p.historial;
        document.getElementById('privacy-deseados').checked = !!p.deseados;
        cargarBloqueados();
    } catch (e) {
        console.error(e);
    }
}

// Guarda el ajuste de actividad.
async function guardarCompartirActividad() {
    const activo = document.getElementById('privacy-share').checked;
    await window.pywebview.api.guardar_compartir_actividad(activo);
}

// ============================================================================
// PERFIL DE OTRO USUARIO
// ============================================================================

let perfilAjenoId = null;

// Muestra el perfil de otro usuario, limpiando el anterior.
async function abrirPerfilAjeno(userId) {
    perfilAjenoId = userId;
    document.getElementById('social-amigos').style.display = 'none';
    document.getElementById('social-perfil').style.display = 'block';
    document.getElementById('pa-nombre').textContent = 'Cargando…';
    document.getElementById('pa-estado').textContent = '';
    document.getElementById('pa-estado').className = 'pa-estado';
    document.getElementById('pa-bio').textContent = '';
    document.getElementById('pa-acciones').innerHTML = '';
    document.getElementById('pa-juegos').innerHTML = '';
    document.getElementById('pa-comun').innerHTML = '';
    document.getElementById('pa-deseados').innerHTML = '';
    document.getElementById('pa-vitrina').innerHTML = '';
    document.getElementById('pa-nivel').innerHTML = '';
    document.getElementById('pa-estadisticas').innerHTML = '';
    pestanaPerfil(document.querySelector('#social-perfil .perfil-pestana'));
    pintarBanner(document.getElementById('pa-fondo'), null);
    document.getElementById('pa-avatar').removeAttribute('src');
    await cargarPerfilAjeno();
}

// Vuelve a la lista de amigos.
function cerrarPerfilAjeno() {
    perfilAjenoId = null;
    document.getElementById('social-perfil').style.display = 'none';
    document.getElementById('social-amigos').style.display = 'block';
    cargarSocial();
}

// Pinta el perfil; ignora la respuesta si mientras tanto se cerró.
async function cargarPerfilAjeno() {
    const id = perfilAjenoId;
    let res;
    try {
        res = await window.pywebview.api.obtener_perfil_social(id);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (perfilAjenoId !== id) return;   // ya se cerró o se abrió otro perfil

    const acciones = document.getElementById('pa-acciones');
    acciones.innerHTML = '';

    if (!res || !res.exito) {
        document.getElementById('pa-nombre').textContent = 'No se pudo cargar el perfil';
        document.getElementById('pa-estado').textContent = (res && res.error) || '';
        return;
    }

    const p = res.perfil;
    const avatar = document.getElementById('pa-avatar');
    avatar.onerror = () => {
        avatar.onerror = null;
        avatar.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(p.username || '?')}&background=45A29E&color=fff`;
    };
    avatar.src = avatarDe(p);
    pintarBanner(document.getElementById('pa-fondo'), p.banner);
    document.getElementById('pa-nombre').textContent = p.username || 'Usuario';

    const estado = document.getElementById('pa-estado');
    estado.textContent = res.relacion === 'amigos' ? textoActividad(res.en_llamada, res.jugando, res.estado) : '';
    estado.className = 'pa-estado' + (res.jugando || res.en_llamada ? ' playing' : '');
    if (res.relacion === 'amigos' && !res.jugando && !res.en_llamada) estado.prepend(puntoEstado(res.estado || 'desconectado'), ' ');

    const bio = document.getElementById('pa-bio');
    if (p.bio && p.bio.trim() !== '') {
        bio.textContent = p.bio;
        bio.className = 'pa-bio';
    } else {
        bio.textContent = 'Este usuario todavía no escribió una biografía.';
        bio.className = 'empty-state';
    }

    pintarJuegosPerfil(res);

    if (res.relacion === 'ninguna') {
        acciones.appendChild(boton('Agregar a amigos', 'btn-primary-sm', () => agregarAmigo(p.user_id)));
    } else if (res.relacion === 'enviada') {
        acciones.appendChild(boton('Cancelar solicitud', 'btn-secondary-sm', () => quitarAmistad(res.friendship_id, null)));
    } else if (res.relacion === 'recibida') {
        acciones.append(
            boton('Aceptar solicitud', 'btn-primary-sm', () => responderSolicitud(res.friendship_id, true)),
            boton('Rechazar', 'btn-secondary-sm', () => responderSolicitud(res.friendship_id, false))
        );
    } else if (res.relacion === 'amigos') {
        acciones.appendChild(boton([icono('message-circle'), ' Enviar mensaje'], 'btn-primary-sm', () => irAlChat(p.user_id)));
    }
    if (res.relacion !== 'yo') {
        // Quitar, bloquear y denunciar van en el mismo menú ▾ que la lista de Amigos
        acciones.appendChild(menuAmigo({ user_id: p.user_id, username: p.username,
            friendship_id: res.relacion === 'amigos' ? res.friendship_id : null }));
    }
}

// ============================================================================
// LLAVES DEL CIFRADO: la frase de recuperación (la lógica está en nucleo/cifrado.py)
// ============================================================================

// Muestra un solo paso de la ventana: 'frase', 'confirmar', 'contrasena' o 'recuperar'.
function llavesPaso(paso) {
    ['frase', 'confirmar', 'contrasena', 'recuperar'].forEach(p => {
        document.getElementById(`llaves-paso-${p}`).style.display = p === paso ? 'block' : 'none';
        const msg = document.getElementById(`llaves-${p}-msg`);
        if (msg) msg.textContent = '';
    });
    document.getElementById('llaves-confirmar-texto').value = '';
    document.getElementById('llaves-modal').style.display = 'flex';
    if (paso !== 'frase') document.getElementById(`llaves-${paso}-texto`).focus();
}

// Cierra la ventana y borra de la pantalla las palabras y lo escrito.
function llavesCerrar() {
    document.getElementById('llaves-modal').style.display = 'none';
    document.getElementById('llaves-palabras').replaceChildren();
    document.getElementById('llaves-confirmar-texto').value = '';
    document.getElementById('llaves-recuperar-texto').value = '';
    document.getElementById('llaves-contrasena-texto').value = '';
    window.pywebview.api.llaves_cerrar().catch(() => {});
}

let llavesAccion = 'ver';   // qué hace la contraseña pedida: 'ver' o 'cambiar' la frase

// Pide la contraseña antes de ver o cambiar la frase.
function llavesPedirContrasena(accion) {
    if (accion === 'cambiar' && !confirm('¿Cambiar tu frase? Los mensajes que recibiste y enviaste hasta ahora y tus stickers guardados dejarán de poder abrirse en tus equipos, y los demás equipos te pedirán la frase nueva. Se te avisará por correo.')) return;
    cerrarConfiguracion();   // está encima de la ventana de la frase y la taparía
    llavesAccion = accion;
    document.getElementById('llaves-contrasena-titulo').textContent = accion === 'ver' ? 'Ver mi frase' : 'Cambiar mi frase';
    document.getElementById('llaves-contrasena-ayuda').textContent = accion === 'ver'
        ? 'Quien tenga tu frase puede leer tus chats. Escribí tu contraseña para verla.'
        : 'Escribí tu contraseña para crear una frase nueva. Nada cambia hasta que la confirmes.';
    llavesPaso('contrasena');
}

// Comprueba la contraseña. Al ver la frase no hay nada que confirmar; al cambiarla, sí.
async function llavesContinuar() {
    const msg = document.getElementById('llaves-contrasena-msg');
    const ver = llavesAccion === 'ver';
    const clave = document.getElementById('llaves-contrasena-texto').value;
    msg.textContent = 'Comprobando…';
    const res = ver ? await window.pywebview.api.llaves_ver_frase(clave)
                    : await window.pywebview.api.llaves_cambiar_frase(clave);
    if (!res || !res.exito) {
        msg.textContent = (res && res.error) || 'No se pudo comprobar la contraseña.';
        return;
    }
    document.getElementById('llaves-contrasena-texto').value = '';
    llavesPintarFrase(res.palabras, ver);
}

// Guarda la frase en pantalla en el archivo que se elija.
async function llavesGuardarArchivo() {
    const msg = document.getElementById('llaves-frase-msg');
    const res = await window.pywebview.api.llaves_guardar_archivo();
    if (res && res.exito) {
        msg.textContent = 'Archivo guardado. Guardalo en un lugar seguro: quien lo tenga puede leer tus chats.';
    } else if (!res || res.error !== 'cancelado') {
        msg.textContent = (res && res.error) || 'No se pudo guardar el archivo.';
    }
}

// Pinta las palabras; 'yaActiva' es para "Ver mi frase", donde no hay nada que confirmar.
function llavesPintarFrase(palabras, yaActiva) {
    document.getElementById('llaves-palabras').replaceChildren(...palabras.map(palabra => {
        const li = document.createElement('li');
        li.textContent = palabra;
        return li;
    }));
    document.getElementById('llaves-anote').style.display = yaActiva ? 'none' : '';
    document.getElementById('llaves-frase-cerrar').textContent = yaActiva ? 'Cerrar' : 'Ahora no';
    llavesPaso('frase');
}

// Al entrar, abre la ventana si falta algo. Si el servidor no responde no se muestra nada.
async function llavesIniciar() {
    let res;
    try {
        res = await window.pywebview.api.llaves_estado();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!res || !res.exito) {
        console.warn('Llaves:', res && res.error);
    } else if (res.estado === 'crear') {
        await llavesMostrarFrase(false);
    } else if (res.estado === 'recuperar') {
        document.getElementById('llaves-recuperar-ayuda').textContent = res.cambio
            ? 'Tu frase se cambió desde otro equipo. Escribí la frase nueva para seguir leyendo tus chats aquí.'
            : 'Esta cuenta ya tiene una frase de recuperación. Escribí las 12 palabras para usar tus chats en este equipo.';
        llavesPaso('recuperar');
    }
}

// Pide una frase nueva y la muestra.
async function llavesMostrarFrase(reemplazar) {
    const res = await window.pywebview.api.llaves_generar(reemplazar);
    if (!res || !res.exito) {
        console.warn('Llaves:', res && res.error);
        return false;
    }
    llavesPintarFrase(res.palabras, false);
    return true;
}

// Comprueba que la frase quedó anotada y la activa.
async function llavesConfirmar() {
    const msg = document.getElementById('llaves-confirmar-msg');
    msg.textContent = 'Guardando…';
    const res = await window.pywebview.api.llaves_confirmar(document.getElementById('llaves-confirmar-texto').value);
    if (res && res.exito) {
        llavesCerrar();
        avisoPost('Tu frase de recuperación quedó activada.');
    } else {
        msg.textContent = (res && res.error) || 'No se pudo activar la frase.';
    }
}

// Trae las llaves a este equipo con una frase existente.
async function llavesRecuperar() {
    const msg = document.getElementById('llaves-recuperar-msg');
    msg.textContent = 'Comprobando…';
    const res = await window.pywebview.api.llaves_recuperar(document.getElementById('llaves-recuperar-texto').value);
    if (res && res.exito) {
        llavesCerrar();
        avisoPost('Tus chats ya se pueden usar en este equipo.');
    } else {
        msg.textContent = (res && res.error) || 'No se pudo comprobar la frase.';
    }
}

// Sin la frase vieja solo queda crear otra, y los mensajes cifrados anteriores se pierden.
async function llavesPerdi() {
    if (!confirm('¿Crear una frase nueva? Los mensajes cifrados anteriores quedarán ilegibles para siempre, en todos tus equipos. Hacelo solo si perdiste tu frase.')) return;
    if (!await llavesMostrarFrase(true)) {
        document.getElementById('llaves-recuperar-msg').textContent = 'No se pudo crear la frase.';
    }
}

// ============================================================================
// INSIGNIAS (solicitudes de amistad pendientes)
// ============================================================================

let insigniaTimer = null;

const insignias = { solicitudes: 0, mensajes: 0 };

// Actualiza los contadores rojos de solicitudes y mensajes.
function pintarInsignias(solicitudes, mensajes) {
    if (solicitudes !== undefined) insignias.solicitudes = solicitudes;
    if (mensajes !== undefined) insignias.mensajes = mensajes;
    const total = insignias.solicitudes + insignias.mensajes;
    [['nav-social-badge', total], ['social-amigos-badge', insignias.solicitudes + insignias.mensajes],
     ['social-chat-badge', insignias.mensajes]].forEach(([id, n]) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = n;
        el.style.display = n > 0 ? '' : 'none';
    });
}

// Pide esos contadores al servidor. Si subieron, suena (salvo en "No molestar" o "Desconectado").
let insigniasPrimeraVez = true;
// Actualiza los números rojos de mensajes y solicitudes
async function actualizarInsignias() {
    try {
        const r = await window.pywebview.api.obtener_resumen_social();
        if (!r || !r.exito) return;
        const subio = r.solicitudes > insignias.solicitudes || r.mensajes > insignias.mensajes;
        const cambio = r.solicitudes !== insignias.solicitudes || r.mensajes !== insignias.mensajes;
        if (subio && !insigniasPrimeraVez) sonarNotificacion();   // al abrir la app no suena por lo que ya estaba
        // Si estás mirando la lista de amigos, se actualiza para mostrar de quién es el aviso
        if (cambio && !insigniasPrimeraVez && vistaActual === 'social' && socialSeccion === 'amigos' && !perfilAjenoId) cargarSocial();
        insigniasPrimeraVez = false;
        pintarInsignias(r.solicitudes, r.mensajes);
    } catch (e) { /* sin conexión: se deja como estaba */ }
}

// Consulta los contadores cada 20 s.
function iniciarInsignias() {
    detenerInsignias();
    insigniasPrimeraVez = true;
    actualizarInsignias();
    insigniaTimer = setInterval(actualizarInsignias, 20000);
}

// Detiene esa consulta y los pone en cero.
function detenerInsignias() {
    if (insigniaTimer) clearInterval(insigniaTimer);
    insigniaTimer = null;
    pintarInsignias(0, 0);
}

// ============================================================================
// CAMBIO DE CUENTA: estado limpio
// ============================================================================

// Deja la interfaz limpia: nada de una cuenta debe verse en la siguiente.
function reiniciarEstadoUI() {
    // Estado en memoria
    perfilActual = null;
    consolaSeleccionada = 'todas';
    juegoDetalleActual = null;
    opinionPuntuacion = 0;
    scrollBiblioteca = 0;
    perfilAjenoId = null;
    socialSeccion = 'amigos';
    clearTimeout(busquedaTimer);
    pintarInsignias(0, 0);

    // Campos de texto
    ['login-email', 'login-pass', 'reg-username', 'reg-email', 'reg-pass', 'search-input', 'friend-search',
     'opinion-text', 'profile-bio', 'ra-user', 'ra-key', 'code-input', 'wish-titulo', 'wish-consola', 'chat-texto'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    ['login-remember', 'privacy-share', 'privacy-history', 'privacy-deseados'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.checked = false;
    });

    // Textos y listas que dependen de la cuenta
    ['friend-search-results', 'friend-lists', 'game-grid', 'friends-played', 'friends-wishlist',
     'achievements-content', 'paths-content', 'pa-acciones', 'pa-juegos', 'pa-comun', 'pa-deseados',
     'wish-list', 'wish-sugerencias', 'friends-opiniones', 'mi-recientes', 'mi-deseados', 'bloqueados-lista', 'noticias-lista', 'biblio-recientes-fila', 'comunidad-posts', 'comunidad-guias-lista', 'catalogo-inicio', 'catalogo-grilla', 'catalogo-ficha', 'catalogo-consola'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = '';
    });
    ['header-username', 'profile-username', 'opinion-msg', 'ra-status', 'pa-nombre', 'pa-estado', 'pa-bio',
     'code-msg', 'scan-status', 'scan-status-config', 'auth-error', 'detail-title', 'detail-console', 'wish-msg'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '';
    });
    ['header-avatar', 'profile-avatar', 'pa-avatar'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.removeAttribute('src');
    });
    document.getElementById('console-list').innerHTML =
        '<li class="active" onclick="seleccionarConsola(\'todas\', this)">Todas</li>';

    // Pantallas y ventanas
    cerrarConfiguracion();
    cerrarPerfil();
    document.getElementById('code-modal').style.display = 'none';
    cerrarDenuncia();
    cerrarCrearGrupo();
    cerrarMiembrosGrupo();
    catalogoListo = false;
    document.getElementById('game-detail').style.display = 'none';
    document.querySelector('.game-grid-container').style.display = '';
    document.getElementById('social-perfil').style.display = 'none';
    document.getElementById('social-deseados').style.display = 'none';
    document.getElementById('social-amigos').style.display = 'block';
    document.querySelectorAll('.social-nav li').forEach(li => li.classList.toggle('active', li.dataset.social === 'amigos'));
    document.querySelectorAll('.settings-section').forEach(s => s.style.display = (s.id === 'settings-paths') ? 'block' : 'none');
    document.querySelectorAll('.settings-nav li').forEach(li => li.classList.toggle('active', li.dataset.section === 'paths'));
    document.getElementById('social-chat').style.display = 'none';
    reiniciarChat();
    reiniciarPublicaciones();
    mostrarVista('biblioteca', false);
}

// ============================================================================
// HISTORIAL DE JUEGOS
// ============================================================================

// Fecha relativa: hoy, ayer, hace N días.
function formatearFecha(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const dias = Math.floor((Date.now() - d.getTime()) / 86400000);
    if (dias <= 0) return 'hoy';
    if (dias === 1) return 'ayer';
    if (dias < 30) return `hace ${dias} días`;
    return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Tarjeta de un juego en el perfil (cuadrícula, como los perfiles nuevos de Discord): carátula, nombre y un dato.
function tarjetaJuegoPerfil(titulo, subtitulo, identificativo) {
    const tarjeta = nodo('div', 'perfil-juego');
    tarjeta.title = titulo;
    tarjeta.append(crearMiniPortada(identificativo, titulo), nodo('strong', '', titulo), nodo('small', '', subtitulo || ''));
    return tarjeta;
}

// Vitrina del perfil, como la de Steam: nivel, números, insignias y juegos más jugados.
// izq: nivel e insignias. est: estadísticas (arriba del tablero). cont: juegos más jugados (abajo del tablero).
function pintarVitrina(cont, r, izq, est) {
    cont.innerHTML = '';
    izq.innerHTML = '';
    est.innerHTML = '';
    if (!r) return;
    // Columna izquierda: nivel e insignias, como las insignias junto al nombre en Discord
    const nivel = nodo('div', 'vitrina-nivel');
    const circulo = nodo('span', 'nivel-circulo', String(r.nivel));
    circulo.setAttribute('aria-hidden', 'true');
    const datos = nodo('div', 'nivel-datos');
    const progreso = (r.xp - r.xp_nivel) * 100 / Math.max(1, r.xp_siguiente - r.xp_nivel);
    const barra = nodo('div', 'ach-bar');
    const relleno = nodo('div', 'ach-bar-fill');
    relleno.style.width = progreso + '%';
    barra.appendChild(relleno);
    datos.append(nodo('strong', '', `Nivel ${r.nivel}`), nodo('small', '', `${r.xp} XP · faltan ${r.xp_siguiente - r.xp} para el nivel ${r.nivel + 1}`), barra);
    nivel.append(circulo, datos);
    izq.appendChild(nivel);
    if (r.insignias.length) {
        const lista = nodo('div', 'vitrina-insignias');
        r.insignias.forEach(i => {
            const b = nodo('div', `insignia insignia-${i.grado}`);
            b.title = `${i.nombre}, grado ${i.grado}: ${i.detalle}`;
            b.append(nodo('span', 'insignia-icono', [icono(i.icono)]), nodo('small', '', i.nombre));
            lista.appendChild(b);
        });
        izq.append(nodo('h4', 'vitrina-titulo', 'Insignias'), lista);
    }
    // Tablero: los más jugados como tarjetas grandes con etiquetas, y los números
    const mas = nodo('div', 'perfil-tarjeta');
    mas.appendChild(nodo('h4', 'vitrina-titulo', 'Juegos más jugados'));
    if (!r.mas_jugados.length) mas.appendChild(mensajeVacio('Todavía no hay juegos jugados desde el launcher.'));
    r.mas_jugados.forEach(g => mas.appendChild(tarjetaJuegoDestacado(g)));
    const numeros = nodo('div', 'vitrina-stats');
    [['Juegos', r.juegos], ['Horas', r.horas], ['Sesiones', r.sesiones], ['Opiniones', r.opiniones], ['Pts. logros', r.puntos_ra]].forEach(([e, v]) => {
        const s = nodo('div', 'vitrina-stat');
        s.append(nodo('strong', '', String(v)), nodo('span', '', e));
        numeros.appendChild(s);
    });
    const estadisticas = nodo('div', 'perfil-tarjeta');
    estadisticas.append(nodo('h4', 'vitrina-titulo', 'Estadísticas'), numeros);
    est.appendChild(estadisticas);
    cont.appendChild(mas);
}

// Juego destacado del tablero: carátula grande a la izquierda y etiquetas, como los juegos favoritos de Discord.
function tarjetaJuegoDestacado(g) {
    const fila = nodo('div', 'juego-destacado');
    const etiquetas = nodo('div', 'juego-etiquetas');
    [[icono('timer'), ' ' + (formatearTiempo(g.segundos) || 'Sin horas')], [icono('repeat'), ` ${g.veces} ${g.veces === 1 ? 'sesión' : 'sesiones'}`],
     g.consola ? [icono('gamepad-2'), ' ' + g.consola] : null].filter(Boolean)
        .forEach(partes => etiquetas.appendChild(nodo('span', 'juego-etiqueta', partes)));
    const info = nodo('div', 'juego-destacado-info');
    info.append(nodo('strong', '', g.titulo), etiquetas);
    fila.append(crearMiniPortada(g.identificativo, g.titulo), info);
    return fila;
}

// Pestañas del perfil (Tablero, Actividad, Deseados...): sirven igual en el tuyo y en el de un amigo.
function pestanaPerfil(boton) {
    const columna = boton.closest('.perfil-der');
    columna.querySelectorAll('.perfil-pestana').forEach(b => b.classList.toggle('activa', b === boton));
    columna.querySelectorAll('.perfil-panel').forEach(p => { p.style.display = p.dataset.panel === boton.dataset.tab ? '' : 'none'; });
}

// Juegos recientes, en común y deseados de un amigo.
function pintarJuegosPerfil(res) {
    const jugados = document.getElementById('pa-juegos');
    const comun = document.getElementById('pa-comun');
    const deseados = document.getElementById('pa-deseados');
    jugados.innerHTML = '';
    comun.innerHTML = '';
    deseados.innerHTML = '';

    const vitrina = document.getElementById('pa-vitrina');
    pintarVitrina(vitrina, res.relacion === 'amigos' ? res.resumen : null, document.getElementById('pa-nivel'), document.getElementById('pa-estadisticas'));
    if (res.relacion !== 'amigos') {
        vitrina.appendChild(mensajeVacio('Solo los amigos pueden ver su nivel y sus juegos más jugados.'));
        jugados.appendChild(mensajeVacio('Solo los amigos pueden ver los juegos que jugó.'));
        comun.appendChild(mensajeVacio('Agregalo a tus amigos para ver qué juegos tienen en común.'));
        deseados.appendChild(mensajeVacio('Solo los amigos pueden ver su lista de deseados.'));
        return;
    }

    const recientes = res.recientes || [];
    if (recientes.length === 0) {
        jugados.appendChild(mensajeVacio('Todavía no hay juegos registrados (o no comparte su historial).'));
    }
    recientes.forEach(j => {
        const veces = `${j.veces} ${j.veces === 1 ? 'vez' : 'veces'}`;
        jugados.appendChild(tarjetaJuegoPerfil(j.titulo, [formatearTiempo(j.segundos) || veces, formatearFecha(j.ultima_vez)].filter(Boolean).join(' · '), j.identificativo));
    });

    const enComun = res.en_comun || [];
    if (enComun.length === 0) {
        comun.appendChild(mensajeVacio('Todavía no tienen juegos en común.'));
    } else {
        const resumen = document.createElement('p');
        resumen.className = 'settings-help';
        resumen.textContent = `${enComun.length} ${enComun.length === 1 ? 'juego' : 'juegos'} en común`;
        comun.appendChild(resumen);
        enComun.forEach(j => comun.appendChild(tarjetaJuegoPerfil(j.titulo, j.consola, j.identificativo)));
    }

    const lista = res.deseados || [];
    if (lista.length === 0) {
        deseados.appendChild(mensajeVacio('No tiene juegos en su lista de deseados (o no la comparte).'));
    }
    lista.forEach(d => deseados.appendChild(tarjetaJuegoPerfil(d.titulo, d.consola, d.identificativo)));
}

// Va a Social y abre el perfil de un amigo.
function irAPerfilAmigo(userId) {
    mostrarVista('social');
    seleccionarSeccionSocial('amigos');
    abrirPerfilAjeno(userId);
}

// Avisa antes de borrar el historial publicado.
async function guardarCompartirHistorial() {
    const casilla = document.getElementById('privacy-history');
    if (!casilla.checked && !confirm('Se borrará de la nube el historial de juegos que ya publicaste. ¿Continuar?')) {
        casilla.checked = true;
        return;
    }
    await window.pywebview.api.guardar_compartir_historial(casilla.checked);
}

// ============================================================================
// LISTA DE DESEADOS (Social → Deseados)
// ============================================================================

let consolasDeseadosCargadas = false;
let sugerenciasTimer = null;

// Entra a la sección Deseados.
async function abrirDeseados() {
    await prepararConsolasDeseados();
    await cargarDeseados();
}

// Llena el selector de consolas, una sola vez.
async function prepararConsolasDeseados() {
    if (consolasDeseadosCargadas) return;
    const sel = document.getElementById('wish-consola');
    let consolas = [];
    try {
        consolas = await window.pywebview.api.obtener_consolas_catalogo();
    } catch (e) { /* queda solo el texto de ayuda */ }

    sel.innerHTML = '';
    const vacio = document.createElement('option');
    vacio.value = '';
    vacio.textContent = '— Elegí la consola —';
    sel.appendChild(vacio);
    (consolas || []).forEach(c => {
        const op = document.createElement('option');
        op.value = c.identificativo;
        op.textContent = c.nombre;
        sel.appendChild(op);
    });
    consolasDeseadosCargadas = true;
}

// Mensaje de éxito o error en Deseados.
function mensajeDeseados(texto, esError) {
    const msg = document.getElementById('wish-msg');
    msg.textContent = texto;
    msg.style.color = esError ? '#ff4d4d' : '#66FCF1';
}

// Espera a que dejes de escribir antes de sugerir.
function buscarTitulosConRetraso() {
    clearTimeout(sugerenciasTimer);
    sugerenciasTimer = setTimeout(buscarTitulos, 300);
}

// Sugiere títulos; ignora la respuesta si lo escrito ya cambió.
async function buscarTitulos() {
    const ident = document.getElementById('wish-consola').value;
    const texto = document.getElementById('wish-titulo').value.trim();
    const cont = document.getElementById('wish-sugerencias');
    cont.innerHTML = '';
    if (!ident || texto.length < 2) return;

    cont.appendChild(mensajeVacio('Buscando…'));
    let lista = [];
    try {
        lista = await window.pywebview.api.buscar_titulos(ident, texto);
    } catch (e) { /* sin sugerencias */ }

    // Si mientras tanto cambió lo escrito, esta respuesta ya no sirve
    if (document.getElementById('wish-titulo').value.trim() !== texto ||
        document.getElementById('wish-consola').value !== ident) return;

    cont.innerHTML = '';
    if (!lista || lista.length === 0) {
        cont.appendChild(mensajeVacio('Sin sugerencias. Podés agregarlo igual con el botón.'));
        return;
    }
    lista.forEach(t => {
        const item = document.createElement('div');
        item.className = 'wish-sug';
        const nombre = document.createElement('span');
        nombre.textContent = t;
        item.append(crearMiniPortada(ident, t, true), nombre);
        item.onclick = () => agregarDeseado(t);
        cont.appendChild(item);
    });
}

// Agrega lo que está escrito en el campo.
function agregarDeseadoEscrito() {
    agregarDeseado(document.getElementById('wish-titulo').value);
}

// Agrega un juego a la lista; Python comprueba que exista.
async function agregarDeseado(titulo) {
    const ident = document.getElementById('wish-consola').value;
    titulo = (titulo || '').trim();
    if (!ident) { mensajeDeseados('Elegí primero la consola.', true); return; }
    if (!titulo) { mensajeDeseados('Escribí el nombre del juego.', true); return; }

    let res;
    try {
        res = await window.pywebview.api.agregar_deseado(ident, titulo);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (res && res.exito) {
        document.getElementById('wish-titulo').value = '';
        document.getElementById('wish-sugerencias').innerHTML = '';
        mensajeDeseados(`"${titulo}" agregado a tu lista.`, false);
        await cargarDeseados();
    } else {
        mensajeDeseados((res && res.error) || 'No se pudo agregar.', true);
    }
}

// Quita un juego de la lista.
async function quitarDeseado(clave) {
    const res = await window.pywebview.api.quitar_deseado(clave);
    if (!res || !res.exito) mensajeDeseados((res && res.error) || 'No se pudo quitar.', true);
    await cargarDeseados();
}

// Dibuja tu lista de deseados.
async function cargarDeseados() {
    const cont = document.getElementById('wish-list');
    if (!cont.children.length) cont.appendChild(mensajeCargando());

    let res;
    try {
        res = await window.pywebview.api.obtener_mis_deseados();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    cont.innerHTML = '';
    if (!res || !res.exito) {
        const err = document.createElement('p');
        err.className = 'error-msg';
        err.textContent = (res && res.error) || 'No se pudo cargar tu lista.';
        cont.appendChild(err);
        return;
    }

    cont.appendChild(tituloBloque('Tu lista', res.deseados.length));
    if (res.deseados.length === 0) {
        cont.appendChild(mensajeVacio('Todavía no agregaste ningún juego. Elegí una consola y buscá un título arriba.'));
        return;
    }
    res.deseados.forEach(d => {
        const fila = document.createElement('div');
        fila.className = 'wish-row';
        const info = document.createElement('div');
        info.className = 'wish-row-info';
        const t = document.createElement('strong');
        t.textContent = d.titulo;
        const s = document.createElement('small');
        s.textContent = [d.consola, 'agregado ' + formatearFecha(d.agregado_en)].filter(Boolean).join(' · ');
        info.append(t, s);
        fila.append(crearMiniPortada(d.identificativo, d.titulo), info, boton('Quitar', 'btn-secondary-sm', () => quitarDeseado(d.clave)));
        cont.appendChild(fila);
    });
}

// Si no se puede guardar, devuelve la casilla a su estado anterior.
async function guardarCompartirDeseados() {
    const casilla = document.getElementById('privacy-deseados');
    const res = await window.pywebview.api.guardar_compartir_deseados(casilla.checked);
    if (!res || !res.exito) {
        alert((res && res.error) || 'No se pudo actualizar la visibilidad de tu lista.');
        casilla.checked = !casilla.checked;   // vuelve a como estaba
    }
}

// ============================================================================
// OPINIONES (en el detalle de un juego y en el Catálogo)
// ============================================================================

// Opiniones de un juego: la tuya, las de tus amigos y las de todo el mundo.
function pintarOpiniones(el, opiniones, titulo) {
    el.innerHTML = '';
    if (!opiniones || opiniones.length === 0) {
        el.appendChild(mensajeVacio('Todavía no hay opiniones de este juego.'));
        return;
    }
    el.appendChild(nodo('p', 'opiniones-resumen', resumenOpiniones(opiniones)));
    opiniones.forEach(o => {
        const item = document.createElement('div');
        item.className = 'opinion-item';

        const cab = document.createElement('div');
        cab.className = 'opinion-head';
        const img = document.createElement('img');
        img.src = avatarDe(o);
        img.alt = '';
        img.onerror = () => { img.style.visibility = 'hidden'; };
        const nombre = document.createElement('strong');
        nombre.textContent = o.username || 'Usuario';
        if (!o.mia) {
            nombre.className = 'clickable';
            nombre.onclick = () => irAPerfilAmigo(o.user_id);
        }
        const estrellas = document.createElement('span');
        estrellas.className = 'opinion-stars-static';
        estrellas.textContent = o.puntuacion > 0 ? '★'.repeat(o.puntuacion) + '☆'.repeat(5 - o.puntuacion) : '';
        const fecha = document.createElement('small');
        fecha.textContent = formatearFecha(o.actualizado_en);
        cab.append(img, nombre);
        if (o.mia || o.amigo) cab.appendChild(nodo('span', 'opinion-marca', o.mia ? 'Vos' : 'Amigo'));
        cab.append(estrellas, fecha);
        item.appendChild(cab);

        if (o.texto && o.texto.trim() !== '') {
            const t = document.createElement('p');
            t.className = 'opinion-text';
            t.textContent = o.texto;
            item.appendChild(t);
        }
        if (!o.mia) {
            const denunciar = nodo('button', 'opinion-denunciar', 'Denunciar');
            denunciar.onclick = () => {
                abrirDenuncia(o.user_id, o.username || 'Usuario');
                document.getElementById('denuncia-detalle').value = `Opinión sobre "${titulo}"`.slice(0, 500);
            };
            item.appendChild(denunciar);
        }
        el.appendChild(item);
    });
}

// ============================================================================
// CARÁTULAS PEQUEÑAS (juegos que no están en tu biblioteca)
// ============================================================================

const cachePortadas = new Map();   // "psx|Silent Hill" -> promesa con {url, path} o null
const colaPortadas = [];
let portadasActivas = 0;

// Pide carátulas de a 3 como máximo para no saturar la conexión.
function procesarColaPortadas() {
    while (portadasActivas < 3 && colaPortadas.length > 0) {
        const tarea = colaPortadas.shift();
        portadasActivas++;
        window.pywebview.api.obtener_portada_juego(tarea.ident, tarea.titulo)
            .then(r => tarea.resolver(r && r.url ? r : null))
            .catch(() => tarea.resolver(null))
            .finally(() => { portadasActivas--; procesarColaPortadas(); });
    }
}

// Pide una carátula una sola vez; si falla, reintenta pasado un minuto.
function solicitarPortada(ident, titulo) {
    const clave = ident + '|' + titulo;
    if (cachePortadas.has(clave)) return cachePortadas.get(clave);
    const promesa = new Promise(resolver => {
        colaPortadas.push({ ident, titulo, resolver });
        procesarColaPortadas();
    });
    cachePortadas.set(clave, promesa);
    // Si no hubo carátula (por ejemplo sin conexión) se vuelve a intentar más tarde
    promesa.then(r => { if (!r) setTimeout(() => cachePortadas.delete(clave), 60000); });
    return promesa;
}

// Carátula pequeña: muestra un emoji hasta que llega la imagen.
function crearMiniPortada(identificativo, titulo, chica) {
    const caja = document.createElement('div');
    caja.className = 'mini-cover' + (chica ? ' mini-cover-sm' : '');
    caja.replaceChildren(icono('gamepad-2'));
    if (!identificativo) return caja;

    solicitarPortada(identificativo, titulo).then(info => {
        if (!info) return;
        const img = document.createElement('img');
        img.alt = '';
        img.onerror = () => {
            img.remove();
            caja.replaceChildren(icono('gamepad-2'));
        };
        img.src = info.url;
        caja.textContent = '';
        caja.appendChild(img);
    });
    return caja;
}

// ============================================================================
// MI PERFIL: juegos jugados y deseados
// ============================================================================

// Juegos recientes y deseados de tu perfil.
async function cargarMiActividad() {
    const recientes = document.getElementById('mi-recientes');
    const deseados = document.getElementById('mi-deseados');
    if (!recientes.children.length) recientes.appendChild(mensajeCargando());
    if (!deseados.children.length) deseados.appendChild(mensajeCargando());

    let res;
    try {
        res = await window.pywebview.api.obtener_mi_actividad();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    recientes.innerHTML = '';
    deseados.innerHTML = '';
    if (!res || !res.exito) {
        recientes.appendChild(mensajeVacio((res && res.error) || 'No se pudo cargar.'));
        return;
    }

    if (res.recientes.length === 0) {
        recientes.appendChild(mensajeVacio('Todavía no jugaste nada desde el launcher.'));
    }
    res.recientes.forEach(j => {
        const veces = `${j.veces} ${j.veces === 1 ? 'vez' : 'veces'}`;
        recientes.appendChild(tarjetaJuegoPerfil(j.titulo, [formatearTiempo(j.segundos) || veces, formatearFecha(j.ultima_vez)].filter(Boolean).join(' · '), j.identificativo));
    });
    pintarVitrina(document.getElementById('mi-vitrina'), res.resumen, document.getElementById('mi-nivel'), document.getElementById('mi-estadisticas'));

    if (res.deseados.length === 0) {
        deseados.appendChild(mensajeVacio('Tu lista está vacía. Podés agregar juegos en Social → Deseados.'));
    }
    res.deseados.forEach(d => deseados.appendChild(tarjetaJuegoPerfil(d.titulo, d.consola, d.identificativo)));
}

// ============================================================================
// CHAT
// ============================================================================

let chatAmigo = null;               // conversación abierta
let chatConversaciones = [];
let chatMensajes = [];              // mensajes de la conversación abierta, en orden
let chatIds = new Set();
let chatPendientes = new Set();     // mis mensajes que el otro todavía no vio
let chatUltimoId = 0;
let chatHayMas = false;
let chatTimer = null;
let chatListaTimer = null;
let chatOcupado = false;

// Entra al chat y consulta novedades cada 4 s, y la lista cada 10 s.
function abrirChat() {
    detenerChat();
    cargarConversaciones();
    if (chatAmigo) abrirConversacion(chatAmigo.user_id);   // se refresca lo que quedó abierto
    chatTimer = setInterval(sincronizarChat, 4000);
    chatListaTimer = setInterval(cargarConversaciones, 10000);
}

// Detiene esas consultas.
function detenerChat() {
    if (chatTimer) clearInterval(chatTimer);
    if (chatListaTimer) clearInterval(chatListaTimer);
    chatTimer = null;
    chatListaTimer = null;
}

// Olvida todo el chat al cambiar de cuenta.
function reiniciarChat() {
    detenerChat();
    cerrarPicker();
    chatAmigo = null;
    chatConversaciones = [];
    chatMensajes = [];
    chatIds = new Set();
    chatPendientes = new Set();
    chatUltimoId = 0;
    chatHayMas = false;
    chatOcupado = false;
    chatLlamadas = [];
    imagenesChat.clear();
    imagenesChatPendientes.clear();
    imagenesChatFallidas.clear();
    categoriaEmojiElegida = false;
    ['imagen-modal', 'sticker-modal', 'visor-modal', 'picker'].forEach(id => document.getElementById(id).style.display = 'none');
    document.getElementById('chat-activo').style.display = 'none';
    document.getElementById('chat-vacio').style.display = '';
    document.getElementById('chat-error').textContent = '';
    document.querySelector('.social-content').classList.remove('chat-vista');
}

// Separador de día: Hoy, Ayer o la fecha.
function etiquetaDia(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const hoy = new Date();
    const dias = Math.round((new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) -
                             new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (dias === 0) return 'Hoy';
    if (dias === 1) return 'Ayer';
    return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
}

// Hora de un mensaje.
function horaDe(iso) {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
}

// Dibuja la lista de chats y actualiza los contadores.
async function cargarConversaciones() {
    const cont = document.getElementById('chat-list');
    if (!cont.children.length) cont.appendChild(mensajeCargando());
    let res;
    try {
        res = await window.pywebview.api.obtener_conversaciones();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!res || !res.exito) {
        if (!chatConversaciones.length) {
            cont.replaceChildren(mensajeVacio((res && res.error) || 'No se pudieron cargar las conversaciones.'));
        }
        return;
    }

    chatConversaciones = res.conversaciones || [];
    pintarInsignias(undefined, chatConversaciones.reduce((n, c) => n + c.no_leidos, 0));

    cont.innerHTML = '';
    if (chatConversaciones.length === 0) {
        cont.appendChild(mensajeVacio('Todavía no tenés amigos con quienes chatear. Agregalos en la sección Amigos.'));
        return;
    }
    chatConversaciones.forEach(c => {
        const item = document.createElement('div');
        item.className = 'chat-item' + (chatAmigo && chatAmigo.user_id === c.user_id ? ' active' : '');
        item.onclick = () => abrirConversacion(c.user_id);

        const img = document.createElement('img');
        img.src = avatarDe(c);
        img.alt = '';
        img.onerror = () => { img.style.visibility = 'hidden'; };

        const info = document.createElement('div');
        info.className = 'chat-item-info';
        const nombre = document.createElement('strong');
        nombre.textContent = c.username;
        if (c.en_llamada) nombre.append(' ', icono('phone'));
        if (c.jugando) nombre.append(' ', icono('gamepad-2'));
        const previo = document.createElement('small');
        previo.textContent = c.ultimo ? (c.ultimo.mio ? 'Tú: ' : '') + c.ultimo.texto : 'Sin mensajes todavía';
        info.append(nombre, previo);

        const meta = document.createElement('div');
        meta.className = 'chat-item-meta';
        if (c.ultimo) {
            const hora = document.createElement('small');
            hora.textContent = etiquetaDia(c.ultimo.creado_en) === 'Hoy' ? horaDe(c.ultimo.creado_en) : etiquetaDia(c.ultimo.creado_en);
            meta.appendChild(hora);
        }
        if (c.no_leidos > 0) {
            const b = document.createElement('span');
            b.className = 'count-badge';
            b.textContent = c.no_leidos;
            meta.appendChild(b);
        }
        item.append(img, info, meta);
        cont.appendChild(item);
    });
}

// Agrega un mensaje sin repetirlo; devuelve false si ya estaba.
function registrarMensaje(m) {
    if (chatIds.has(m.id)) return false;
    chatIds.add(m.id);
    chatMensajes.push(m);
    chatMensajes.sort((a, b) => a.id - b.id);
    if (m.id > chatUltimoId) chatUltimoId = m.id;
    if (m.mio && !m.leido && !m.en_grupo) chatPendientes.add(m.id);
    return true;
}

// Crea la burbuja según el tipo: texto, imagen, sticker, GIF o publicación.
function crearBurbuja(m) {
    const fila = document.createElement('div');
    fila.className = 'msg ' + (m.mio ? 'msg-mio' : 'msg-otro');

    if (m.en_grupo && !m.mio) {
        const autor = document.createElement('span');
        autor.className = 'msg-autor';
        autor.textContent = m.autor;
        fila.appendChild(autor);
    }

    const burbuja = document.createElement('div');
    burbuja.className = 'msg-burbuja';
    if (m.tipo === 'imagen' || m.tipo === 'sticker' || m.tipo === 'gif') {
        burbuja.className = 'msg-burbuja msg-media' + (m.tipo === 'sticker' ? ' msg-sticker' : '');
        const img = document.createElement('img');
        img.alt = '';
        img.className = m.tipo === 'sticker' ? 'chat-sticker' : (m.tipo === 'gif' ? 'chat-gif' : 'chat-imagen');
        img.onload = () => {
            if (chatPegadoAbajo) {   // al cargar la imagen el hilo crece: se sigue pegado al final
                const c = document.getElementById('chat-mensajes');
                c.scrollTop = c.scrollHeight;
            }
        };
        if (m.tipo !== 'sticker') img.onclick = () => abrirVisor(img.src);
        if (m.tipo === 'gif') {
            if (urlGifPermitida(m.contenido)) {
                img.src = m.contenido;
                img.onerror = () => { img.classList.add('rota'); img.alt = 'No se pudo cargar el GIF'; };
            } else {
                img.classList.add('rota');
                img.alt = 'GIF no válido';
            }
        } else {
            cargarImagenEn(img, m.contenido);
        }
        burbuja.appendChild(img);
    } else if (m.tipo === 'publicacion') {
        burbuja.className = 'msg-burbuja msg-publicacion';
        burbuja.appendChild(crearTarjetaCompartida(m.contenido));
    } else {
        burbuja.textContent = m.tipo === 'texto' ? m.contenido : 'Contenido que esta versión todavía no puede mostrar';
        if (m.tipo === 'texto' && esSoloEmojis(m.contenido)) burbuja.classList.add('msg-emoji');
    }

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    const hora = document.createElement('span');
    hora.textContent = horaDe(m.creado_en);
    meta.appendChild(hora);
    if (m.alerta_llave) {
        const alerta = document.createElement('span');
        alerta.className = 'msg-alerta';
        alerta.replaceChildren(icono('triangle-alert'), ' Llave no confirmada');
        alerta.title = 'Este mensaje usa una llave que no aceptaste en este equipo. Puede ser una llave anterior de tu amigo, o alguien haciéndose pasar por él.';
        meta.appendChild(alerta);
    }
    if (m.mio && !m.en_grupo) {
        const estado = document.createElement('span');
        estado.className = 'msg-estado' + (m.leido ? ' visto' : '');
        estado.replaceChildren(icono(m.leido ? 'check-check' : 'check'), m.leido ? ' Visto' : '');
        meta.appendChild(estado);
    }
    fila.append(burbuja, meta);
    return fila;
}

// modo: 'fondo' baja al último mensaje; 'normal' respeta dónde estabas leyendo;
// 'anteriores' mantiene la posición al agregar mensajes viejos arriba
function renderizarChat(modo, alturaAntes) {
    const cont = document.getElementById('chat-mensajes');
    const distanciaAlFondo = cont.scrollHeight - cont.scrollTop - cont.clientHeight;
    cont.innerHTML = '';

    if (chatHayMas) {
        cont.appendChild(boton('Cargar mensajes anteriores', 'btn-secondary-sm chat-mas', cargarAnteriores));
    }
    if (chatItemsOrdenados().length === 0) {
        cont.appendChild(mensajeVacio('Todavía no hay mensajes. ¡Escribí el primero!'));
    }
    let dia = '';
    chatItemsOrdenados().forEach(m => {
        const etiqueta = etiquetaDia(m.creado_en);
        if (etiqueta !== dia) {
            const sep = document.createElement('div');
            sep.className = 'msg-dia';
            sep.textContent = etiqueta;
            cont.appendChild(sep);
            dia = etiqueta;
        }
        cont.appendChild(m.tipo === 'registro_llamada' ? crearRegistroLlamada(m) : crearBurbuja(m));
    });

    chatPegadoAbajo = (modo === 'fondo' || distanciaAlFondo < 80);
    if (modo === 'fondo' || distanciaAlFondo < 80) cont.scrollTop = cont.scrollHeight;
    else if (modo === 'anteriores') cont.scrollTop = cont.scrollHeight - alturaAntes;
}

// Abre un chat; ignora la respuesta si mientras tanto cambiaste de chat.
async function abrirConversacion(amigoId) {
    const conv = chatConversaciones.find(c => c.user_id === amigoId) || chatAmigo;
    if (!conv || conv.user_id !== amigoId) return;
    const cambiaDeChat = !chatAmigo || chatAmigo.user_id !== amigoId;
    chatAmigo = conv;
    document.getElementById('chat-seguridad').style.display = conv.es_grupo ? 'none' : '';
    document.getElementById('chat-ver-perfil').textContent = conv.es_grupo ? 'Miembros' : 'Ver perfil';
    if (cambiaDeChat) document.getElementById('chat-mensajes').replaceChildren(mensajeCargando());
    document.getElementById('chat-llave-aviso').style.display = 'none';
    chatRevisarLlave();

    document.getElementById('chat-vacio').style.display = 'none';
    document.getElementById('chat-activo').style.display = 'flex';
    document.getElementById('chat-error').textContent = '';
    document.getElementById('picker').style.display = 'none';
    document.getElementById('chat-nombre').textContent = conv.username;
    document.getElementById('chat-estado').textContent = textoActividad(conv.en_llamada, conv.jugando, conv.estado);
    const avatar = document.getElementById('chat-avatar');
    avatar.src = avatarDe(conv);
    document.querySelectorAll('.chat-item').forEach(i => i.classList.remove('active'));

    let res;
    try {
        res = await window.pywebview.api.obtener_mensajes(amigoId, null);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!chatAmigo || chatAmigo.user_id !== amigoId) return;   // cambió de conversación mientras cargaba
    if (!res || !res.exito) {
        document.getElementById('chat-mensajes').replaceChildren();
        document.getElementById('chat-error').textContent = (res && res.error) || 'No se pudieron cargar los mensajes.';
        return;
    }

    chatMensajes = [];
    chatIds = new Set();
    chatPendientes = new Set();
    chatUltimoId = 0;
    res.mensajes.forEach(registrarMensaje);
    chatHayMas = !!res.hay_mas;
    chatLlamadas = [];
    renderizarChat('fondo');
    document.getElementById('chat-texto').focus();
    chatRefrescarLlamadas();   // registro de llamadas con este amigo
    cargarConversaciones();   // refresca "sin leer"
}

// Trae mensajes más viejos manteniendo la posición.
async function cargarAnteriores() {
    if (!chatAmigo || chatMensajes.length === 0) return;
    const id = chatAmigo.user_id;
    const primero = chatMensajes[0].id;
    const cont = document.getElementById('chat-mensajes');
    const alturaAntes = cont.scrollHeight;
    let res;
    try {
        res = await window.pywebview.api.obtener_mensajes(id, primero);
    } catch (e) {
        return;
    }
    if (!chatAmigo || chatAmigo.user_id !== id || !res || !res.exito) return;
    res.mensajes.forEach(registrarMensaje);
    chatHayMas = !!res.hay_mas;
    renderizarChat('anteriores', alturaAntes);
}

// Consulta periódica de mensajes nuevos y vistos.
async function sincronizarChat() {
    if (chatOcupado || !chatAmigo) return;
    chatOcupado = true;
    const id = chatAmigo.user_id;
    try {
        const res = await window.pywebview.api.sincronizar_chat(id, chatUltimoId, Array.from(chatPendientes));
        if (!chatAmigo || chatAmigo.user_id !== id || !res || !res.exito) return;

        let cambio = false, llegaron = false;
        (res.nuevos || []).forEach(m => {
            if (registrarMensaje(m)) { cambio = true; if (!m.mio) llegaron = true; }
            if (m.alerta_llave) chatRevisarLlave();
        });
        (res.vistos || []).forEach(vid => {
            chatPendientes.delete(vid);
            const m = chatMensajes.find(x => x.id === vid);
            if (m && !m.leido) { m.leido = true; cambio = true; }
        });
        if (cambio) renderizarChat('normal');
        if (llegaron) cargarConversaciones();
    } catch (e) {
        /* sin conexión: se reintenta en la próxima vuelta */
    } finally {
        chatOcupado = false;
    }
}

let chatSeguridad = null;   // estado de la llave del amigo del chat abierto

// Muestra el aviso si la llave del amigo cambió. Si no se puede consultar, deja lo que había.
async function chatRevisarLlave() {
    if (!chatAmigo) return;
    if (chatAmigo.es_grupo) return grupoRevisarLlaves();
    const id = chatAmigo.user_id;
    let res = null;
    try {
        res = await window.pywebview.api.llaves_amigo_estado(id);
    } catch (e) { /* se reintenta al volver a abrir el chat */ }
    if (!chatAmigo || chatAmigo.user_id !== id || !res || !res.exito) return;
    chatSeguridad = { ...res, id, nombre: chatAmigo.username };
    document.getElementById('chat-llave-texto').textContent =
        `La llave de ${chatAmigo.username} cambió. Puede ser porque cambió su frase, o alguien podría estar haciéndose pasar por esa persona. No se envía nada hasta que la aceptes.`;
    document.getElementById('chat-llave-aviso').style.display = res.estado === 'cambio' ? 'flex' : 'none';
    document.getElementById('chat-seguridad').replaceChildren(icono(res.verificada ? 'shield-check' : 'lock'));
}

// Pinta la ventana según el estado actual de la llave.
function pintarCodigoSeguridad() {
    const s = chatSeguridad;
    const cambio = s.estado === 'cambio';
    const conCodigo = Boolean(s.codigo);
    document.getElementById('seguridad-titulo').textContent = cambio ? `La llave de ${s.nombre} cambió` : `Código de seguridad con ${s.nombre}`;
    document.getElementById('seguridad-ayuda').textContent = !conCodigo
        ? (s.estado === 'sin_llave' ? 'Esta persona todavía no activó sus mensajes privados.' : 'Activá tu frase de recuperación para ver este código.')
        : (cambio ? 'Comparen este código por otra vía, como una llamada o en persona. Aceptá la llave solo si coincide con el que ve esa persona.'
                  : (s.verificada ? 'Ya comparaste este código. Si cambia, te vamos a avisar.' : 'Comparen este código por otra vía, como una llamada o en persona. Si coincide, nadie reemplazó sus llaves.'));
    document.getElementById('seguridad-codigo').textContent = s.codigo || '';
    document.getElementById('seguridad-aceptar').style.display = cambio && conCodigo ? '' : 'none';
    const verificar = document.getElementById('seguridad-verificar');
    verificar.style.display = !cambio && conCodigo ? '' : 'none';
    verificar.textContent = s.verificada ? 'Quitar verificación' : 'Coincide: marcar como verificado';
}

// Abre la ventana con datos recién consultados.
async function abrirCodigoSeguridad() {
    await chatRevisarLlave();
    if (!chatSeguridad || !chatAmigo || (!chatAmigo.es_grupo && chatSeguridad.id !== chatAmigo.user_id)) return;
    document.getElementById('seguridad-msg').textContent = '';
    pintarCodigoSeguridad();
    document.getElementById('seguridad-modal').style.display = 'flex';
}

// Cierra la ventana del código de seguridad
function cerrarCodigoSeguridad() {
    document.getElementById('seguridad-modal').style.display = 'none';
}

// Acepta la llave nueva y recarga el chat, porque cambian las alertas de sus mensajes.
async function aceptarLlaveAmigo() {
    const { id, codigo } = chatSeguridad;
    const res = await window.pywebview.api.llaves_amigo_aceptar(id, codigo);
    if (!res || !res.exito) {
        document.getElementById('seguridad-msg').textContent = (res && res.error) || 'No se pudo aceptar la llave.';
        await chatRevisarLlave();
        return;
    }
    cerrarCodigoSeguridad();
    if (chatAmigo && (chatAmigo.user_id === id || chatAmigo.es_grupo)) abrirConversacion(chatAmigo.user_id);
    if (grupoMiembrosChat) cargarMiembrosGrupo();
}

// Marca o desmarca que ya comparaste el código.
async function alternarVerificacion() {
    const { id, codigo, verificada } = chatSeguridad;
    const res = await window.pywebview.api.llaves_amigo_verificar(id, codigo, !verificada);
    if (!res || !res.exito) {
        document.getElementById('seguridad-msg').textContent = (res && res.error) || 'No se pudo guardar.';
        return;
    }
    await consultarSeguridad(id, chatSeguridad.nombre);
    if (chatAmigo && chatAmigo.user_id === id) chatRevisarLlave();
    document.getElementById('seguridad-msg').textContent = '';
    if (chatSeguridad && chatSeguridad.id === id) pintarCodigoSeguridad();
}

// Envía el texto escrito.
async function enviarMensaje() {
    if (!chatAmigo) return;
    const caja = document.getElementById('chat-texto');
    const texto = caja.value.trim();
    if (!texto) return;
    const id = chatAmigo.user_id;
    const btn = document.getElementById('chat-enviar');
    const error = document.getElementById('chat-error');
    btn.disabled = true;
    error.textContent = '';

    let res;
    try {
        res = await window.pywebview.api.enviar_mensaje(id, texto);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    btn.disabled = false;

    if (res && res.exito) {
        caja.value = '';
        autoAjustarChat(caja);
        if (chatAmigo && chatAmigo.user_id === id) {
            registrarMensaje(res.mensaje);
            renderizarChat('fondo');
        }
        cargarConversaciones();
    } else {
        error.textContent = (res && res.error) || 'No se pudo enviar el mensaje.';
        if (res && res.falta_mi_llave) llavesIniciar();
        if (res && res.llave_cambiada) chatRevisarLlave();
    }
    caja.focus();
}

// Enter envía; Mayús + Enter hace un salto de línea.
function teclaChat(ev) {
    if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        enviarMensaje();
    }
}

// La caja crece con el texto, hasta un máximo.
function autoAjustarChat(caja) {
    caja.style.height = 'auto';
    caja.style.height = Math.min(caja.scrollHeight, 100) + 'px';
}

// Abre el perfil de la persona del chat.
function verPerfilDelChat() {
    if (!chatAmigo) return;
    if (chatAmigo.es_grupo) abrirMiembrosGrupo(chatAmigo.user_id);
    else irAPerfilAmigo(chatAmigo.user_id);
}

// Va directamente al chat con un amigo.
async function irAlChat(userId) {
    mostrarVista('social');
    seleccionarSeccionSocial('chat');
    await cargarConversaciones();
    abrirConversacion(userId);
}

// ============================================================================
// CHAT: IMÁGENES Y STICKERS
// ============================================================================

const imagenesChat = new Map();             // ruta -> data URI ya descargado
const imagenesChatPendientes = new Map();   // ruta -> promesa en curso
const imagenesChatFallidas = new Map();     // ruta -> cuándo falló (no se insiste durante un minuto)
const colaImagenesChat = [];
let imagenesChatActivas = 0;
let chatPegadoAbajo = true;
let vistaStickerToken = 0;

// Recuerda si estás al final para seguir pegado a los mensajes nuevos.
function alScrollChat() {
    const c = document.getElementById('chat-mensajes');
    chatPegadoAbajo = (c.scrollHeight - c.scrollTop - c.clientHeight) < 80;
}

// Descarga imágenes de a 3 como máximo.
function procesarColaImagenesChat() {
    while (imagenesChatActivas < 3 && colaImagenesChat.length > 0) {
        const tarea = colaImagenesChat.shift();
        imagenesChatActivas++;
        window.pywebview.api.obtener_imagen_chat(tarea.ruta)
            .then(r => tarea.resolver(r || null))
            .catch(() => tarea.resolver(null))
            .finally(() => { imagenesChatActivas--; procesarColaImagenesChat(); });
    }
}

// Devuelve la imagen desde memoria o la descarga; si falla, espera un minuto.
function obtenerImagenChat(ruta) {
    if (imagenesChat.has(ruta)) return Promise.resolve(imagenesChat.get(ruta));
    if (imagenesChatPendientes.has(ruta)) return imagenesChatPendientes.get(ruta);
    if (Date.now() - (imagenesChatFallidas.get(ruta) || 0) < 60000) return Promise.resolve(null);
    const promesa = new Promise(resolver => {
        colaImagenesChat.push({ ruta, resolver });
        procesarColaImagenesChat();
    });
    imagenesChatPendientes.set(ruta, promesa);
    promesa.then(uri => {
        imagenesChatPendientes.delete(ruta);
        if (uri) imagenesChat.set(ruta, uri);
        else imagenesChatFallidas.set(ruta, Date.now());
    });
    return promesa;
}

// Coloca una imagen del chat en un <img>.
function cargarImagenEn(img, ruta) {
    if (imagenesChat.has(ruta)) {          // ya la tenemos: sin parpadeo al redibujar el hilo
        img.src = imagenesChat.get(ruta);
        return;
    }
    obtenerImagenChat(ruta).then(uri => {
        if (uri) {
            img.src = uri;
        } else {
            img.classList.add('rota');
            img.alt = 'No se pudo cargar la imagen';
        }
    });
}

// Muestra un error, salvo que el usuario haya cancelado.
function mostrarErrorChat(res) {
    if (res && res.error && res.error !== 'cancelado') {
        document.getElementById('chat-error').textContent = res.error;
        if (res.falta_mi_llave) llavesIniciar();
        if (res.llave_cambiada) chatRevisarLlave();
    }
}

// Muestra una imagen en grande.
function abrirVisor(src) {
    if (!src) return;
    document.getElementById('visor-img').src = src;
    document.getElementById('visor-modal').style.display = 'flex';
}

// Cierra el visor.
function cerrarVisor() {
    document.getElementById('visor-modal').style.display = 'none';
}

// --- Enviar una imagen ---

// Abre el selector y muestra la vista previa antes de enviar.
async function elegirImagenChat() {
    if (!chatAmigo) return;
    document.getElementById('chat-error').textContent = '';
    let res;
    try {
        res = await window.pywebview.api.seleccionar_imagen();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!res || !res.exito) { mostrarErrorChat(res); return; }

    document.getElementById('imagen-vista').src = res.vista;
    document.getElementById('imagen-nombre').textContent = res.nombre;
    document.getElementById('imagen-msg').textContent = '';
    document.getElementById('imagen-enviar').disabled = false;
    document.getElementById('imagen-modal').style.display = 'flex';
}

// Cancela el envío de la imagen.
function cerrarImagenModal() {
    document.getElementById('imagen-modal').style.display = 'none';
    window.pywebview.api.descartar_imagen();
}

// Envía la imagen elegida.
async function confirmarEnvioImagen() {
    if (!chatAmigo) return;
    const id = chatAmigo.user_id;
    const btn = document.getElementById('imagen-enviar');
    const msg = document.getElementById('imagen-msg');
    btn.disabled = true;
    msg.textContent = 'Enviando…';

    let res;
    try {
        res = await window.pywebview.api.enviar_imagen(id);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    btn.disabled = false;
    if (!res || !res.exito) {
        msg.textContent = (res && res.error) || 'No se pudo enviar la imagen.';
        return;
    }
    document.getElementById('imagen-modal').style.display = 'none';
    if (chatAmigo && chatAmigo.user_id === id) {
        registrarMensaje(res.mensaje);
        renderizarChat('fondo');
    }
    cargarConversaciones();
}

// --- Stickers ---

// Usa la imagen elegida para crear un sticker.
function convertirImagenEnSticker() {
    document.getElementById('imagen-modal').style.display = 'none';   // la imagen elegida se conserva
    abrirEditorSticker();
}

// Elige una imagen y abre el editor de stickers.
async function crearStickerNuevo() {
    let res;
    try {
        res = await window.pywebview.api.seleccionar_imagen();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!res || !res.exito) { mostrarErrorChat(res); return; }
    abrirEditorSticker();
}

// Abre el editor de stickers.
function abrirEditorSticker() {
    document.getElementById('sticker-msg').textContent = '';
    document.getElementById('sticker-vista').removeAttribute('src');
    document.getElementById('sticker-modal').style.display = 'flex';
    actualizarVistaSticker();
}

// Cierra el editor y olvida la imagen.
function cerrarStickerModal() {
    document.getElementById('sticker-modal').style.display = 'none';
    window.pywebview.api.descartar_imagen();
}

// Forma, ajuste y contorno elegidos.
function opcionesSticker() {
    return [document.getElementById('sticker-forma').value,
            document.getElementById('sticker-ajuste').value,
            document.getElementById('sticker-contorno').checked];
}

// Actualiza la vista previa; el token descarta respuestas viejas.
async function actualizarVistaSticker() {
    const token = ++vistaStickerToken;
    const msg = document.getElementById('sticker-msg');
    let res;
    try {
        res = await window.pywebview.api.previsualizar_sticker(...opcionesSticker());
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (token !== vistaStickerToken) return;   // cambió una opción mientras se generaba
    if (res && res.exito) {
        msg.textContent = '';
        document.getElementById('sticker-vista').src = res.vista;
    } else {
        msg.textContent = (res && res.error) || 'No se pudo generar la vista previa.';
    }
}

// Crea el sticker y, si se pidió, lo envía.
async function guardarSticker(enviar) {
    const msg = document.getElementById('sticker-msg');
    const botones = [document.getElementById('sticker-guardar'), document.getElementById('sticker-guardar-enviar')];
    botones.forEach(b => b.disabled = true);
    msg.textContent = 'Guardando…';

    let res;
    try {
        res = await window.pywebview.api.crear_sticker(...opcionesSticker());
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    botones.forEach(b => b.disabled = false);
    if (!res || !res.exito) {
        msg.textContent = (res && res.error) || 'No se pudo guardar el sticker.';
        return;
    }

    cerrarStickerModal();
    if (document.getElementById('picker').style.display !== 'none') cargarStickers();
    if (enviar && chatAmigo) enviarStickerChat(res.sticker.ruta);
}

// Dibuja tu colección de stickers.
async function cargarStickers() {
    const grilla = document.getElementById('sticker-grid');
    if (!grilla.children.length) grilla.appendChild(mensajeCargando());

    let res;
    try {
        res = await window.pywebview.api.obtener_stickers();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    grilla.innerHTML = '';
    if (!res || !res.exito) {
        grilla.appendChild(mensajeVacio((res && res.error) || 'No se pudieron cargar tus stickers.'));
        return;
    }
    res.stickers = res.stickers || [];
    if (res.stickers.length === 0) {
        grilla.appendChild(mensajeVacio('Todavía no tenés stickers. Tocá "Crear sticker" para hacer el primero con una de tus imágenes.'));
        return;
    }
    res.stickers.forEach(s => {
        const item = document.createElement('div');
        item.className = 'sticker-item';
        item.title = 'Enviar';
        item.onclick = () => enviarStickerChat(s.ruta);

        const img = document.createElement('img');
        img.alt = '';
        cargarImagenEn(img, s.ruta);

        const x = document.createElement('button');
        x.className = 'sticker-borrar';
        x.replaceChildren(icono('x'));
        x.title = 'Quitar de mi colección';
        x.onclick = ev => { ev.stopPropagation(); quitarStickerPropio(s.id); };

        item.append(img, x);
        grilla.appendChild(item);
    });
}

// Quita un sticker de tu colección.
async function quitarStickerPropio(id) {
    if (!confirm('¿Quitar este sticker de tu colección? Los que ya enviaste se siguen viendo.')) return;
    await window.pywebview.api.eliminar_sticker(id);
    cargarStickers();
}

// Envía un sticker por el chat.
async function enviarStickerChat(ruta) {
    if (!chatAmigo) return;
    const id = chatAmigo.user_id;
    document.getElementById('picker').style.display = 'none';

    let res;
    try {
        res = await window.pywebview.api.enviar_sticker(id, ruta);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!res || !res.exito) {
        document.getElementById('chat-error').textContent = (res && res.error) || 'No se pudo enviar el sticker.';
        return;
    }
    if (chatAmigo && chatAmigo.user_id === id) {
        registrarMensaje(res.mensaje);
        renderizarChat('fondo');
    }
    cargarConversaciones();
}

// ============================================================================
// CHAT: PANEL DE EMOJIS, STICKERS Y GIFS
// ============================================================================

const EMOJIS = {
    'Caritas': ['😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃','😉','😊','😇','🥰','😍','🤩','😘','😗','😚','😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🤐','🤨','😐','😑','😶','😏','😒','🙄','😬','🤥','😌','😔','😪','🤤','😴','😷','🤒','🤕','🤢','🤮','🤧','🥵','🥶','🥴','😵','🤯','🤠','🥳','😎','🤓','🧐','😕','😟','🙁','😮','😯','😲','😳','🥺','😦','😧','😨','😰','😥','😢','😭','😱','😖','😣','😞','😓','😩','😫','🥱','😤','😡','😠','🤬','😈','👿','💀','☠️','💩','🤡','👹','👺','👻','👽','👾','🤖'],
    'Gestos': ['👋','🤚','🖐️','✋','🖖','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','👐','🤲','🤝','🙏','💪','🫶','❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','💕','💞','💓','💗','💖','💘','💝'],
    'Juegos': ['🎮','🕹️','👾','🏆','🥇','🥈','🥉','🎲','🎯','🧩','♟️','🃏','🎰','🎳','⚔️','🛡️','🗡️','🏹','💣','🔫','🪄','👑','💎','🍄','⭐','🌟','✨','⚡','🔥','💥','🚀','🛸','🕶️','📼','💾','📺','🎧','🎵','🎶','🎤','🎸','🥁','🎹'],
    'Animales': ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🐛','🦋','🐌','🐞','🐢','🐍','🦎','🐙','🦑','🦀','🐠','🐬','🐳','🦈','🐘','🦒','🦘','🐕','🐈'],
    'Comida': ['🍎','🍌','🍇','🍓','🍉','🍑','🍒','🍍','🥝','🍅','🥑','🌽','🥕','🍔','🍟','🍕','🌭','🥪','🌮','🌯','🍝','🍜','🍣','🍤','🍩','🍪','🎂','🍰','🍫','🍬','🍭','🍿','☕','🍵','🍺','🍻','🥂','🍷','🥤','🧉','🍾'],
    'Objetos': ['⚽','🏀','🏈','⚾','🎾','🏐','🏓','🥊','🎬','🎨','🎭','🎪','🎉','🎊','🎁','🎈','📷','📱','💻','⌨️','🖥️','🔋','💡','📚','✏️','📌','🔒','🔑','⏰','💰','🚗','✈️','🌍','🌈','☀️','🌙','☁️','❄️','🌊'],
    'Símbolos': ['✅','❌','⭕','❗','❓','‼️','💯','🔴','🟠','🟡','🟢','🔵','🟣','⚫','⚪','➕','➖','➡️','⬅️','⬆️','⬇️','🔄','▶️','⏸️','⏹️','⏩','⏪','🔔','🔇','💤','💢','💬','💭','🆗','🆒','🆕','🔝','⚠️','🚫','♻️'],
};
const ICONOS_EMOJI = { 'Recientes': '🕘', 'Caritas': '😀', 'Gestos': '👍', 'Juegos': '🎮', 'Animales': '🐶', 'Comida': '🍔', 'Objetos': '🎁', 'Símbolos': '✅' };

let pestanaPicker = 'emojis';
let categoriaEmoji = 'Caritas';
let emojisRecientes = [];
let categoriaEmojiElegida = false;   // mientras no elijas una, se abre en "Recientes" si tenés

// Detecta mensajes de solo emojis para mostrarlos más grandes.
function esSoloEmojis(texto) {
    const t = (texto || '').trim();
    if (!t || [...t].length > 10) return false;
    return /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D\s]+$/u.test(t) && /\p{Extended_Pictographic}/u.test(t);
}

// El mismo panel (emojis · stickers · GIFs) sirve para el chat, para redactar una publicación
// y para comentar: se mueve al lugar donde se abre y recuerda a quién entrega lo que elegís.
//   destino = { id, caja: <input/textarea donde van los emojis>, gif: función(url) | null, stickers: bool }
let pickerDestino = null;

// Muestra solo las pestañas que admite el destino actual.
function ajustarPestanasPicker() {
    const d = pickerDestino || {};
    const visibles = { emojis: true, stickers: !!d.stickers, gifs: !!d.gif };
    document.querySelectorAll('.picker-tab').forEach(b => {
        b.style.display = visibles[b.dataset.tab] ? '' : 'none';
    });
    if (!visibles[pestanaPicker]) pestanaPicker = 'emojis';
}

// Abre el panel en ese lugar; el mismo botón también lo cierra.
function abrirPickerEn(contenedor, destino, antesDe) {
    const panel = document.getElementById('picker');
    if (panel.style.display !== 'none' && pickerDestino && pickerDestino.id === destino.id) {
        cerrarPicker();   // el mismo botón lo abre y lo cierra
        return;
    }
    contenedor.insertBefore(panel, antesDe || null);
    pickerDestino = destino;
    ajustarPestanasPicker();
    panel.style.display = 'block';
    return elegirPestanaPicker(pestanaPicker);
}

// Devuelve el panel a su lugar dentro del chat.
function moverPickerAChat() {
    const panel = document.getElementById('picker');
    const activo = document.getElementById('chat-activo');
    if (panel.parentElement !== activo) activo.insertBefore(panel, activo.querySelector('.chat-composer'));
}

// Cierra el panel.
function cerrarPicker() {
    document.getElementById('picker').style.display = 'none';
    pickerDestino = null;
    moverPickerAChat();
}

// Botón de emojis del chat.
function alternarPicker() {
    const activo = document.getElementById('chat-activo');
    const destino = { id: 'chat', caja: document.getElementById('chat-texto'), gif: enviarGifChat, stickers: true };
    return abrirPickerEn(activo, destino, activo.querySelector('.chat-composer'));
}

// Cambia entre emojis, stickers y GIFs.
function elegirPestanaPicker(nombre) {
    pestanaPicker = nombre;
    ['emojis', 'stickers', 'gifs'].forEach(n => {
        document.getElementById('picker-' + n).style.display = (n === nombre) ? 'block' : 'none';
    });
    document.querySelectorAll('.picker-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === nombre));
    if (nombre === 'emojis') return abrirEmojis();
    if (nombre === 'stickers') return cargarStickers();
    return abrirGifs();
}

// --- Emojis ---

// Carga los recientes y dibuja los emojis.
async function abrirEmojis() {
    try {
        emojisRecientes = (await window.pywebview.api.obtener_emojis_recientes()) || [];
    } catch (e) {
        emojisRecientes = [];
    }
    if (emojisRecientes.length && !categoriaEmojiElegida) categoriaEmoji = 'Recientes';
    pintarCategoriasEmoji();
    pintarEmojis();
}

// Dibuja las categorías.
function pintarCategoriasEmoji() {
    const cont = document.getElementById('emoji-cats');
    cont.innerHTML = '';
    const cats = (emojisRecientes.length ? ['Recientes'] : []).concat(Object.keys(EMOJIS));
    if (!cats.includes(categoriaEmoji)) categoriaEmoji = cats[0];
    cats.forEach(c => {
        const b = document.createElement('button');
        b.className = 'emoji-cat' + (c === categoriaEmoji ? ' active' : '');
        b.textContent = ICONOS_EMOJI[c] || c;
        b.title = c;
        b.onclick = () => { categoriaEmoji = c; categoriaEmojiElegida = true; pintarCategoriasEmoji(); pintarEmojis(); };
        cont.appendChild(b);
    });
}

// Dibuja los emojis de la categoría elegida.
function pintarEmojis() {
    const grilla = document.getElementById('emoji-grid');
    grilla.innerHTML = '';
    const lista = categoriaEmoji === 'Recientes' ? emojisRecientes : (EMOJIS[categoriaEmoji] || []);
    lista.forEach(e => {
        const b = document.createElement('button');
        b.className = 'emoji-item';
        b.textContent = e;
        b.onclick = () => insertarEmoji(e);
        grilla.appendChild(b);
    });
}

// Inserta el emoji donde está el cursor, respetando el límite de la caja.
function insertarEmoji(e) {
    const caja = pickerDestino && pickerDestino.caja;
    if (!caja) return;
    const limite = caja.maxLength > 0 ? caja.maxLength : 1000;
    if (caja.value.length + e.length > limite) return;
    const ini = typeof caja.selectionStart === 'number' ? caja.selectionStart : caja.value.length;
    const fin = typeof caja.selectionEnd === 'number' ? caja.selectionEnd : ini;
    caja.value = caja.value.slice(0, ini) + e + caja.value.slice(fin);
    caja.selectionStart = caja.selectionEnd = ini + e.length;
    caja.dispatchEvent(new Event('input'));   // que cada caja ajuste su altura / contador
    caja.focus();
    emojisRecientes = [e].concat(emojisRecientes.filter(x => x !== e)).slice(0, 24);
    window.pywebview.api.registrar_emoji_reciente(e);
}

// --- GIFs (KLIPY) ---

let gifPagina = 1;
let gifToken = 0;
let gifTimer = null;

// Solo https y servidores de KLIPY. Python hace la misma comprobación.
function urlGifPermitida(url) {
    if (typeof url !== 'string' || url.length > 1000 || /[\s<>"'`\\]/.test(url)) return false;
    try {
        const u = new URL(url);
        const h = u.hostname.toLowerCase();
        return u.protocol === 'https:' &&
            (h === 'klipy.com' || h.endsWith('.klipy.com') || h === 'klipy.co' || h.endsWith('.klipy.co'));
    } catch (e) {
        return false;
    }
}

// Abre la pestaña de GIFs.
function abrirGifs() {
    if (!document.getElementById('gif-grid').children.length) cargarGifs(true);
    document.getElementById('gif-busqueda').focus();
}

// Espera a que dejes de escribir antes de buscar.
function gifBuscarConRetraso() {
    clearTimeout(gifTimer);
    gifTimer = setTimeout(() => cargarGifs(true), 450);
}

// Trae la siguiente página de GIFs.
function gifMas() {
    gifPagina++;
    cargarGifs(false);
}

// Busca GIFs; el token descarta respuestas de una búsqueda anterior.
async function cargarGifs(reiniciar) {
    const token = ++gifToken;
    const grilla = document.getElementById('gif-grid');
    const estado = document.getElementById('gif-estado');
    const mas = document.getElementById('gif-mas');
    const consulta = document.getElementById('gif-busqueda').value.trim();
    if (reiniciar) {
        gifPagina = 1;
        grilla.innerHTML = '';
    }
    mas.style.display = 'none';
    estado.textContent = 'Buscando…';

    let res;
    try {
        res = await window.pywebview.api.buscar_gifs(consulta, gifPagina);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (token !== gifToken) return;   // se escribió otra cosa mientras buscaba

    if (!res || !res.exito) {
        estado.textContent = (res && res.error) || 'No se pudo buscar GIFs.';
        return;
    }
    const validos = res.gifs.filter(g => urlGifPermitida(g.url));
    estado.textContent = (validos.length === 0 && reiniciar)
        ? (consulta ? 'No se encontraron GIFs para esa búsqueda.' : 'No hay GIFs para mostrar.') : '';

    validos.forEach(g => {
        const item = document.createElement('div');
        item.className = 'gif-item';
        item.title = g.titulo;
        const img = document.createElement('img');
        img.alt = g.titulo;
        img.loading = 'lazy';
        img.src = urlGifPermitida(g.miniatura) ? g.miniatura : g.url;
        // al pasar el mouse se anima
        item.onmouseenter = () => { if (urlGifPermitida(g.vista)) img.src = g.vista; };
        item.onmouseleave = () => { img.src = urlGifPermitida(g.miniatura) ? g.miniatura : g.url; };
        item.onclick = () => { if (pickerDestino && pickerDestino.gif) pickerDestino.gif(g.url); };
        item.appendChild(img);
        grilla.appendChild(item);
    });
    mas.style.display = res.hay_mas ? '' : 'none';
}

// Envía un GIF por el chat.
async function enviarGifChat(url) {
    if (!chatAmigo) return;
    const id = chatAmigo.user_id;
    document.getElementById('picker').style.display = 'none';

    let res;
    try {
        res = await window.pywebview.api.enviar_gif(id, url);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!res || !res.exito) {
        document.getElementById('chat-error').textContent = (res && res.error) || 'No se pudo enviar el GIF.';
        return;
    }
    if (chatAmigo && chatAmigo.user_id === id) {
        registrarMensaje(res.mensaje);
        renderizarChat('fondo');
    }
    cargarConversaciones();
}


// ============================================================================
// PUBLICACIONES (públicas: las ve cualquier usuario)
// ============================================================================

let postsFiltro = 'todas';        // 'todas' | 'mias' | 'una' (una sola, al abrirla desde el chat)
let postsUnaId = null;
let postsUnaPendiente = null;     // publicación a mostrar al entrar a la sección
let postsUltimoId = null;         // id de la última cargada (para "Ver más")
let postsToken = 0;
let postsCargando = false;
let postsPublicando = false;
let postAdjunto = null;           // { tipo: 'imagen' | 'gif', vista, url? }
const postsCache = new Map();     // id -> publicación (la usan también las tarjetas del chat)

const ICONOS_POST = {
    like: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/><path class="detalle" d="M7 10v12"/></svg>',
    dislike: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/><path class="detalle" d="M17 14V2"/></svg>',
    comentar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>',
    compartir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4Z"/><path class="detalle" d="M22 2 11 13"/></svg>',
};

// Atajo para crear un elemento con clase y texto (siempre como texto, nunca como HTML).
function nodo(etiqueta, clase, texto) {
    const n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto !== undefined) n.append(...[].concat(texto));   // texto o [icono(...), ' texto']
    return n;
}

// Icono de ui/iconos.svg (Lucide). Toma el color del texto que acompaña.
function icono(nombre, clase) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'icono' + (clase ? ' ' + clase : ''));
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', 'iconos.svg#i-' + nombre);
    svg.appendChild(use);
    return svg;
}

// Mensaje de éxito con el ícono de tilde.
function mensajeOk(el, texto) {
    el.replaceChildren(icono('check'), ' ' + texto);
}

// Abrevia contadores: 1,2K o 3M.
function abreviarNumero(n) {
    n = Math.max(0, n || 0);
    if (n < 1000) return String(n);
    if (n >= 999500 && n < 1000000) return '1M';
    if (n < 1000000) return (n / 1000).toFixed(n < 10000 ? 1 : 0).replace('.', ',').replace(/,0$/, '') + 'K';
    return (n / 1000000).toFixed(1).replace('.', ',').replace(/,0$/, '') + 'M';
}

// Fecha y hora de una publicación.
function fechaPublicacion(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + horaDe(iso);
}

// Aviso flotante breve.
function avisoPost(texto, esError) {
    document.querySelectorAll('.post-toast').forEach(t => t.remove());
    const t = nodo('div', 'post-toast' + (esError ? ' error' : ''), texto);
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3500);
}

// Solo muestra imágenes https y GIFs de KLIPY.
function mediaPostPermitida(p) {
    if (!p.media_url) return false;
    if (p.tipo_media === 'gif') return urlGifPermitida(p.media_url);
    return /^https:\/\//i.test(p.media_url);
}

// --- Entrar / salir de la sección ---

// Entra al feed, o a una publicación concreta si viene del chat.
function abrirPublicaciones() {
    if (postsUnaPendiente) {
        postsFiltro = 'una';
        postsUnaId = postsUnaPendiente;
        postsUnaPendiente = null;
    } else if (postsFiltro === 'una') {
        postsFiltro = 'todas';
    }
    const avatar = document.getElementById('post-composer-avatar');
    avatar.src = avatarDe(perfilActual || {});
    avatar.onerror = () => { avatar.style.visibility = 'hidden'; };
    pintarCabeceraPosts();
    cargarPublicaciones(true);
}

// Olvida las publicaciones al cambiar de cuenta.
function reiniciarPublicaciones() {
    postsToken++;
    postsFiltro = 'todas';
    postsUnaId = null;
    postsUnaPendiente = null;
    postsUltimoId = null;
    postsCargando = false;
    postsPublicando = false;
    postAdjunto = null;
    postsCache.clear();
    cerrarPicker();
    document.getElementById('post-lista').innerHTML = '';
    document.getElementById('post-texto').value = '';
    document.getElementById('post-error').textContent = '';
    document.getElementById('post-mas').style.display = 'none';
    document.getElementById('post-publicar').disabled = false;
    document.getElementById('post-publicar').textContent = 'Publicar';
    document.getElementById('social-publicaciones').style.display = 'none';
    document.getElementById('compartir-modal').style.display = 'none';
    pintarAdjuntoPost();
    autoAjustarPost(document.getElementById('post-texto'));
    try { window.pywebview.api.descartar_imagen_publicacion(); } catch (e) { /* aún sin puente */ }
    pintarCabeceraPosts();
}

// Muestra las pestañas, o el botón volver si se ve una sola publicación.
function pintarCabeceraPosts() {
    const unica = postsFiltro === 'una';
    document.getElementById('posts-tabs').style.display = unica ? 'none' : '';
    document.getElementById('posts-volver').style.display = unica ? '' : 'none';
    document.getElementById('post-composer').style.display = unica ? 'none' : '';
    document.querySelectorAll('.posts-tab').forEach(b => b.classList.toggle('active', b.dataset.filtro === postsFiltro));
}

// Cambia entre Todas y Mías.
function cambiarFiltroPosts(filtro) {
    if (filtro === postsFiltro && filtro !== 'todas') return;
    postsFiltro = filtro;
    postsUnaId = null;
    pintarCabeceraPosts();
    cargarPublicaciones(true);
}

// Desde una publicación compartida en el chat
function irAPublicacion(id) {
    postsUnaPendiente = id;
    mostrarVista('social');
    seleccionarSeccionSocial('publicaciones');
}

// --- Cargar el feed ---

// Carga el feed; el token descarta respuestas de otra pestaña o cuenta.
async function cargarPublicaciones(reiniciar) {
    const token = ++postsToken;
    const lista = document.getElementById('post-lista');
    const mas = document.getElementById('post-mas');
    if (reiniciar) {
        postsUltimoId = null;
        lista.innerHTML = '';
        lista.appendChild(mensajeCargando());
    }
    mas.style.display = 'none';
    postsCargando = true;

    let res;
    try {
        if (postsFiltro === 'una') {
            const r = await window.pywebview.api.obtener_publicacion(postsUnaId);
            res = r && r.exito ? { exito: true, publicaciones: [r.publicacion], hay_mas: false } : r;
        } else {
            const autor = postsFiltro === 'mias' && usuarioActual ? usuarioActual.id : null;
            res = await window.pywebview.api.obtener_publicaciones(reiniciar ? null : postsUltimoId, autor);
        }
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (token !== postsToken) return;   // cambió de pestaña o de cuenta mientras cargaba
    postsCargando = false;

    if (reiniciar) lista.innerHTML = '';
    else lista.querySelectorAll('.empty-state').forEach(n => n.remove());

    if (!res || !res.exito) {
        lista.appendChild(mensajeVacio((res && res.error) || 'No se pudieron cargar las publicaciones.'));
        return;
    }
    res.publicaciones.forEach(p => lista.appendChild(crearTarjetaPost(p)));
    if (res.publicaciones.length) postsUltimoId = res.publicaciones[res.publicaciones.length - 1].id;
    if (!lista.children.length) {
        lista.appendChild(mensajeVacio(postsFiltro === 'mias'
            ? 'Todavía no publicaste nada. ¡Escribí tu primera publicación!'
            : 'Todavía no hay publicaciones. ¡Sé el primero en publicar!'));
    }
    mas.style.display = res.hay_mas ? '' : 'none';
}

// Botón Ver más.
async function cargarMasPublicaciones() {
    if (postsCargando) return;
    const mas = document.getElementById('post-mas');
    mas.disabled = true;
    await cargarPublicaciones(false);
    mas.disabled = false;
}

// --- Redactar ---

// La caja crece con el texto y actualiza el contador.
function autoAjustarPost(caja) {
    caja.style.height = 'auto';
    caja.style.height = Math.min(caja.scrollHeight, 220) + 'px';
    const largo = caja.value.length;
    const c = document.getElementById('post-contador');
    c.textContent = `${largo} / 2000`;
    c.classList.toggle('casi', largo > 1800);
}

// Vista previa de la imagen o GIF adjunto.
function pintarAdjuntoPost() {
    const cont = document.getElementById('post-adjunto');
    if (!postAdjunto) {
        cont.style.display = 'none';
        document.getElementById('post-adjunto-img').removeAttribute('src');
        return;
    }
    document.getElementById('post-adjunto-img').src = postAdjunto.vista;
    cont.style.display = '';
}

// Adjunta una imagen a la publicación.
async function elegirImagenPost() {
    document.getElementById('post-error').textContent = '';
    let res;
    try {
        res = await window.pywebview.api.seleccionar_imagen_publicacion();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!res || !res.exito) {
        if (res && res.error && res.error !== 'cancelado') document.getElementById('post-error').textContent = res.error;
        return;
    }
    postAdjunto = { tipo: 'imagen', vista: res.vista };   // una publicación lleva una imagen o un GIF
    pintarAdjuntoPost();
}

// Adjunta un GIF; reemplaza la imagen si había una.
function adjuntarGifPost(url) {
    if (!urlGifPermitida(url)) return;
    window.pywebview.api.descartar_imagen_publicacion();
    postAdjunto = { tipo: 'gif', vista: url, url };
    pintarAdjuntoPost();
    cerrarPicker();
}

// Quita lo adjunto.
function quitarAdjuntoPost() {
    window.pywebview.api.descartar_imagen_publicacion();
    postAdjunto = null;
    pintarAdjuntoPost();
}

// Panel de emojis y GIFs al escribir una publicación.
function alternarPickerPost() {
    const caja = document.getElementById('post-texto');
    abrirPickerEn(document.getElementById('post-picker-slot'), { id: 'post', caja, gif: adjuntarGifPost, stickers: false });
}

// Crea la publicación y la agrega arriba del feed.
async function publicar() {
    if (postsPublicando) return;
    const caja = document.getElementById('post-texto');
    const error = document.getElementById('post-error');
    const btn = document.getElementById('post-publicar');
    const texto = caja.value.trim();
    if (!texto && !postAdjunto) {
        error.textContent = 'Escribí algo o agregá una imagen o un GIF.';
        return;
    }
    postsPublicando = true;
    btn.disabled = true;
    btn.textContent = 'Publicando…';
    error.textContent = '';

    const token = postsToken;
    let res;
    try {
        res = await window.pywebview.api.crear_publicacion(texto, postAdjunto && postAdjunto.tipo === 'gif' ? postAdjunto.url : null);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    postsPublicando = false;
    btn.disabled = false;
    btn.textContent = 'Publicar';
    if (token !== postsToken) return;   // se cambió de cuenta mientras publicaba

    if (!res || !res.exito) {
        error.textContent = (res && res.error) || 'No se pudo publicar.';
        return;
    }
    caja.value = '';
    autoAjustarPost(caja);
    postAdjunto = null;
    pintarAdjuntoPost();
    cerrarPicker();

    const lista = document.getElementById('post-lista');
    lista.querySelectorAll('.empty-state').forEach(n => n.remove());
    lista.insertBefore(crearTarjetaPost(res.publicacion), lista.firstChild);
    avisoPost('Publicación creada');
}

// --- Tarjeta de una publicación ---

// Dibuja una publicación: autor, contenido y acciones.
function crearTarjetaPost(p) {
    postsCache.set(p.id, p);
    const tarjeta = nodo('article', 'post');
    tarjeta.dataset.id = p.id;

    // Cabecera: autor y fecha de publicación
    const cab = nodo('div', 'post-cab');
    const avatar = nodo('img', 'post-avatar');
    avatar.src = avatarDe(p);
    avatar.alt = '';
    avatar.onerror = () => { avatar.style.visibility = 'hidden'; };
    const info = nodo('div', 'post-cab-info');
    const autor = nodo('span', 'post-autor', p.username);
    const fecha = nodo('span', 'post-fecha', fechaPublicacion(p.creado_en) + (p.editado_en ? ' · editada' : ''));
    info.append(autor, fecha);
    const irAlPerfil = () => (p.mia ? abrirPerfil() : irAPerfilAmigo(p.autor_id));
    avatar.onclick = autor.onclick = irAlPerfil;
    cab.append(avatar, info);
    if (p.mia) {
        const borrar = nodo('button', 'post-borrar', [icono('trash-2')]);
        borrar.title = 'Eliminar publicación';
        borrar.onclick = () => eliminarPost(p, tarjeta);
        cab.appendChild(borrar);
    } else {
        const denunciar = nodo('button', 'post-borrar post-denunciar', [icono('flag')]);
        denunciar.title = p.tipo === 'guia' ? 'Denunciar esta guía' : 'Denunciar esta publicación';
        denunciar.setAttribute('aria-label', denunciar.title);
        denunciar.onclick = () => abrirDenuncia(p.autor_id, p.username, p);
        cab.appendChild(denunciar);
    }
    tarjeta.appendChild(cab);

    // Contenido: texto (con emojis) e imagen o GIF
    if (p.texto) {
        const t = nodo('div', 'post-texto' + (esSoloEmojis(p.texto) ? ' post-emoji' : ''), p.texto);
        tarjeta.appendChild(t);
    }
    if (mediaPostPermitida(p)) {
        const m = nodo('img', 'post-media' + (p.tipo_media === 'gif' ? ' post-gif' : ''));
        m.alt = '';
        m.loading = 'lazy';
        m.src = p.media_url;
        m.onclick = () => abrirVisor(m.src);
        m.onerror = () => { m.classList.add('rota'); m.alt = 'No se pudo cargar el contenido'; };
        tarjeta.appendChild(m);
    }

    // Acciones: cada una con su contador
    const barra = nodo('div', 'post-acciones');
    const acciones = [
        ['like', 'Me gusta', () => reaccionarPost(p, 'like', tarjeta)],
        ['dislike', 'No me gusta', () => reaccionarPost(p, 'dislike', tarjeta)],
        ['comentar', 'Comentarios', () => alternarComentarios(p, tarjeta)],
        ['compartir', 'Compartir con amigos', () => alternarCompartido(p, tarjeta)],
    ];
    acciones.forEach(([tipo, titulo, accion]) => {
        const b = nodo('button', `post-accion accion-${tipo}`);
        b.dataset.accion = tipo;
        b.title = titulo;
        b.innerHTML = ICONOS_POST[tipo];
        b.appendChild(nodo('span', 'post-cuenta', '0'));
        b.onclick = accion;
        barra.appendChild(b);
    });
    tarjeta.appendChild(barra);
    pintarAcciones(tarjeta, p);
    return tarjeta;
}

// Actualiza contadores y botones activos.
function pintarAcciones(tarjeta, p) {
    const estado = {
        like: [p.mi_like, p.likes],
        dislike: [p.mi_dislike, p.dislikes],
        comentar: [false, p.comentarios],
        compartir: [p.mi_compartido, p.compartidos],
    };
    Object.entries(estado).forEach(([tipo, [activo, cuenta]]) => {
        const b = tarjeta.querySelector(`.post-accion[data-accion="${tipo}"]`);
        if (!b) return;
        b.classList.toggle('activa', !!activo);
        b.setAttribute('aria-pressed', activo ? 'true' : 'false');
        b.querySelector('.post-cuenta').textContent = abreviarNumero(cuenta);
    });
}

// Cuando el servidor responde, se toman sus números (son los reales de toda la gente)
function aplicarPublicacion(p, nueva, tarjeta) {
    ['likes', 'dislikes', 'compartidos', 'comentarios', 'mi_like', 'mi_dislike', 'mi_compartido'].forEach(k => { p[k] = nueva[k]; });
    pintarAcciones(tarjeta, p);
}

// Quita de la pantalla una publicación que ya no existe.
function quitarTarjetaPost(p, tarjeta) {
    postsCache.delete(p.id);
    if (pickerDestino && pickerDestino.id === 'comentario-' + p.id) cerrarPicker();
    const lista = tarjeta.parentElement;   // la de Social o la de la comunidad de un juego
    tarjeta.remove();
    if (lista && !lista.children.length) lista.appendChild(mensajeVacio('No hay publicaciones para mostrar.'));
    if (p.tipo === 'guia' && comunidadJuego) volverAGuias();
}

// Pide confirmación y borra la publicación.
async function eliminarPost(p, tarjeta) {
    if (!confirm('¿Eliminar esta publicación? Se borran también sus comentarios y reacciones.')) return;
    let res;
    try {
        res = await window.pywebview.api.eliminar_publicacion(p.id);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (res && res.exito) quitarTarjetaPost(p, tarjeta);
    else avisoPost((res && res.error) || 'No se pudo eliminar la publicación.', true);
}

// --- Me gusta / No me gusta: interruptor con contador ---
// Un clic da la reacción (el ícono se rellena y el contador sube); otro clic la quita
// (se vacía y baja). Like y dislike se excluyen, como en YouTube.

// Actualiza al instante y deshace el cambio si el servidor falla.
async function reaccionarPost(p, tipo, tarjeta) {
    if (p._ocupado) return;
    p._ocupado = true;
    const antes = { mi_like: p.mi_like, mi_dislike: p.mi_dislike, likes: p.likes, dislikes: p.dislikes };
    const [miCampo, cuenta] = tipo === 'like' ? ['mi_like', 'likes'] : ['mi_dislike', 'dislikes'];
    const [opCampo, opCuenta] = tipo === 'like' ? ['mi_dislike', 'dislikes'] : ['mi_like', 'likes'];
    if (p[miCampo]) {
        p[miCampo] = false;
        p[cuenta] = Math.max(0, p[cuenta] - 1);
    } else {
        p[miCampo] = true;
        p[cuenta]++;
        if (p[opCampo]) { p[opCampo] = false; p[opCuenta] = Math.max(0, p[opCuenta] - 1); }
    }
    pintarAcciones(tarjeta, p);   // se ve al instante; el servidor confirma enseguida

    let res;
    try {
        res = await window.pywebview.api.alternar_reaccion(p.id, tipo);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (res && res.exito) {
        aplicarPublicacion(p, res.publicacion, tarjeta);
    } else if (res && res.no_existe) {
        avisoPost(res.error, true);
        quitarTarjetaPost(p, tarjeta);
    } else {
        Object.assign(p, antes);
        pintarAcciones(tarjeta, p);
        avisoPost((res && res.error) || 'No se pudo registrar tu reacción.', true);
    }
    p._ocupado = false;
}

// --- Compartir con amigos ---

let compartirActual = null;   // { p, tarjeta }

// Abre el selector de amigos, o quita tu compartido si ya estaba.
async function alternarCompartido(p, tarjeta) {
    if (!p.mi_compartido) {
        abrirCompartir(p, tarjeta);
        return;
    }
    // Ya lo compartiste: un segundo clic quita tu "compartido" (los mensajes ya enviados quedan en el chat)
    if (p._ocupado) return;
    p._ocupado = true;
    const antes = { mi_compartido: p.mi_compartido, compartidos: p.compartidos };
    p.mi_compartido = false;
    p.compartidos = Math.max(0, p.compartidos - 1);
    pintarAcciones(tarjeta, p);

    let res;
    try {
        res = await window.pywebview.api.quitar_compartido(p.id);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (res && res.exito) {
        aplicarPublicacion(p, res.publicacion, tarjeta);
    } else {
        Object.assign(p, antes);
        pintarAcciones(tarjeta, p);
        avisoPost((res && res.error) || 'No se pudo quitar el compartido.', true);
    }
    p._ocupado = false;
}

// Muestra tus amigos para elegir con quién compartir.
async function abrirCompartir(p, tarjeta) {
    compartirActual = { p, tarjeta };
    const lista = document.getElementById('compartir-lista');
    document.getElementById('compartir-msg').textContent = '';
    document.getElementById('compartir-enviar').disabled = true;
    lista.innerHTML = '';
    lista.appendChild(mensajeCargando('Cargando tus amigos…'));
    document.getElementById('compartir-modal').style.display = 'flex';

    let res;
    try {
        res = await window.pywebview.api.obtener_social();
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!compartirActual || compartirActual.p !== p) return;   // se cerró mientras cargaba
    lista.innerHTML = '';
    if (!res || !res.exito) {
        lista.appendChild(mensajeVacio((res && res.error) || 'No se pudieron cargar tus amigos.'));
        return;
    }
    if (!res.amigos.length) {
        lista.appendChild(mensajeVacio('Todavía no tenés amigos agregados. Buscalos en la sección Amigos.'));
        return;
    }
    res.amigos.forEach(a => {
        const fila = nodo('label', 'compartir-fila');
        const img = nodo('img');
        img.src = avatarDe(a);
        img.alt = '';
        img.onerror = () => { img.style.visibility = 'hidden'; };
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.value = a.user_id;
        chk.onchange = () => {
            document.getElementById('compartir-enviar').disabled = !lista.querySelector('input:checked');
        };
        fila.append(img, nodo('span', '', a.username), chk);
        lista.appendChild(fila);
    });
}

// Cierra esa ventana.
function cerrarCompartir() {
    compartirActual = null;
    document.getElementById('compartir-modal').style.display = 'none';
}

// Envía la publicación a los amigos elegidos.
async function confirmarCompartir() {
    if (!compartirActual) return;
    const { p, tarjeta } = compartirActual;
    const ids = [...document.querySelectorAll('#compartir-lista input:checked')].map(i => i.value);
    if (!ids.length) return;
    const btn = document.getElementById('compartir-enviar');
    const msg = document.getElementById('compartir-msg');
    btn.disabled = true;
    msg.textContent = 'Enviando…';

    let res;
    try {
        res = await window.pywebview.api.compartir_publicacion(p.id, ids);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    if (!res || !res.exito) {
        msg.textContent = (res && res.error) || 'No se pudo compartir la publicación.';
        btn.disabled = false;
        if (res && res.no_existe) { cerrarCompartir(); quitarTarjetaPost(p, tarjeta); }
        return;
    }
    cerrarCompartir();
    aplicarPublicacion(p, res.publicacion, tarjeta);
    let texto = res.enviados === 1 ? 'Enviada a 1 amigo' : `Enviada a ${res.enviados} amigos`;
    if (res.fallidos) texto += ` (${res.fallidos} no se pudo enviar)`;
    avisoPost(texto);
    cargarConversaciones();   // el chat de esos amigos ya tiene el mensaje
}

// --- Comentarios ---

// Abre o cierra los comentarios de una publicación.
async function alternarComentarios(p, tarjeta) {
    let cont = tarjeta.querySelector('.post-comentarios');
    if (cont) {
        if (pickerDestino && pickerDestino.id === 'comentario-' + p.id) cerrarPicker();
        cont.remove();
        return;
    }
    cont = nodo('div', 'post-comentarios');
    const lista = nodo('div', 'post-comentarios-lista');
    lista.appendChild(mensajeCargando('Cargando comentarios…'));
    const slot = nodo('div');

    const fila = nodo('div', 'post-comentar-fila');
    const input = nodo('input', 'post-comentar-input');
    input.type = 'text';
    input.maxLength = 500;
    input.placeholder = 'Escribí un comentario…';
    input.autocomplete = 'off';
    const btnEmoji = nodo('button', 'chat-icono', [icono('smile')]);
    btnEmoji.title = 'Emojis';
    btnEmoji.onclick = () => abrirPickerEn(slot, { id: 'comentario-' + p.id, caja: input, gif: null, stickers: false });
    const enviar = nodo('button', 'btn-primary-sm', 'Comentar');
    const mandar = async () => {
        const texto = input.value.trim();
        if (!texto || enviar.disabled) return;
        enviar.disabled = true;
        let res;
        try {
            res = await window.pywebview.api.comentar_publicacion(p.id, texto);
        } catch (e) {
            res = { exito: false, error: String(e) };
        }
        enviar.disabled = false;
        if (res && res.exito) {
            input.value = '';
            lista.querySelectorAll('.empty-state').forEach(n => n.remove());
            lista.appendChild(filaComentario(res.comentario, p, tarjeta, lista));
            aplicarPublicacion(p, res.publicacion, tarjeta);
        } else if (res && res.no_existe) {
            avisoPost(res.error, true);
            quitarTarjetaPost(p, tarjeta);
        } else {
            avisoPost((res && res.error) || 'No se pudo comentar.', true);
        }
        input.focus();
    };
    enviar.onclick = mandar;
    input.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); mandar(); } };
    fila.append(input, btnEmoji, enviar);

    cont.append(lista, slot, fila);
    tarjeta.appendChild(cont);
    input.focus();

    let res;
    try {
        res = await window.pywebview.api.obtener_comentarios(p.id);
    } catch (e) {
        res = { exito: false, error: String(e) };
    }
    lista.innerHTML = '';
    if (!res || !res.exito) {
        lista.appendChild(mensajeVacio((res && res.error) || 'No se pudieron cargar los comentarios.'));
        return;
    }
    if (!res.comentarios.length) lista.appendChild(mensajeVacio('Todavía no hay comentarios. ¡Escribí el primero!'));
    res.comentarios.forEach(c => lista.appendChild(filaComentario(c, p, tarjeta, lista)));
}

// Dibuja un comentario, con botón de borrar si corresponde.
function filaComentario(c, p, tarjeta, lista) {
    const fila = nodo('div', 'comentario');
    const img = nodo('img');
    img.src = avatarDe(c);
    img.alt = '';
    img.onerror = () => { img.style.visibility = 'hidden'; };
    const irAlPerfil = () => (c.mio ? abrirPerfil() : irAPerfilAmigo(c.autor_id));
    img.onclick = irAlPerfil;

    const cuerpo = nodo('div', 'comentario-cuerpo');
    const cab = nodo('div', 'comentario-cab');
    const nombre = nodo('strong', '', c.username);
    nombre.onclick = irAlPerfil;
    cab.append(nombre, nodo('small', '', fechaPublicacion(c.creado_en)));
    if (c.mio || p.mia) {   // tus comentarios, y los que te hicieron en tus publicaciones
        const borrar = nodo('button', 'comentario-borrar', [icono('trash-2')]);
        borrar.title = 'Eliminar comentario';
        borrar.onclick = async () => {
            borrar.disabled = true;
            let res;
            try {
                res = await window.pywebview.api.eliminar_comentario(c.id, p.id);
            } catch (e) {
                res = { exito: false, error: String(e) };
            }
            if (res && res.exito) {
                fila.remove();
                aplicarPublicacion(p, res.publicacion, tarjeta);
                if (!lista.children.length) lista.appendChild(mensajeVacio('Todavía no hay comentarios. ¡Escribí el primero!'));
            } else {
                borrar.disabled = false;
                avisoPost((res && res.error) || 'No se pudo eliminar el comentario.', true);
            }
        };
        cab.appendChild(borrar);
    }
    const texto = nodo('div', 'comentario-texto', c.texto);
    cuerpo.append(cab, texto);
    fila.append(img, cuerpo);
    return fila;
}

// --- Publicación compartida dentro del chat ---

// Tarjeta de una publicación compartida dentro del chat.
function crearTarjetaCompartida(contenido) {
    const id = parseInt(contenido, 10);
    const caja = nodo('div', 'chat-post');
    caja.appendChild(nodo('div', 'chat-post-titulo', [icono('newspaper'), ' PUBLICACIÓN']));
    const cuerpo = nodo('div', 'chat-post-cuerpo', 'Cargando…');
    caja.appendChild(cuerpo);
    if (!id) {
        cuerpo.textContent = 'Publicación no válida.';
        return caja;
    }

    const pintar = p => {
        cuerpo.innerHTML = '';
        if (!p) {
            cuerpo.textContent = 'Esta publicación ya no está disponible.';
            return;
        }
        caja.onclick = () => irAPublicacion(id);
        cuerpo.appendChild(nodo('div', 'chat-post-autor', p.username));
        if (p.texto) cuerpo.appendChild(nodo('div', 'chat-post-texto', p.texto.length > 140 ? p.texto.slice(0, 140) + '…' : p.texto));
        if (p.media_url) cuerpo.appendChild(nodo('div', 'chat-post-media', p.tipo_media === 'gif' ? [icono('film'), ' GIF'] : [icono('image'), ' Imagen']));
    };

    if (postsCache.has(id)) {
        pintar(postsCache.get(id));
    } else {
        window.pywebview.api.obtener_publicacion(id).then(res => {
            if (res && res.exito) {
                postsCache.set(id, res.publicacion);
                pintar(res.publicacion);
            } else if (res && res.no_existe) {
                postsCache.set(id, null);
                pintar(null);
            } else {
                cuerpo.textContent = 'No se pudo cargar la publicación.';
            }
        }).catch(() => { cuerpo.textContent = 'No se pudo cargar la publicación.'; });
    }
    return caja;
}

// ============================================================================
// AMIGOS: botones de acción por amigo y menú desplegable (▾)
//   💬 Mensaje · 📞 Llamada de voz · ▾ (Quitar, Bloquear, Denunciar)
// ============================================================================

// Botón redondo de amigo; se desactiva mientras se procesa.
function botonIcono(nombre, titulo, accion) {
    const b = document.createElement('button');
    b.className = 'amigo-icono';
    b.appendChild(icono(nombre));
    b.title = titulo;
    b.setAttribute('aria-label', titulo);
    b.onclick = async ev => {
        ev.stopPropagation();
        b.disabled = true;   // evita dobles clics mientras se procesa
        try { await accion(); } finally { b.disabled = false; }
    };
    return b;
}

let amigoMenuAbierto = null;   // { menu, boton }

// Cierra el menú ▾ abierto.
function cerrarMenuAmigo() {
    if (!amigoMenuAbierto) return;
    amigoMenuAbierto.menu.remove();
    amigoMenuAbierto.boton.classList.remove('abierto');
    amigoMenuAbierto = null;
}

// Opción del menú ▾.
function itemMenuAmigo(texto, clase, accion) {
    const it = document.createElement('button');
    it.className = 'amigo-menu-item' + (clase ? ' ' + clase : '');
    it.textContent = texto;
    it.onclick = ev => {
        ev.stopPropagation();
        cerrarMenuAmigo();
        accion();
    };
    return it;
}

// Flechita ▾ que despliega las opciones del amigo
function menuAmigo(u) {
    const flecha = document.createElement('button');
    flecha.className = 'amigo-icono amigo-flecha';
    flecha.appendChild(icono('chevron-down'));
    flecha.title = 'Más opciones';
    flecha.setAttribute('aria-label', 'Más opciones');
    flecha.onclick = ev => {
        ev.stopPropagation();
        if (amigoMenuAbierto && amigoMenuAbierto.boton === flecha) { cerrarMenuAmigo(); return; }
        cerrarMenuAmigo();

        const menu = document.createElement('div');
        menu.className = 'amigo-menu';
        if (u.friendship_id) menu.appendChild(itemMenuAmigo('Quitar de amigos', '', () => quitarAmistad(u.friendship_id, u.username)));
        menu.append(
            itemMenuAmigo('Bloquear', '', () => bloquearUsuario(u.user_id, u.username)),
            itemMenuAmigo('Denunciar', 'peligro', () => abrirDenuncia(u.user_id, u.username)),
        );
        document.body.appendChild(menu);

        // Posición fija junto a la flecha (así no lo recorta ningún contenedor con scroll)
        const r = flecha.getBoundingClientRect();
        const ancho = menu.offsetWidth, alto = menu.offsetHeight;
        const izquierda = Math.max(8, Math.min(r.right - ancho, window.innerWidth - ancho - 8));
        const abajo = r.bottom + 6 + alto <= window.innerHeight;
        menu.style.left = izquierda + 'px';
        menu.style.top = (abajo ? r.bottom + 6 : r.top - 6 - alto) + 'px';

        flecha.classList.add('abierto');
        amigoMenuAbierto = { menu, boton: flecha };
    };
    return flecha;
}

// Cualquier clic fuera, Escape o desplazarse cierra el menú
document.addEventListener('click', cerrarMenuAmigo);
document.addEventListener('keydown', ev => { if (ev.key === 'Escape') cerrarMenuAmigo(); });
window.addEventListener('blur', cerrarMenuAmigo);
document.addEventListener('scroll', cerrarMenuAmigo, true);

// ============================================================================
// GRUPOS: el creador invita y quita; cada persona acepta y puede salir.
// En el chat, un grupo es una conversación más con id 'grupo:<id>' (ver nucleo/grupos_cloud.py).
// ============================================================================

const GRUPO_MAX_PERSONAS = 20;   // mismo valor en invitar_a_grupo (supabase/cambios.sql)
let grupoMiembrosChat = null;    // grupo abierto en la ventana de miembros
let grupoExcluidos = new Set();  // quienes ya están en ese grupo: no se ofrecen para invitar

// Lista de amigos con casillas, para crear un grupo o invitar. Muestra solo los que no están en 'excluir'.
async function pintarAmigosElegibles(lista, excluir = new Set()) {
    lista.replaceChildren(mensajeCargando('Cargando tus amigos…'));
    let res;
    try { res = await window.pywebview.api.obtener_social(); } catch (e) { res = null; }
    lista.innerHTML = '';
    if (!res || !res.exito) { lista.appendChild(mensajeVacio('No se pudieron cargar tus amigos.')); return; }
    const amigos = res.amigos.filter(a => !excluir.has(a.user_id));
    if (!amigos.length) { lista.appendChild(mensajeVacio('No tenés más amigos para invitar.')); return; }
    amigos.forEach(a => {
        const fila = nodo('label', 'compartir-fila');
        const img = nodo('img');
        img.src = avatarDe(a);
        img.alt = '';
        img.onerror = () => { img.style.visibility = 'hidden'; };
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.value = a.user_id;
        fila.append(img, nodo('span', '', a.username), chk);
        lista.appendChild(fila);
    });
}

// Ids marcados en una de esas listas.
function amigosMarcados(lista) {
    return Array.from(lista.querySelectorAll('input:checked')).map(c => c.value);
}

// Dibuja las invitaciones y los grupos arriba de la lista de amigos.
function pintarGrupos(cont, res) {
    if (!res || !res.exito) {
        cont.appendChild(mensajeVacio((res && res.error) || 'No se pudieron cargar tus grupos.'));
        return;
    }
    if (res.invitaciones.length) {
        cont.appendChild(tituloBloque('Invitaciones a grupos', res.invitaciones.length));
        res.invitaciones.forEach(g => {
            cont.appendChild(filaUsuario({ username: g.nombre }, `${g.creador} te invitó`, false, [
                boton('Unirme', 'btn-primary-sm', () => responderInvitacionGrupo(g.id, true)),
                boton('Rechazar', 'btn-secondary-sm', () => responderInvitacionGrupo(g.id, false)),
            ]));
        });
    }
    const titulo = tituloBloque('Grupos', res.grupos.length);
    titulo.appendChild(boton([icono('plus'), ' Crear grupo'], 'btn-secondary-sm social-block-accion', abrirCrearGrupo));
    cont.appendChild(titulo);
    if (!res.grupos.length) cont.appendChild(mensajeVacio('Creá un grupo para chatear y llamar a varios amigos a la vez.'));
    res.grupos.forEach(g => {
        cont.appendChild(marcarNoLeidos(filaUsuario({ username: g.nombre }, g.soy_creador ? 'Lo administrás vos' : `Creado por ${g.creador}`, false, [
            conNoLeidos(botonIcono('message-circle', 'Abrir el chat del grupo', () => irAlChat(g.chat_id)), g.no_leidos),
            botonIcono('phone', 'Llamar al grupo', () => llamarGrupo(g.chat_id, g.nombre)),
            botonIcono('video', 'Videollamada con el grupo', () => llamarGrupo(g.chat_id, g.nombre, true)),
            botonIcono('users', 'Ver miembros', () => abrirMiembrosGrupo(g.chat_id)),
        ]), g.no_leidos));
    });
}

// Número de mensajes sin leer sobre el botón de mensaje de un amigo o grupo.
function conNoLeidos(boton, n) {
    if (n > 0) {
        boton.appendChild(nodo('span', 'insignia-boton', n > 99 ? '99+' : String(n)));
        boton.title += ` (${n} sin leer)`;
        boton.setAttribute('aria-label', boton.title);
    }
    return boton;
}

// La fila de quien te escribió queda marcada, así se ve de dónde viene el aviso de Social.
function marcarNoLeidos(fila, n) {
    if (n > 0) fila.classList.add('con-no-leidos');
    return fila;
}

// Acepta o rechaza una invitación.
async function responderInvitacionGrupo(grupoId, aceptar) {
    let res;
    try { res = await window.pywebview.api.responder_invitacion_grupo(grupoId, aceptar); } catch (e) { res = null; }
    if (!res || !res.exito) alert((res && res.error) || 'No se pudo responder la invitación.');
    await cargarSocial();
}

// Abre la ventana para crear un grupo.
function abrirCrearGrupo() {
    document.getElementById('grupo-nombre').value = '';
    document.getElementById('grupo-msg').textContent = '';
    document.getElementById('grupo-crear-modal').style.display = 'flex';
    document.getElementById('grupo-nombre').focus();
    pintarAmigosElegibles(document.getElementById('grupo-amigos'));
}

// Cierra esa ventana.
function cerrarCrearGrupo() {
    document.getElementById('grupo-crear-modal').style.display = 'none';
}

// Crea el grupo: los amigos elegidos reciben una invitación.
async function confirmarCrearGrupo() {
    const nombre = document.getElementById('grupo-nombre').value.trim();
    const msg = document.getElementById('grupo-msg');
    const elegidos = amigosMarcados(document.getElementById('grupo-amigos'));
    if (!nombre) { msg.textContent = 'Escribí un nombre para el grupo.'; return; }
    if (elegidos.length + 1 > GRUPO_MAX_PERSONAS) { msg.textContent = `Un grupo admite hasta ${GRUPO_MAX_PERSONAS} personas.`; return; }
    const btn = document.getElementById('grupo-crear');
    btn.disabled = true;
    let res;
    try { res = await window.pywebview.api.crear_grupo(nombre, elegidos); } catch (e) { res = null; }
    btn.disabled = false;
    if (!res || !res.exito) { msg.textContent = (res && res.error) || 'No se pudo crear el grupo.'; return; }
    cerrarCrearGrupo();
    await cargarSocial();
}

// Abre la ventana de miembros de un grupo.
function abrirMiembrosGrupo(chatId) {
    grupoMiembrosChat = chatId;
    document.getElementById('grupo-miembros-msg').textContent = '';
    document.getElementById('grupo-invitar-panel').style.display = 'none';
    document.getElementById('grupo-miembros-modal').style.display = 'flex';
    return cargarMiembrosGrupo();
}

// Cierra esa ventana.
function cerrarMiembrosGrupo() {
    grupoMiembrosChat = null;
    document.getElementById('grupo-miembros-modal').style.display = 'none';
}

// Dibuja los miembros; cada acción aparece solo para quien puede hacerla.
async function cargarMiembrosGrupo() {
    const chatId = grupoMiembrosChat;
    const lista = document.getElementById('grupo-miembros-lista');
    if (!lista.children.length) lista.appendChild(mensajeCargando());
    let res;
    try { res = await window.pywebview.api.obtener_miembros_grupo(chatId); } catch (e) { res = null; }
    if (grupoMiembrosChat !== chatId) return;
    lista.innerHTML = '';
    if (!res || !res.exito) {
        lista.appendChild(mensajeVacio((res && res.error) || 'No se pudieron cargar los miembros.'));
        return;
    }
    document.getElementById('grupo-miembros-titulo').textContent = res.nombre;
    document.getElementById('grupo-invitar-abrir').style.display = res.soy_creador ? '' : 'none';
    res.miembros.forEach(m => {
        const sub = [m.es_creador ? 'Administra el grupo' : '', m.estado === 'invitado' ? 'Invitación pendiente' : '',
                     m.llave === 'cambio' ? 'Su llave cambió' : '', m.llave === 'sin_llave' ? 'Sin mensajes privados activos' : '']
            .filter(Boolean).join(' · ');
        const acciones = [];
        if (!m.soy_yo) {
            if (m.estado === 'miembro') acciones.push(botonIcono('lock', 'Código de seguridad', () => abrirCodigoDe(m.user_id, m.username)));
            if (res.soy_creador) acciones.push(boton('Quitar', 'btn-secondary-sm', () => quitarDeGrupo(chatId, m)));
            acciones.push(boton('Bloquear', 'btn-secondary-sm', () => bloquearDesdeGrupo(m)));
            acciones.push(boton('Denunciar', 'btn-secondary-sm', async () => abrirDenuncia(m.user_id, m.username)));
        }
        lista.appendChild(filaUsuario({ username: m.username + (m.soy_yo ? ' (vos)' : ''), avatar_url: m.avatar_url }, sub, false, acciones));
    });
    grupoExcluidos = new Set(res.miembros.map(m => m.user_id));
}

// Muestra los amigos que todavía no están en el grupo.
function abrirInvitarAGrupo() {
    document.getElementById('grupo-invitar-panel').style.display = '';
    pintarAmigosElegibles(document.getElementById('grupo-invitar-lista'), grupoExcluidos);
}

// Envía las invitaciones.
async function confirmarInvitarAGrupo() {
    const msg = document.getElementById('grupo-miembros-msg');
    const elegidos = amigosMarcados(document.getElementById('grupo-invitar-lista'));
    if (!elegidos.length) { document.getElementById('grupo-invitar-panel').style.display = 'none'; return; }
    let res;
    try { res = await window.pywebview.api.invitar_a_grupo(grupoMiembrosChat, elegidos); } catch (e) { res = null; }
    if (!res || !res.exito) { msg.textContent = (res && res.error) || 'No se pudo invitar.'; return; }
    msg.textContent = elegidos.length === 1 ? 'Invitación enviada.' : 'Invitaciones enviadas.';
    document.getElementById('grupo-invitar-panel').style.display = 'none';
    await cargarMiembrosGrupo();
}

// El creador saca a alguien del grupo.
async function quitarDeGrupo(chatId, m) {
    if (!confirm(`¿Quitar a ${m.username} del grupo? Dejará de ver sus mensajes.`)) return;
    let res;
    try { res = await window.pywebview.api.quitar_de_grupo(chatId, m.user_id); } catch (e) { res = null; }
    if (!res || !res.exito) { document.getElementById('grupo-miembros-msg').textContent = (res && res.error) || 'No se pudo quitar.'; return; }
    await cargarMiembrosGrupo();
}

// Bloquea a un miembro y actualiza la lista.
async function bloquearDesdeGrupo(m) {
    if (await bloquearUsuario(m.user_id, m.username)) await cargarMiembrosGrupo();
}

// Sale del grupo. Si administrás, el mando pasa al miembro más antiguo.
async function salirDelGrupo() {
    const chatId = grupoMiembrosChat;
    if (!chatId || !confirm('¿Salir de este grupo? Ya no vas a ver sus mensajes.')) return;
    let res;
    try { res = await window.pywebview.api.salir_de_grupo(chatId); } catch (e) { res = null; }
    if (!res || !res.exito) { document.getElementById('grupo-miembros-msg').textContent = (res && res.error) || 'No se pudo salir del grupo.'; return; }
    cerrarMiembrosGrupo();
    if (chatAmigo && chatAmigo.user_id === chatId) {
        chatAmigo = null;
        document.getElementById('chat-activo').style.display = 'none';
        document.getElementById('chat-vacio').style.display = '';
    }
    if (socialSeccion === 'chat') cargarConversaciones(); else await cargarSocial();
}

// Pide el estado de la llave de una persona.
async function consultarSeguridad(id, nombre) {
    let res = null;
    try { res = await window.pywebview.api.llaves_amigo_estado(id); } catch (e) { /* se queda con lo que había */ }
    if (res && res.exito) chatSeguridad = { ...res, id, nombre };
    return res && res.exito;
}

// Abre el código de seguridad de cualquier miembro, aunque no tenga un chat 1 a 1.
async function abrirCodigoDe(id, nombre) {
    if (!await consultarSeguridad(id, nombre)) return;
    document.getElementById('seguridad-msg').textContent = '';
    pintarCodigoSeguridad();
    document.getElementById('seguridad-modal').style.display = 'flex';
}

// Avisa en el chat si la llave de alguien cambió: no recibe mensajes hasta aceptarla.
async function grupoRevisarLlaves() {
    const chatId = chatAmigo.user_id;
    let res = null;
    try { res = await window.pywebview.api.obtener_miembros_grupo(chatId); } catch (e) { /* se reintenta al abrir el chat */ }
    if (!chatAmigo || chatAmigo.user_id !== chatId || !res || !res.exito) return;
    const cambio = res.miembros.find(m => m.llave === 'cambio');
    document.getElementById('chat-llave-aviso').style.display = cambio ? 'flex' : 'none';
    if (!cambio) return;
    await consultarSeguridad(cambio.user_id, cambio.username);
    document.getElementById('chat-llave-texto').textContent =
        `La llave de ${cambio.username} cambió. Puede ser porque cambió su frase, o alguien podría estar haciéndose pasar por esa persona. No recibe tus mensajes hasta que la aceptes.`;
}

// ============================================================================
// NOTICIAS: avisos oficiales y titulares de sitios de gaming retro
// ============================================================================

let noticiasToken = 0;

// Tarjeta de un aviso oficial o de una nota de otro sitio.
// En la cuadrícula, las notas sin imagen llevan un recuadro con el ícono para que todas las tarjetas tengan la misma forma.
function tarjetaNoticia(titulo, texto, meta, enlace, imagen) {
    const tarjeta = nodo('article', 'noticia' + (enlace ? '' : ' noticia-aviso'));
    const sinImagen = () => nodo('div', 'noticia-imagen noticia-sin-imagen', [icono('newspaper')]);
    if (imagen) {
        const img = nodo('img', 'noticia-imagen');
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.onerror = () => (enlace ? img.replaceWith(sinImagen()) : img.remove());
        img.src = imagen;
        tarjeta.appendChild(img);
    } else if (enlace) {
        tarjeta.appendChild(sinImagen());
    }
    const cuerpo = nodo('div', 'noticia-cuerpo');
    cuerpo.append(nodo('h3', '', [icono(enlace ? 'newspaper' : 'pin'), ' ' + titulo]));
    if (texto) cuerpo.appendChild(nodo('p', 'noticia-texto', texto));
    const pie = nodo('div', 'noticia-pie');
    pie.appendChild(nodo('small', '', meta));
    if (enlace) pie.appendChild(boton(['Leer más ', icono('external-link')], 'btn-secondary-sm', async () => abrirEnlace(enlace)));
    cuerpo.appendChild(pie);
    tarjeta.appendChild(cuerpo);
    return tarjeta;
}

// Trae y dibuja las noticias; "forzar" pide titulares nuevos a los sitios.
async function cargarNoticias(forzar = false) {
    const lista = document.getElementById('noticias-lista');
    const token = ++noticiasToken;
    if (forzar || !lista.children.length) lista.replaceChildren(mensajeCargando());
    let res;
    try { res = await window.pywebview.api.obtener_noticias(forzar); } catch (e) { res = null; }
    if (token !== noticiasToken) return;   // llegó una respuesta más nueva o se cambió de cuenta
    lista.innerHTML = '';
    if (!res || !res.exito || (!res.avisos.length && !res.noticias.length)) {
        lista.appendChild(mensajeVacio('No se pudieron cargar las noticias. Revisá tu conexión y probá de nuevo.'));
        return;
    }
    res.avisos.forEach(a => lista.appendChild(tarjetaNoticia(a.titulo, a.texto, `Aviso oficial · ${formatearFecha(a.creado_en)}`, null, a.imagen)));
    res.noticias.forEach(n => {
        const meta = [n.fuente, formatearFecha(n.fecha)].filter(Boolean).join(' · ');
        lista.appendChild(tarjetaNoticia(n.titulo, n.resumen, meta, n.enlace, n.imagen));
    });
}

// ============================================================================
// CATÁLOGO: tienda para descubrir juegos. Solo enlaza a la página original de los juegos gratis.
// ============================================================================

const CATALOGO_PLATAFORMAS_GRATIS = { GB: 'Game Boy', GBC: 'Game Boy Color', GBA: 'Game Boy Advance', NES: 'NES',
    'itch-homebrew': 'itch.io: Homebrew', 'itch-gb': 'itch.io: GB Studio', 'itch-nes': 'itch.io: NES', 'itch-snes': 'itch.io: Super Nintendo' };
let catalogoListo = false;       // la portada es de la cuenta actual: se vuelve a pedir al cambiar de cuenta
let catalogoPagina = 1;
let catalogoToken = 0;
let catalogoBusquedaTimer = null;
let catalogoAnterior = 'inicio'; // panel al que vuelve "← Volver" desde una ficha

// Muestra uno de los paneles del catálogo.
function panelCatalogo(nombre) {
    ['inicio', 'lista', 'ficha'].forEach(p => {
        document.getElementById('catalogo-' + p).style.display = p === nombre ? '' : 'none';
    });
    const vista = document.getElementById('view-catalogo');
    if (nombre === 'ficha') vista.scrollTop = 0;
}

// Tarjeta de juego; si la carátula no carga, queda el emoji.
function tarjetaTienda(titulo, detalle, portada, accion) {
    const card = nodo('button', 'game-card tienda-card');
    card.type = 'button';
    const caja = nodo('div', 'game-cover-wrapper');
    const emoji = nodo('div', 'game-cover-fallback', [icono('gamepad-2')]);
    if (portada) {
        const img = nodo('img');
        img.alt = '';
        img.loading = 'lazy';
        img.onerror = () => img.replaceWith(emoji);
        img.src = portada;
        caja.appendChild(img);
    } else {
        caja.appendChild(emoji);
    }
    const info = nodo('div', 'game-info');
    const h3 = nodo('h3', '', titulo);
    h3.title = titulo;
    info.append(h3, nodo('p', 'tienda-detalle', detalle));
    card.append(caja, info);
    card.onclick = accion;
    return card;
}

// Casi todas las consolas empiezan con el nombre de su empresa; estas no.
const EMPRESA_CONSOLA = { '3do': 'Panasonic', apf1000: 'APF', colecovision: 'Coleco', fds: 'Nintendo', intellivision: 'Mattel',
    snes: 'Nintendo', pcengine: 'NEC', vectrex: 'GCE' };
const EMPRESAS_PRIMERO = ['Nintendo', 'Sega', 'Sony', 'Microsoft', 'NEC', 'SNK', 'Atari', 'Bandai'];
// Empresa de la consola (Nintendo, Sega, Sony...)
const empresaDeConsola = c => EMPRESA_CONSOLA[c.identificativo] || c.nombre.split(' ')[0];
// Posición de la empresa en la lista; las conocidas van primero
const ordenEmpresa = e => (EMPRESAS_PRIMERO.indexOf(e) + 1) || EMPRESAS_PRIMERO.length + 1;

// Entra al catálogo; la primera vez arma las secciones y la portada.
async function abrirCatalogo() {
    if (catalogoListo) return;
    catalogoListo = true;
    const sel = document.getElementById('catalogo-consola');
    sel.innerHTML = '';
    sel.add(new Option('Inicio', ''));
    sel.add(new Option('Juegos gratis', 'gratis'));
    let consolas = [];
    try { consolas = await window.pywebview.api.obtener_consolas_catalogo(); } catch (e) { /* queda Inicio y Juegos gratis */ }
    const grupos = {};
    (consolas || []).forEach(c => (grupos[empresaDeConsola(c)] ??= []).push(c));
    const orden = Object.keys(grupos).sort((a, b) => ordenEmpresa(a) - ordenEmpresa(b) || a.localeCompare(b));
    orden.forEach(empresa => {
        const grupo = document.createElement('optgroup');
        grupo.label = empresa;
        grupos[empresa].sort((a, b) => a.nombre.localeCompare(b.nombre)).forEach(c => grupo.appendChild(new Option(c.nombre, c.identificativo)));
        sel.appendChild(grupo);
    });
    cambiarSeccionCatalogo();
}

// Cambia entre la portada, los juegos gratis y una consola.
function cambiarSeccionCatalogo() {
    const seccion = document.getElementById('catalogo-consola').value;
    const esConsola = seccion !== '' && seccion !== 'gratis';
    document.getElementById('catalogo-filtro-busqueda').style.display = esConsola ? '' : 'none';
    document.getElementById('catalogo-busqueda').value = '';
    const genero = document.getElementById('catalogo-genero');
    genero.innerHTML = '';
    if (seccion === 'gratis') {
        Object.entries(CATALOGO_PLATAFORMAS_GRATIS).forEach(([v, n]) => genero.add(new Option(n, v)));
        document.getElementById('catalogo-genero-titulo').textContent = 'Consola o tienda';
    } else {
        genero.add(new Option('Todos los géneros', ''));
        document.getElementById('catalogo-genero-titulo').textContent = 'Filtrar por género';
    }
    genero.disabled = false;
    catalogoAnterior = seccion ? 'lista' : 'inicio';
    if (seccion) cargarListaCatalogo(true);
    else cargarInicioCatalogo();
}

// Salta a una consola desde la portada.
function irAConsolaCatalogo(valor) {
    document.getElementById('catalogo-consola').value = valor;
    cambiarSeccionCatalogo();
}

// Sección con título y una fila que se desplaza con flechas, como los carruseles de Steam.
function seccionCatalogo(titulo, tarjetas, accionVerTodo) {
    const sec = nodo('section', 'tienda-seccion');
    const cab = nodo('div', 'tienda-seccion-cab');
    cab.appendChild(nodo('h3', '', titulo));
    if (accionVerTodo) cab.appendChild(boton('Ver todos', 'btn-steam-sec', async () => accionVerTodo()));
    const fila = nodo('div', 'steam-carrusel');
    tarjetas.forEach(t => fila.appendChild(t));
    const flecha = (texto, sentido) => {
        const b = nodo('button', 'steam-flecha', texto);
        b.type = 'button';
        b.setAttribute('aria-label', sentido < 0 ? 'Anteriores' : 'Siguientes');
        b.onclick = () => fila.scrollBy({ left: sentido * fila.clientWidth * 0.9, behavior: 'smooth' });
        return b;
    };
    const marco = nodo('div', 'steam-carrusel-marco');
    marco.append(flecha('‹', -1), fila, flecha('›', 1));
    sec.append(cab, marco);
    return sec;
}

// Destacados: imagen grande, miniaturas al costado y puntos para pasar de uno a otro.
function destacadosCatalogo(juegos) {
    const sec = nodo('section', 'tienda-seccion');
    sec.appendChild(nodo('h3', 'steam-seccion-titulo', 'Destacados y recomendados'));
    const marco = nodo('div', 'steam-carrusel-marco');
    const tarjeta = nodo('div', 'steam-destacado');
    const puntos = nodo('div', 'steam-puntos');
    let actual = 0;
    const mostrar = i => {
        actual = (i + juegos.length) % juegos.length;
        const j = juegos[actual];
        const grande = nodo('img', 'steam-destacado-img');
        grande.alt = '';
        grande.src = j.capturas[0] || j.portada;
        const lado = nodo('div', 'steam-destacado-lado');
        const minis = nodo('div', 'steam-destacado-minis');
        j.capturas.slice(0, 4).forEach(src => {
            const m = nodo('img');
            m.alt = '';
            m.onerror = () => m.remove();
            m.onmouseenter = () => { grande.src = src; };
            m.src = src;
            minis.appendChild(m);
        });
        lado.append(nodo('h4', '', j.titulo), minis, nodo('p', 'steam-destacado-sub', plataformaGratis(j)), nodo('span', 'steam-precio', 'Gratis'));
        tarjeta.replaceChildren(grande, lado);
        tarjeta.onclick = () => abrirFichaGratis(j);
        tarjeta.setAttribute('aria-label', j.titulo);
        puntos.querySelectorAll('button').forEach((p, k) => p.classList.toggle('activo', k === actual));
    };
    juegos.forEach((j, k) => {
        const p = nodo('button');
        p.type = 'button';
        p.setAttribute('aria-label', `Destacado ${k + 1}: ${j.titulo}`);
        p.onclick = () => mostrar(k);
        puntos.appendChild(p);
    });
    const flecha = (texto, sentido) => {
        const b = nodo('button', 'steam-flecha', texto);
        b.type = 'button';
        b.setAttribute('aria-label', sentido < 0 ? 'Destacado anterior' : 'Destacado siguiente');
        b.onclick = () => mostrar(actual + sentido);
        return b;
    };
    tarjeta.tabIndex = 0;
    tarjeta.onkeydown = ev => { if (ev.key === 'Enter') tarjeta.click(); };
    marco.append(flecha('‹', -1), tarjeta, flecha('›', 1));
    sec.append(marco, puntos);
    mostrar(0);
    // Pasa solo cada 7 s, salvo con el mouse encima o si el sistema pide menos movimiento
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const reloj = setInterval(() => {
            if (!sec.isConnected) return clearInterval(reloj);
            if (!sec.matches(':hover') && sec.offsetParent) mostrar(actual + 1);
        }, 7000);
    }
    return sec;
}

// Fila de resultados como la búsqueda de Steam: carátula, título, fecha, etiquetas y precio.
function filaTienda(titulo, portada, fecha, etiquetas, precio, accion) {
    const fila = nodo('button', 'steam-fila');
    fila.type = 'button';
    const caja = nodo('div', 'steam-fila-img');
    if (portada) {
        const img = nodo('img');
        img.alt = '';
        img.loading = 'lazy';
        img.onerror = () => img.remove();
        img.src = portada;
        caja.appendChild(img);
    }
    const info = nodo('div', 'steam-fila-info');
    info.appendChild(nodo('span', 'steam-fila-titulo', titulo));
    const tags = nodo('div', 'steam-fila-etiquetas');
    etiquetas.filter(Boolean).slice(0, 4).forEach(t => tags.appendChild(nodo('span', 'steam-etiqueta', t)));
    info.appendChild(tags);
    fila.append(caja, info, nodo('span', 'steam-fila-fecha', fecha || ''), nodo('span', precio ? 'steam-precio' : 'steam-fila-precio', precio || ''));
    fila.onclick = accion;
    return fila;
}

// El Catálogo usa los tres puntos en lugar del cubo.
function cargandoCatalogo(texto) {
    const cargador = mensajeCargando(texto);
    const puntos = nodo('div', 'cargador-puntos');
    puntos.setAttribute('aria-hidden', 'true');
    cargador.firstChild.replaceWith(puntos);
    return cargador;
}

// Portada de la tienda: gratis, amigos y consolas.
async function cargarInicioCatalogo() {
    const cont = document.getElementById('catalogo-inicio');
    panelCatalogo('inicio');
    const token = ++catalogoToken;
    cont.replaceChildren(cargandoCatalogo('Cargando el catálogo…'));
    let res;
    try { res = await window.pywebview.api.catalogo_inicio(); } catch (e) { res = null; }
    if (token !== catalogoToken) return;
    cont.innerHTML = '';
    const destacados = [...((res && res.gratis) || []), ...((res && res.itch) || [])].filter(j => j.capturas && j.capturas.length).slice(0, 8);
    if (destacados.length) cont.appendChild(destacadosCatalogo(destacados));
    if (res && res.gratis && res.gratis.length) {
        cont.appendChild(seccionCatalogo([icono('gift'), ' Juegos gratis recién agregados'], res.gratis.map(tarjetaGratis), () => irAConsolaCatalogo('gratis')));
    }
    if (res && res.itch && res.itch.length) {
        cont.appendChild(seccionCatalogo([icono('joystick'), ' Homebrew gratis en itch.io'], res.itch.map(tarjetaGratis), () => irAConsolaCatalogo('gratis')));
    }
    if (res && res.amigos && res.amigos.length) {
        cont.appendChild(seccionCatalogo([icono('users'), ' Lo que juegan tus amigos'], res.amigos.map(j => tarjetaTienda(
            j.titulo, `${j.consola} · ${j.amigos} ${j.amigos === 1 ? 'amigo' : 'amigos'}`, j.portada,
            () => abrirFichaCatalogo(j.identificativo, j.titulo)))));
    }
    const sel = document.getElementById('catalogo-consola');
    const consolas = nodo('section', 'tienda-seccion');
    consolas.appendChild(nodo('h3', 'steam-seccion-titulo', 'Explorar por consola'));
    sel.querySelectorAll('optgroup').forEach((grupo, i) => {
        consolas.appendChild(nodo('h4', 'steam-empresa', grupo.label));
        const chips = nodo('div', 'steam-categorias');
        Array.from(grupo.children).forEach(o => {
            const tile = boton(o.textContent, 'steam-categoria', async () => irAConsolaCatalogo(o.value));
            tile.style.setProperty('--tono', (i * 47) % 360);   // un color por empresa, como las categorías de Steam
            chips.appendChild(tile);
        });
        consolas.appendChild(chips);
    });
    cont.appendChild(consolas);
}

// Espera a que dejes de escribir antes de buscar.
function buscarCatalogoConRetraso() {
    clearTimeout(catalogoBusquedaTimer);
    catalogoBusquedaTimer = setTimeout(() => cargarListaCatalogo(true), 350);
}

// Ver más: siguiente página.
function cargarMasCatalogo() {
    catalogoPagina++;
    cargarListaCatalogo(false);
}

// Trae una página de la consola o de los juegos gratis. "reiniciar" vuelve a la primera.
async function cargarListaCatalogo(reiniciar) {
    const seccion = document.getElementById('catalogo-consola').value;
    const grilla = document.getElementById('catalogo-grilla');
    const mas = document.getElementById('catalogo-mas');
    const total = document.getElementById('catalogo-total');
    const genero = document.getElementById('catalogo-genero');
    panelCatalogo('lista');
    mas.style.display = 'none';
    if (reiniciar) {
        catalogoPagina = 1;
        total.textContent = '';
        // La primera vez se bajan los datos de la consola y puede tardar
        grilla.replaceChildren(cargandoCatalogo('Cargando los juegos…'));
    }
    const token = ++catalogoToken;
    const pagina = catalogoPagina;
    let res;
    try {
        res = seccion === 'gratis'
            ? await window.pywebview.api.catalogo_gratis(genero.value, pagina)
            : await window.pywebview.api.catalogo_listar(seccion, document.getElementById('catalogo-busqueda').value, genero.value, pagina);
    } catch (e) { res = null; }
    if (token !== catalogoToken) return;
    if (reiniciar) grilla.innerHTML = '';
    if (!res || !res.exito) {
        grilla.appendChild(mensajeVacio((res && res.error) || 'No se pudo cargar el catálogo.'));
        return;
    }
    if (seccion !== 'gratis' && res.generos && genero.options.length === 1) {
        res.generos.forEach(g => genero.add(new Option(g, g)));
        // Las consolas de disco (PS1, Saturn...) no tienen géneros en libretro-database
        if (!res.generos.length) genero.options[0].textContent = 'Sin géneros para esta consola';
        genero.disabled = !res.generos.length;
    }
    if (seccion === 'gratis') {
        total.textContent = 'Juegos creados por la comunidad, gratis. Se consiguen en su página original.';
        res.juegos.forEach(j => grilla.appendChild(filaTienda(j.titulo, j.portada, j.fecha, [plataformaGratis(j), ...(j.generos || [])],
            'Gratis', () => abrirFichaGratis(j))));
    } else {
        total.textContent = `${res.total} ${res.total === 1 ? 'resultado' : 'resultados'}`;
        res.juegos.forEach(j => grilla.appendChild(filaTienda(j.titulo, j.portada, j.anio, [...generosDe(j.genero), j.desarrollador], '',
            () => abrirFichaCatalogo(seccion, j.titulo))));
    }
    if (!res.juegos.length && reiniciar) grilla.appendChild(mensajeVacio('No se encontraron juegos.'));
    mas.style.display = res.hay_mas ? '' : 'none';
}

// Igual que generos_de en catalogo.py: "Board /Card, Shogi" son tres géneros.
const generosDe = texto => (texto || '').split(/[,/]/).map(g => g.trim()).filter(Boolean);

// Nombre visible de la plataforma de un juego gratis
function plataformaGratis(j) {
    return j.plataforma === 'itch' ? 'itch.io' : (CATALOGO_PLATAFORMAS_GRATIS[j.plataforma] || j.plataforma);
}

// Tarjeta de un juego gratis.
function tarjetaGratis(j) {
    return tarjetaTienda(j.titulo, `${plataformaGratis(j)} · Gratis`, j.portada, () => abrirFichaGratis(j));
}

// Ficha estilo Steam: título, visor de imágenes con carátula y datos al lado, barra de acciones y dos columnas.
function armarFicha(titulo, portada, corta, datos, etiquetas, botones, imagenes) {
    const cont = document.getElementById('catalogo-ficha');
    const volver = catalogoAnterior;
    cont.replaceChildren(boton([icono('arrow-left'), ' Volver'], 'btn-back', async () => panelCatalogo(volver)), nodo('h1', 'steam-titulo', titulo));

    const medios = nodo('div', 'steam-medios');
    medios.style.display = 'none';   // aparece con la primera imagen que cargue
    const visor = nodo('img', 'steam-visor');
    visor.alt = '';
    visor.onclick = () => abrirVisor(visor.src);
    const leyenda = nodo('p', 'steam-leyenda');
    const miniaturas = nodo('div', 'steam-miniaturas');
    medios.append(visor, leyenda, miniaturas);

    const lateral = nodo('aside', 'steam-lateral');
    if (portada) {
        const img = nodo('img', 'steam-portada');
        img.alt = '';
        img.onerror = () => img.remove();
        img.src = portada;
        lateral.appendChild(img);
    }
    if (corta) lateral.appendChild(nodo('p', 'steam-corta', corta.length > 300 ? corta.slice(0, 300).replace(/\s+\S*$/, '') + '…' : corta));
    const tabla = nodo('div', 'steam-datos');
    datos.filter(d => d[1]).forEach(([e, v]) => tabla.appendChild(datoFicha(e, v)));
    lateral.appendChild(tabla);
    if (etiquetas.length) {
        const caja = nodo('div', 'steam-etiquetas');
        etiquetas.forEach(t => caja.appendChild(nodo('span', 'steam-etiqueta', t)));
        lateral.appendChild(caja);
    }
    const arriba = nodo('div', 'steam-arriba');
    arriba.append(medios, lateral);

    const compra = nodo('div', 'steam-compra');
    const acciones = nodo('div', 'steam-acciones');
    botones.forEach(b => acciones.appendChild(b));
    const msg = nodo('p', 'settings-msg');
    msg.id = 'catalogo-ficha-msg';
    msg.setAttribute('role', 'status');
    compra.append(nodo('h2', '', titulo), acciones, msg);

    const principal = nodo('div', 'steam-principal');
    const columna = nodo('div', 'steam-columna');
    const cuerpo = nodo('div', 'steam-cuerpo');
    cuerpo.append(principal, columna);
    cont.append(arriba, compra, cuerpo);
    const galeria = { medios, visor, leyenda, miniaturas };
    agregarImagenes(galeria, imagenes);
    return { principal, columna, tabla, galeria };
}

// Fila de dato de la ficha: etiqueta y valor
function datoFicha(etiqueta, valor) {
    const fila = nodo('div', 'steam-dato');
    fila.append(nodo('span', '', etiqueta), nodo('strong', '', valor));
    return fila;
}

// Tarjeta con título dentro de la ficha
function tarjetaFicha(destino, titulo) {
    const tarjeta = nodo('div', 'detail-card');
    tarjeta.appendChild(nodo('h3', '', titulo));
    destino.appendChild(tarjeta);
    return tarjeta;
}

// Miniaturas debajo del visor. Solo aparecen las que cargan; la primera que carga va al visor.
function agregarImagenes({ medios, visor, leyenda, miniaturas }, imagenes) {
    (imagenes || []).forEach(({ src, etiqueta }) => {
        const mini = nodo('button', 'steam-mini');
        mini.type = 'button';
        mini.title = etiqueta;
        mini.setAttribute('aria-label', 'Ver ' + etiqueta);
        mini.style.display = 'none';
        const img = nodo('img');
        img.alt = '';
        const elegir = () => {
            visor.src = img.src;
            visor.alt = etiqueta;
            leyenda.textContent = etiqueta;
            miniaturas.querySelectorAll('.activa').forEach(m => m.classList.remove('activa'));
            mini.classList.add('activa');
        };
        img.onload = () => {
            mini.style.display = '';
            medios.style.display = '';
            if (!visor.getAttribute('src')) elegir();
        };
        img.onerror = () => mini.remove();
        mini.onclick = elegir;
        img.src = src;
        mini.appendChild(img);
        miniaturas.appendChild(mini);
    });
}

// "★ 4.5 · 3 opiniones", o '' si no hay ninguna.
function resumenOpiniones(opiniones) {
    if (!opiniones || !opiniones.length) return '';
    const puntuadas = opiniones.filter(o => o.puntuacion > 0);
    const promedio = puntuadas.reduce((suma, o) => suma + o.puntuacion, 0) / (puntuadas.length || 1);
    return `${puntuadas.length ? `★ ${promedio.toFixed(1)} · ` : ''}${opiniones.length} ${opiniones.length === 1 ? 'opinión' : 'opiniones'}`;
}

// Ficha de un juego clásico.
async function abrirFichaCatalogo(identificativo, titulo) {
    const cont = document.getElementById('catalogo-ficha');
    catalogoAnterior = document.getElementById('catalogo-lista').style.display !== 'none' ? 'lista' : 'inicio';
    panelCatalogo('ficha');
    cont.replaceChildren(cargandoCatalogo('Cargando la ficha…'));
    const token = ++catalogoToken;
    let res;
    try { res = await window.pywebview.api.catalogo_ficha(identificativo, titulo); } catch (e) { res = null; }
    if (token !== catalogoToken) return;
    if (!res || !res.exito) {
        const volver = catalogoAnterior;
        cont.replaceChildren(boton([icono('arrow-left'), ' Volver'], 'btn-back', async () => panelCatalogo(volver)),
            mensajeVacio((res && res.error) || 'No se pudo abrir la ficha.'));
        return;
    }
    const j = res.juego;
    const botonBiblioteca = () => {
        if (j.id_biblioteca) {
            return boton([icono('play'), ' Ver en mi biblioteca'], 'btn-steam', async () => {
                mostrarVista('biblioteca');
                await abrirDetalle({ id: j.id_biblioteca });
            });
        }
        const b = boton('+ Agregar a la biblioteca', 'btn-steam', async () => {
            const msg = document.getElementById('catalogo-ficha-msg');
            let r;
            try { r = await window.pywebview.api.catalogo_agregar_biblioteca(identificativo, j.titulo); } catch (e) { r = null; }
            if (r && r.exito) {
                j.id_biblioteca = r.id;
                b.replaceWith(botonBiblioteca());
                mensajeOk(msg, 'Agregado a tu biblioteca. Cuando lo juegues vas a elegir el archivo del juego en tu PC.');
                filtrarCatalogo();
            } else {
                msg.textContent = (r && r.error) || 'No se pudo agregar.';
            }
        });
        return b;
    };
    const resena = () => resumenOpiniones(j.opiniones) || 'Sin opiniones todavía';
    const ficha = armarFicha(j.titulo, j.portada, j.descripcion && j.descripcion.texto,
        [['Reseñas', resena()], ['Lanzamiento', j.anio], ['Desarrollador', j.desarrollador], ['Editor', j.editor], ['Consola', j.consola]],
        generosDe(j.genero),
        [botonBiblioteca(), boton([icono('star'), ' Agregar a deseados'], 'btn-steam-sec', () => agregarDeseadoCatalogo(j)),
         boton([icono('users'), ' Comunidad'], 'btn-steam-sec', async () => abrirComunidad({ identificativo, titulo: j.titulo, consola: j.consola }))],
        j.imagenes);

    if (j.descripcion) {
        const texto = tarjetaFicha(ficha.principal, 'Acerca de este juego');
        texto.append(nodo('p', 'tienda-texto', j.descripcion.texto),
            boton(['Texto de Wikipedia (CC BY-SA) ', icono('external-link')], 'btn-secondary-sm', async () => abrirEnlace(j.descripcion.enlace)));
    }
    const listaOpiniones = nodo('div');
    const recargarOpiniones = async () => {
        try { j.opiniones = await window.pywebview.api.catalogo_opiniones(identificativo, j.titulo); } catch (e) { return; }
        pintarOpiniones(listaOpiniones, j.opiniones, j.titulo);
        const fila = ficha.tabla.querySelector('.steam-dato strong');
        if (fila) fila.textContent = resena();
    };
    formularioOpinion(tarjetaFicha(ficha.principal, 'Tu opinión'), j, identificativo, recargarOpiniones);
    tarjetaFicha(ficha.principal, [icono('message-circle'), ' Opiniones']).appendChild(listaOpiniones);
    pintarOpiniones(listaOpiniones, j.opiniones, j.titulo);

    const logros = nodo('div');
    logros.replaceChildren(cargandoCatalogo('Cargando logros…'));
    tarjetaFicha(ficha.columna, [icono('trophy'), ' Logros']).appendChild(logros);
    window.pywebview.api.catalogo_logros(identificativo, j.titulo)
        .catch(e => ({ exito: false, motivo: 'error', error: String(e) }))
        .then(r => {
            if (token !== catalogoToken) return;   // ya se abrió otra pantalla del catálogo
            pintarLogros(logros, r);
            if (r && r.exito) {
                ficha.tabla.appendChild(datoFicha('Logros', `${r.total} (${r.puntos_total} pts)`));
                agregarImagenes(ficha.galeria, r.imagenes);
            }
        });
    [[[icono('users'), ' Amigos que lo jugaron'], j.jugaron, 'Ninguno de tus amigos jugó este juego todavía.'],
     [[icono('star'), ' En su lista de deseados'], j.deseado, 'Ninguno de tus amigos lo tiene en su lista de deseados.']].forEach(([t, lista, vacio]) => {
        const el = nodo('div');
        tarjetaFicha(ficha.columna, t).appendChild(el);
        pintarAmigos(el, lista, vacio);
    });
}

// Estrellas, texto y a quién se le muestra. Sirve sin tener el juego en la biblioteca.
function formularioOpinion(cont, j, identificativo, alGuardar) {
    const mia = (j.opiniones || []).find(o => o.mia);
    let puntos = mia ? mia.puntuacion : 0;
    const estrellas = nodo('div', 'opinion-estrellas');
    const pintar = () => estrellas.querySelectorAll('button').forEach((s, i) => s.classList.toggle('on', i < puntos));
    for (let v = 1; v <= 5; v++) {
        const s = nodo('button', '', '★');
        s.type = 'button';
        s.setAttribute('aria-label', `${v} de 5`);
        s.onclick = () => { puntos = puntos === v ? 0 : v; pintar(); };
        estrellas.appendChild(s);
    }
    const texto = nodo('textarea');
    texto.placeholder = '¿Qué te pareció este juego?';
    texto.maxLength = 2000;
    texto.value = mia ? mia.texto : '';
    const alcance = nodo('select', 'settings-input');
    [['todos', 'Todo el mundo'], ['amigos', 'Mis amigos'], ['privada', 'Solo yo']].forEach(([v, n]) => alcance.add(new Option(n, v)));
    alcance.value = (mia && mia.alcance) || 'todos';
    const etiqueta = nodo('label', 'opinion-visible', 'Quién puede verla:');
    etiqueta.appendChild(alcance);
    const msg = nodo('span', 'settings-msg');
    msg.setAttribute('role', 'status');
    const guardar = boton('Guardar opinión', 'btn-primary-sm', async () => {
        let r;
        try {
            r = await window.pywebview.api.catalogo_guardar_opinion(identificativo, j.titulo, puntos, texto.value,
                alcance.value !== 'privada', alcance.value === 'todos');
        } catch (e) { r = null; }
        if (r && r.exito) mensajeOk(msg, 'Opinión guardada'); else msg.textContent = (r && r.error) || 'No se pudo guardar.';
        if (r && r.exito) await alGuardar();
    });
    cont.append(estrellas, texto, etiqueta, guardar, msg);
    pintar();
}

// Agrega el juego de la ficha a la lista de deseados.
async function agregarDeseadoCatalogo(j) {
    const msg = document.getElementById('catalogo-ficha-msg');
    let res;
    try { res = await window.pywebview.api.agregar_deseado(j.identificativo, j.titulo); } catch (e) { res = null; }
    if (res && res.exito) mensajeOk(msg, `"${j.titulo}" agregado a tu lista.`); else msg.textContent = (res && res.error) || 'No se pudo agregar.';
}

// Ficha de un juego gratis: la descarga se hace en su página original.
function abrirFichaGratis(j) {
    catalogoAnterior = document.getElementById('catalogo-lista').style.display !== 'none' ? 'lista' : 'inicio';
    const botones = [boton([icono('gift'), ' Conseguir gratis ', icono('external-link')], 'btn-steam', async () => abrirEnlace(j.enlace))];
    if (j.itch) botones.push(boton(['Ver en itch.io ', icono('external-link')], 'btn-steam-sec', async () => abrirEnlace(j.itch)));
    const esItch = j.plataforma === 'itch';
    const ficha = armarFicha(j.titulo, j.portada, j.descripcion,
        [['Precio', 'Gratis'], [esItch ? 'Tienda' : 'Consola', plataformaGratis(j)], ['Desarrollador', j.desarrollador], ['Fecha', j.fecha], ['Licencia', j.licencia]],
        j.generos || [], botones, (j.capturas || []).map(src => ({ src, etiqueta: 'Captura' })));
    if (j.descripcion) tarjetaFicha(ficha.principal, 'Acerca de este juego').appendChild(nodo('p', 'tienda-texto', j.descripcion));
    panelCatalogo('ficha');
}



// ============================================================================
// AVISOS DE LOGROS: Python los manda con mostrarLogro() mientras jugás
// ============================================================================

const DURACION_AVISO_LOGRO = 4000;

// Devuelve si se mostró en la app. Si estás en el juego, Python lo muestra encima del juego.
function mostrarLogro(l) {
    if (!document.hasFocus()) return false;
    let cont = document.getElementById('avisos-logros');
    if (!cont) {
        cont = nodo('div', 'avisos-logros');
        cont.id = 'avisos-logros';
        cont.setAttribute('aria-live', 'polite');
        document.body.appendChild(cont);
    }
    const aviso = nodo('button', 'aviso-logro');
    aviso.type = 'button';
    aviso.title = l.descripcion || '';
    const imagen = nodo('div', 'aviso-logro-imagen', [icono('trophy')]);
    if (l.badge_url) {
        const img = nodo('img');
        img.alt = '';
        img.onload = () => imagen.replaceChildren(img);
        img.src = l.badge_url;
    }
    const texto = nodo('div', 'aviso-logro-texto');
    texto.append(nodo('small', '', l.hardcore ? [icono('flame'), ' Logro desbloqueado (hardcore)'] : 'Logro desbloqueado'),
        nodo('strong', '', l.titulo), nodo('span', '', l.juego));
    aviso.append(imagen, texto, nodo('span', 'aviso-logro-puntos', `+${l.puntos} pts`));
    const cerrar = () => {
        aviso.classList.add('saliendo');
        setTimeout(() => aviso.remove(), 300);
    };
    aviso.onclick = cerrar;
    cont.appendChild(aviso);
    setTimeout(cerrar, DURACION_AVISO_LOGRO);
    return true;
}

// Muestra un aviso de logro de prueba
async function probarAvisoLogro(sobreElJuego = false) {
    try {
        const logro = await window.pywebview.api.probar_aviso_logro(sobreElJuego);
        if (logro) mostrarLogro(logro);
    } catch (e) { /* sin aviso */ }
}


// ============================================================================
// COMUNIDAD DE UN JUEGO: publicaciones, guías y jugadores
// ============================================================================

let comunidadJuego = null;          // { identificativo, titulo, consola }
let comunidadVolverA = 'biblioteca';
let comunidadToken = 0;
const comunidadUltimo = { post: null, guia: null };

// Abre la comunidad del juego que se está viendo
async function abrirComunidadDesdeDetalle() {
    const j = juegoDetalleActual;
    if (j) abrirComunidad({ identificativo: j.identificativo, titulo: j.titulo, consola: j.consola });
}

// Abre la comunidad de un juego y recuerda desde dónde se entró
function abrirComunidad(j) {
    comunidadVolverA = vistaActual === 'comunidad' ? comunidadVolverA : vistaActual;
    comunidadJuego = j;
    comunidadToken++;
    document.getElementById('comunidad-titulo').textContent = j.titulo;
    document.getElementById('comunidad-consola').textContent = j.consola || '';
    document.getElementById('comunidad-numeros').innerHTML = '';
    const portada = document.getElementById('comunidad-portada');
    const fondo = document.getElementById('comunidad-fondo');
    portada.replaceChildren(icono('gamepad-2'));
    fondo.style.backgroundImage = 'none';
    solicitarPortada(j.identificativo, j.titulo).then(info => {
        if (!info || comunidadJuego !== j) return;
        const img = nodo('img');
        img.alt = '';
        img.src = info.url;
        portada.replaceChildren(img);
        fondo.style.backgroundImage = `url("${info.url}")`;
    });
    ['comunidad-texto', 'guia-titulo', 'guia-texto'].forEach(id => { document.getElementById(id).value = ''; });
    quitarImagenComunidad();
    guiaEditando = null;   // una edición a medias de otra comunidad no se retoma
    cerrarFormularioGuia();
    mostrarVista('comunidad', false);
    // La comunidad no tiene botón arriba: queda marcada la sección desde la que entraste
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === comunidadVolverA));
    document.getElementById('view-comunidad').scrollTop = 0;
    pestanaComunidad('publicaciones');
    cargarResumenComunidad();
}

// Vuelve a la pantalla anterior a la comunidad
function cerrarComunidad() {
    mostrarVista(comunidadVolverA || 'biblioteca', false);
}

// Cambia de pestaña en la comunidad
function pestanaComunidad(tab) {
    document.querySelectorAll('.comunidad-pestana').forEach(b => {
        b.classList.toggle('activa', b.dataset.tab === tab);
        b.setAttribute('aria-selected', b.dataset.tab === tab);
    });
    ['publicaciones', 'guias', 'jugadores'].forEach(t => {
        document.getElementById('comunidad-tab-' + t).style.display = t === tab ? '' : 'none';
    });
    if (tab === 'publicaciones') cargarComunidad('post', true);
    if (tab === 'guias') { volverAGuias(); cargarComunidad('guia', true); }
}

// Carga los números y jugadores de la comunidad
async function cargarResumenComunidad() {
    const j = comunidadJuego;
    let r;
    try { r = await window.pywebview.api.comunidad_resumen(j.identificativo, j.titulo); } catch (e) { r = null; }
    if (comunidadJuego !== j || !r || !r.exito) return;
    const numeros = document.getElementById('comunidad-numeros');
    numeros.innerHTML = '';
    [['gamepad-2', r.jugadores, r.jugadores === 1 ? 'jugador' : 'jugadores'], ['message-circle', r.publicaciones, r.publicaciones === 1 ? 'publicación' : 'publicaciones'],
     ['newspaper', r.guias, r.guias === 1 ? 'guía' : 'guías']].forEach(([i, n, texto]) => {
        numeros.appendChild(nodo('span', 'comunidad-numero', [icono(i), ` ${n} ${texto}`]));
    });
    document.getElementById('comunidad-total-jugadores').textContent = r.jugadores
        ? `${r.jugadores} ${r.jugadores === 1 ? 'persona lo jugó' : 'personas lo jugaron'} desde RetroEmulator.`
        : 'Todavía nadie lo jugó desde RetroEmulator.';
    pintarAmigos(document.getElementById('comunidad-amigos'), r.amigos, 'Ninguno de tus amigos lo jugó todavía.');
}

// Publicaciones o guías del juego; "reiniciar" vuelve a la primera página.
async function cargarComunidad(tipo, reiniciar) {
    const j = comunidadJuego;
    const lista = document.getElementById(tipo === 'post' ? 'comunidad-posts' : 'comunidad-guias-lista');
    const mas = document.getElementById(tipo === 'post' ? 'comunidad-posts-mas' : 'comunidad-guias-mas');
    const token = comunidadToken;
    if (reiniciar) {
        comunidadUltimo[tipo] = null;
        lista.replaceChildren(mensajeCargando());
    }
    mas.style.display = 'none';
    let res;
    try { res = await window.pywebview.api.comunidad_publicaciones(j.identificativo, j.titulo, tipo, comunidadUltimo[tipo]); } catch (e) { res = null; }
    if (token !== comunidadToken || comunidadJuego !== j) return;
    if (reiniciar) lista.innerHTML = '';
    if (!res || !res.exito) {
        lista.appendChild(mensajeVacio((res && res.error) || 'No se pudo cargar la comunidad.'));
        return;
    }
    if (reiniciar && !res.publicaciones.length) {
        lista.appendChild(mensajeVacio(tipo === 'post' ? 'Todavía no hay publicaciones. ¡Sé el primero!' : 'Todavía no hay guías de este juego.'));
    }
    res.publicaciones.forEach(p => lista.appendChild(tipo === 'post' ? crearTarjetaPost(p) : tarjetaGuia(p)));
    if (res.publicaciones.length) comunidadUltimo[tipo] = res.publicaciones[res.publicaciones.length - 1].id;
    mas.style.display = res.hay_mas ? '' : 'none';
}

// Elige una imagen para la publicación
async function elegirImagenComunidad() {
    let r;
    try { r = await window.pywebview.api.seleccionar_imagen_comunidad(); } catch (e) { r = null; }
    if (!r || !r.exito) {
        if (r && r.error && r.error !== 'cancelado') avisoPost(r.error, true);
        return;
    }
    const adjunto = document.getElementById('comunidad-adjunto');
    const img = nodo('img');
    img.alt = r.nombre;
    img.src = r.vista;
    const quitar = nodo('button', 'post-adjunto-quitar', [icono('x')]);
    quitar.title = 'Quitar';
    quitar.onclick = quitarImagenComunidad;
    adjunto.replaceChildren(img, quitar);
    adjunto.style.display = '';
}

// Quita la imagen elegida
function quitarImagenComunidad() {
    const adjunto = document.getElementById('comunidad-adjunto');
    adjunto.innerHTML = '';
    adjunto.style.display = 'none';
    window.pywebview.api.descartar_imagen_comunidad().catch(() => {});
}

// Publica el texto (y la imagen) en la comunidad
async function publicarEnComunidad() {
    const j = comunidadJuego;
    const caja = document.getElementById('comunidad-texto');
    let r;
    try { r = await window.pywebview.api.crear_publicacion_juego(j.identificativo, j.titulo, caja.value); } catch (e) { r = null; }
    if (!r || !r.exito) { avisoPost((r && r.error) || 'No se pudo publicar.', true); return; }
    caja.value = '';
    quitarImagenComunidad();
    const lista = document.getElementById('comunidad-posts');
    lista.querySelectorAll('.empty-state').forEach(n => n.remove());
    lista.prepend(crearTarjetaPost(r.publicacion));
    cargarResumenComunidad();
}

// --- Guías ---

// Tarjeta de la lista: título, autor, fecha, reacciones y la primera imagen.
function tarjetaGuia(p) {
    postsCache.set(p.id, p);
    const tarjeta = nodo('button', 'guia-tarjeta');
    tarjeta.type = 'button';
    const miniatura = nodo('div', 'guia-miniatura', [icono('newspaper')]);
    if (p.imagenes && p.imagenes[0]) {
        const img = nodo('img');
        img.alt = '';
        img.loading = 'lazy';
        img.onload = () => miniatura.replaceChildren(img);
        img.src = p.imagenes[0];
    }
    const info = nodo('div', 'guia-info');
    info.append(nodo('strong', '', p.titulo), nodo('small', '', `${p.username} · ${fechaPublicacion(p.creado_en)}`),
        nodo('span', 'guia-cuentas', `${p.likes} me gusta · ${p.comentarios} ${p.comentarios === 1 ? 'comentario' : 'comentarios'}`));
    tarjeta.append(miniatura, info);
    tarjeta.onclick = () => abrirGuia(p);
    return tarjeta;
}

// Lector: la misma tarjeta de una publicación (reacciones, comentarios, compartir), con el texto con formato y las imágenes.
function abrirGuia(p) {
    const lector = document.getElementById('guia-lector');
    const tarjeta = crearTarjetaPost(p);
    tarjeta.classList.add('guia-completa');
    const texto = tarjeta.querySelector('.post-texto');
    const contenido = contenidoGuia(p.texto);
    if (texto) texto.replaceWith(contenido); else tarjeta.querySelector('.post-cab').after(contenido);
    tarjeta.querySelector('.post-cab').after(nodo('h2', 'guia-titulo', p.titulo));
    if (p.imagenes && p.imagenes.length) {
        const galeria = nodo('div', 'guia-galeria');
        p.imagenes.forEach(src => {
            const img = nodo('img');
            img.alt = '';
            img.loading = 'lazy';
            img.src = src;
            img.onclick = () => abrirVisor(src);
            galeria.appendChild(img);
        });
        contenido.after(galeria);
    }
    const arriba = nodo('div', 'guia-lector-arriba');
    arriba.appendChild(boton([icono('arrow-left'), ' Todas las guías'], 'btn-back', async () => volverAGuias()));
    if (p.mia) arriba.appendChild(boton([icono('pencil'), ' Editar'], 'btn-secondary-sm', async () => abrirFormularioGuia(p)));
    lector.replaceChildren(arriba, tarjeta);
    document.getElementById('guias-inicio').style.display = 'none';
    lector.style.display = '';
    document.getElementById('view-comunidad').scrollTop = 0;
}

// Sale del lector y vuelve a la lista de guías
function volverAGuias() {
    document.getElementById('guia-lector').style.display = 'none';
    document.getElementById('guias-inicio').style.display = '';
}

// Formato simple: "## " subtítulo, "- " o "* " lista, "1. " lista numerada, **negrita**. Siempre como texto, nunca como HTML.
function contenidoGuia(texto) {
    const cont = nodo('div', 'guia-contenido');
    let lista = null, parrafo = [];
    const enLinea = linea => linea.split(/(\*\*[^*]+\*\*)/).filter(Boolean)
        .map(parte => /^\*\*[^*]+\*\*$/.test(parte) ? nodo('strong', '', parte.slice(2, -2)) : parte);
    const cerrarParrafo = () => {
        if (parrafo.length) cont.appendChild(nodo('p', '', parrafo.flatMap((l, i) => i ? ['\n', ...enLinea(l)] : enLinea(l))));
        parrafo = [];
    };
    (texto || '').split('\n').forEach(linea => {
        const sub = linea.match(/^#{1,3}\s+(.*)/);
        const punto = linea.match(/^\s*[-*]\s+(.*)/);
        const numero = linea.match(/^\s*\d+[.)]\s+(.*)/);
        if (punto || numero) {
            cerrarParrafo();
            const tipoLista = punto ? 'ul' : 'ol';
            if (!lista || lista.tagName.toLowerCase() !== tipoLista) {
                lista = nodo(tipoLista);
                cont.appendChild(lista);
            }
            lista.appendChild(nodo('li', '', enLinea((punto || numero)[1])));
            return;
        }
        lista = null;
        if (sub) { cerrarParrafo(); cont.appendChild(nodo('h3', '', enLinea(sub[1]))); return; }
        if (!linea.trim()) { cerrarParrafo(); return; }
        parrafo.push(linea);
    });
    cerrarParrafo();
    return cont;
}

let guiaEditando = null;   // la guía que se está editando, o null si es una nueva

// Sin argumento, una guía nueva; con una guía propia, la edita (título y texto: las imágenes no cambian).
function abrirFormularioGuia(guia = null) {
    guiaEditando = guia;
    document.getElementById('guias-inicio').style.display = 'none';
    document.getElementById('guia-lector').style.display = 'none';
    document.getElementById('guia-form').style.display = '';
    document.getElementById('guia-msg').textContent = '';
    document.getElementById('guia-form-titulo').replaceChildren(icono('pencil'), guia ? ' Editar guía' : ' Nueva guía');
    document.getElementById('guia-publicar').textContent = guia ? 'Guardar cambios' : 'Publicar guía';
    document.getElementById('guia-imagenes-zona').style.display = guia ? 'none' : '';
    document.getElementById('guia-boton-imagenes').style.display = guia ? 'none' : '';
    if (guia) {
        document.getElementById('guia-titulo').value = guia.titulo;
        document.getElementById('guia-texto').value = guia.texto;
    }
    document.getElementById('guia-titulo').focus();
}

// Cierra el formulario de guía sin publicar
function cerrarFormularioGuia() {
    if (guiaEditando) {   // al cancelar una edición se vuelve a leer la guía
        const guia = guiaEditando;
        guiaEditando = null;
        document.getElementById('guia-form').style.display = 'none';
        document.getElementById('guia-titulo').value = '';
        document.getElementById('guia-texto').value = '';
        abrirGuia(guia);
        return;
    }
    document.getElementById('guia-form').style.display = 'none';
    document.getElementById('guias-inicio').style.display = '';
    document.getElementById('guia-imagenes').innerHTML = '';
    window.pywebview.api.descartar_imagenes_guia().catch(() => {});
}

// Dibuja las miniaturas de las imágenes de la guía
function pintarImagenesGuia(vistas) {
    const cont = document.getElementById('guia-imagenes');
    cont.innerHTML = '';
    vistas.forEach((src, i) => {
        const caja = nodo('div', 'guia-imagen-elegida');
        const img = nodo('img');
        img.alt = '';
        img.src = src;
        const quitar = nodo('button', 'post-adjunto-quitar', [icono('x')]);
        quitar.title = 'Quitar';
        quitar.onclick = async () => {
            const r = await window.pywebview.api.quitar_imagen_guia(i);
            if (r && r.exito) pintarImagenesGuia(r.vistas);
        };
        caja.append(img, quitar);
        cont.appendChild(caja);
    });
}

// Agrega imágenes a la guía
async function elegirImagenesGuia() {
    let r;
    try { r = await window.pywebview.api.elegir_imagenes_guia(); } catch (e) { r = null; }
    const msg = document.getElementById('guia-msg');
    if (!r || !r.exito) { msg.textContent = (r && r.error) || 'No se pudieron agregar las imágenes.'; return; }
    msg.textContent = r.aviso || '';
    pintarImagenesGuia(r.vistas);
}

// Publica la guía, o guarda los cambios si se estaba editando
async function publicarGuia() {
    const j = comunidadJuego;
    const msg = document.getElementById('guia-msg');
    msg.textContent = 'Publicando…';
    const titulo = document.getElementById('guia-titulo').value, texto = document.getElementById('guia-texto').value;
    let r;
    try {
        r = guiaEditando
            ? await window.pywebview.api.editar_guia(guiaEditando.id, titulo, texto)
            : await window.pywebview.api.crear_guia(j.identificativo, j.titulo, titulo, texto);
    } catch (e) { r = null; }
    if (!r || !r.exito) { msg.textContent = (r && r.error) || 'No se pudo guardar la guía.'; return; }
    guiaEditando = null;
    document.getElementById('guia-titulo').value = '';
    document.getElementById('guia-texto').value = '';
    document.getElementById('guia-imagenes').innerHTML = '';
    document.getElementById('guia-form').style.display = 'none';
    cargarComunidad('guia', true);
    cargarResumenComunidad();
    abrirGuia(r.publicacion);
}


// ============================================================================
// ESTADO DE CONEXIÓN: lo ven tus amigos; "No molestar" y "Desconectado" silencian los sonidos
// ============================================================================

const ESTADOS = {
    en_linea: { texto: 'En línea', detalle: 'Tus amigos te ven conectado y suenan las notificaciones.' },
    ausente: { texto: 'Ausente', detalle: 'Te ven conectado pero lejos del teclado. Las notificaciones suenan.' },
    no_molestar: { texto: 'No molestar', detalle: 'Te ven conectado, pero no suena ninguna notificación.' },
    desconectado: { texto: 'Desconectado', detalle: 'Nadie te ve conectado (ni a qué jugás) y no suena ninguna notificación.' },
};
const MINUTOS_INACTIVO = 10;   // sin mouse ni teclado en la app este tiempo: "Ausente" automático (como Discord)
let estadoActual = 'en_linea';
let latidoTimer = null;       // revisa la inactividad; el aviso "sigo conectado" lo manda Python
let ultimaActividad = Date.now();
let ausenteAutomatico = false;
['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'].forEach(evento =>
    window.addEventListener(evento, () => {
        ultimaActividad = Date.now();
        if (ausenteAutomatico) revisarInactividad();   // volviste: de nuevo "En línea" sin esperar
    }, { passive: true }));

// Solo suena si estás En línea o Ausente
const puedeSonar = () => estadoActual === 'en_linea' || estadoActual === 'ausente';

// Puntito de color del estado de conexión
function puntoEstado(estado) {
    const punto = nodo('span', 'punto-estado estado-' + estado);
    punto.setAttribute('aria-hidden', 'true');
    return punto;
}

// Muestra tu estado en la barra de arriba
function aplicarEstado(estado) {
    estadoActual = ESTADOS[estado] ? estado : 'en_linea';
    const texto = ESTADOS[estadoActual].texto;
    document.getElementById('mi-estado').replaceChildren(puntoEstado(estadoActual), ' ' + texto);
    document.getElementById('vista-estado').replaceChildren(puntoEstado(estadoActual), ' ' + texto);
    document.getElementById('header-estado').className = 'punto-estado estado-' + estadoActual;
}

// Carga tu estado guardado y empieza a vigilar la inactividad
async function iniciarEstado() {
    detenerLatido();
    let r = null;
    try { r = await window.pywebview.api.obtener_mi_estado(); } catch (e) { /* queda "En línea" */ }
    aplicarEstado(r && r.estado);
    ultimaActividad = Date.now();
    ausenteAutomatico = false;
    latidoTimer = setInterval(revisarInactividad, 30000);
}

// Pasa a Ausente tras 10 minutos sin tocar la app, y vuelve al moverte
async function revisarInactividad() {
    const inactivo = Date.now() - ultimaActividad > MINUTOS_INACTIVO * 60000;
    if (inactivo === ausenteAutomatico) return;
    ausenteAutomatico = inactivo;
    let r = null;
    try { r = await window.pywebview.api.marcar_inactividad(inactivo); } catch (e) { return; }
    // Solo cuando elegiste "En línea": se muestra lo publicado, pero lo elegido no cambia
    if (!r || !r.exito || estadoActual !== 'en_linea') return;
    const texto = ESTADOS[r.estado].texto + (r.estado === 'ausente' ? ' (automático)' : '');
    document.getElementById('mi-estado').replaceChildren(puntoEstado(r.estado), ' ' + texto);
    document.getElementById('header-estado').className = 'punto-estado estado-' + r.estado;
}

// Realtime avisó que un amigo cambió de estado: se vuelve a pedir lo que esté a la vista (una vez, aunque lleguen varios avisos).
// El aviso de cada minuto ("sigo conectado") no cambia nada: solo se actualiza si el estado es otro.
const estadosConocidos = {};
let cambioConexionTimer = null;
// Llega en vivo el cambio de estado de un amigo
function alCambioConexion(fila) {
    if (fila && fila.user_id) {
        const estado = fila.visto_en ? fila.estado : 'desconectado';
        if (estadosConocidos[fila.user_id] === estado) return;
        estadosConocidos[fila.user_id] = estado;
    }
    clearTimeout(cambioConexionTimer);
    cambioConexionTimer = setTimeout(() => {
        if (vistaActual !== 'social') return;
        if (socialSeccion === 'amigos') { if (perfilAjenoId) cargarPerfilAjeno(); else cargarSocial(); }
        else if (socialSeccion === 'chat') cargarConversaciones();
    }, 400);
}

// Deja de revisar la inactividad
function detenerLatido() {
    if (latidoTimer) clearInterval(latidoTimer);
    latidoTimer = null;
}

// Abre la ventana para elegir tu estado
function abrirSelectorEstado() {
    const cont = document.getElementById('estado-opciones');
    cont.replaceChildren(...Object.entries(ESTADOS).map(([clave, e]) => {
        const b = nodo('button', 'estado-opcion' + (clave === estadoActual ? ' activa' : ''));
        b.type = 'button';
        const textos = nodo('span', 'estado-opcion-textos');
        textos.append(nodo('strong', '', e.texto), nodo('small', '', e.detalle));
        b.append(puntoEstado(clave), textos);
        b.onclick = () => elegirEstado(clave);
        return b;
    }));
    document.getElementById('estado-modal').style.display = 'flex';
}

// Cierra la ventana de estados
function cerrarSelectorEstado() {
    document.getElementById('estado-modal').style.display = 'none';
}

// Guarda el estado elegido y avisa a tus amigos
async function elegirEstado(estado) {
    let r;
    try { r = await window.pywebview.api.latido_conexion(estado); } catch (e) { r = null; }
    if (!r || !r.exito) { avisoPost((r && r.error) || 'No se pudo cambiar tu estado.', true); return; }
    ausenteAutomatico = false;
    ultimaActividad = Date.now();
    aplicarEstado(r.estado);
    cerrarSelectorEstado();
}

// Sonido corto para mensajes y solicitudes nuevas, generado por código como el timbre de llamada.
let sonidoCtx = null;
// Sonido corto de aviso para mensajes y solicitudes
function sonarNotificacion() {
    if (!puedeSonar()) return;
    try {
        sonidoCtx = sonidoCtx || new AudioContext();
        if (sonidoCtx.state === 'suspended') sonidoCtx.resume();
        [[880, 0], [1320, 0.11]].forEach(([frecuencia, retraso]) => {
            const osc = sonidoCtx.createOscillator();
            const vol = sonidoCtx.createGain();
            const inicio = sonidoCtx.currentTime + retraso;
            osc.type = 'sine';
            osc.frequency.value = frecuencia;
            vol.gain.setValueAtTime(0.0001, inicio);
            vol.gain.exponentialRampToValueAtTime(0.12, inicio + 0.02);
            vol.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.18);
            osc.connect(vol).connect(sonidoCtx.destination);
            osc.start(inicio);
            osc.stop(inicio + 0.2);
        });
    } catch (e) { /* sin sonido */ }
}

// ---------- Emulador de Game Boy de la app (ui/gameboy.js) ----------

const GB_TECLAS = { ArrowRight: 'derecha', ArrowLeft: 'izquierda', ArrowUp: 'arriba', ArrowDown: 'abajo',
    KeyX: 'a', KeyZ: 'b', Enter: 'start', ShiftLeft: 'select', ShiftRight: 'select' };
// Joystick con distribución estándar; A y B por posición, como en la Game Boy (A a la derecha, B abajo)
const GB_JOYSTICK = { 1: 'a', 0: 'b', 8: 'select', 9: 'start', 12: 'arriba', 13: 'abajo', 14: 'izquierda', 15: 'derecha' };
const GB_MS_POR_CUADRO = 1000 / 59.73;
// Cuatro tonos de claro a oscuro
const GB_PALETAS = {
    verde: [[0xE0, 0xF8, 0xD0], [0x88, 0xC0, 0x70], [0x34, 0x68, 0x56], [0x08, 0x18, 0x20]],
    original: [[0x9B, 0xBC, 0x0F], [0x8B, 0xAC, 0x0F], [0x30, 0x62, 0x30], [0x0F, 0x38, 0x0F]],
    pocket: [[0xE8, 0xE8, 0xE0], [0xA8, 0xA8, 0xA0], [0x60, 0x60, 0x58], [0x18, 0x18, 0x18]],
    light: [[0x9C, 0xF7, 0xD8], [0x48, 0xC8, 0xA8], [0x1C, 0x80, 0x70], [0x0C, 0x34, 0x30]],
    byn: [[0xFF, 0xFF, 0xFF], [0xAA, 0xAA, 0xAA], [0x55, 0x55, 0x55], [0x00, 0x00, 0x00]],
    app: [[0x66, 0xFC, 0xF1], [0x45, 0xA2, 0x9E], [0x1F, 0x28, 0x33], [0x0B, 0x0C, 0x10]],
};
const gbAjustes = { filtro: 'nitido', paleta: 'verde', marco: 'si', volumen: '70' };   // se guardan con recordar()
let gbAjustesCargados = false;
let gbActual = null;   // { gb, contexto, imagen, capa, ultimo, acumulado, guardada, joystick, audio }

// Pasa bytes a base64 por partes (de una sola vez, una ROM grande supera el límite de argumentos)
function bytesABase64(bytes) {
    let texto = '';
    for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(texto);
}

function base64ABytes(b64) {
    return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

// Arranca el juego que mandó Python (respuesta de lanzar_juego con interno: "gb")
async function abrirGameBoy(res) {
    let gb;
    try {
        gb = new GameBoy(base64ABytes(res.rom), res.partida ? base64ABytes(res.partida) : null);
    } catch (e) {
        window.pywebview.api.cerrar_juego_interno(null);
        alert('No se pudo iniciar el juego: ' + e.message);
        return;
    }
    if (!gbAjustesCargados) {
        try {
            const recuerdos = await window.pywebview.api.obtener_recuerdos() || {};
            for (const clave in gbAjustes) if (recuerdos['gb_' + clave]) gbAjustes[clave] = recuerdos['gb_' + clave];
        } catch (e) { /* quedan los de siempre */ }
        gbAjustesCargados = true;
    }
    const canvas = document.getElementById('gb-canvas');
    const contexto = canvas.getContext('2d');
    const capa = document.createElement('canvas');   // para la estela: el cuadro nuevo se pinta encima del anterior a medias
    capa.width = GameBoy.ANCHO; capa.height = GameBoy.ALTO;
    const partida = gb.partida();
    gbActual = { gb, contexto, imagen: contexto.createImageData(GameBoy.ANCHO, GameBoy.ALTO), capa, ultimo: performance.now(),
        acumulado: 0, guardada: partida ? partida.slice() : null, joystick: {}, audio: null };
    iniciarSonidoGameBoy(gbActual);
    aplicarAjustesGameBoy();
    document.getElementById('gb-titulo').textContent = res.titulo;
    document.getElementById('gb-ajustes').style.display = 'none';
    document.getElementById('gb-modal').style.display = 'flex';
    document.addEventListener('keydown', teclaGameBoy, true);
    document.addEventListener('keyup', teclaGameBoy, true);
    gbActual.intervaloGuardado = setInterval(guardarGameBoy, 5000);
    requestAnimationFrame(cuadroGameBoy);
}

// Corre los cuadros que correspondan al tiempo pasado (así va a 60 por segundo con cualquier monitor)
function cuadroGameBoy(ahora) {
    const actual = gbActual;
    if (!actual) return;
    leerJoystickGameBoy(actual);
    actual.acumulado = Math.min(actual.acumulado + ahora - actual.ultimo, GB_MS_POR_CUADRO * 4);   // sin avalancha tras una pausa
    actual.ultimo = ahora;
    let dibujar = false;
    while (actual.acumulado >= GB_MS_POR_CUADRO) {
        actual.gb.cuadro();
        actual.acumulado -= GB_MS_POR_CUADRO;
        dibujar = true;
    }
    if (dibujar) {
        enviarSonidoGameBoy(actual);
        actual.imagen.data.set(actual.gb.pantalla);
        if (gbAjustes.filtro === 'estela') {
            // La pantalla original tardaba en cambiar: queda medio rastro del cuadro anterior
            actual.capa.getContext('2d').putImageData(actual.imagen, 0, 0);
            actual.contexto.globalAlpha = 0.5;
            actual.contexto.drawImage(actual.capa, 0, 0);
            actual.contexto.globalAlpha = 1;
        } else {
            actual.contexto.putImageData(actual.imagen, 0, 0);
        }
    }
    requestAnimationFrame(cuadroGameBoy);
}

// ---- Sonido: cada tanda de muestras se programa justo detrás de la anterior ----

function iniciarSonidoGameBoy(actual) {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const ganancia = ctx.createGain();
        ganancia.connect(ctx.destination);
        actual.audio = { ctx, ganancia, siguiente: 0 };
        actual.gb.sonido.configurar(ctx.sampleRate);
    } catch (e) {
        console.warn('[GAME BOY] Sin sonido:', e);
    }
}

function enviarSonidoGameBoy(actual) {
    const muestras = actual.gb.sonido.tomar();
    const audio = actual.audio;
    if (!audio || !muestras.length) return;
    if (audio.ctx.state === 'suspended') { audio.ctx.resume(); return; }   // el navegador lo habilita tras tocar una tecla
    const n = muestras.length / 2;
    const buffer = audio.ctx.createBuffer(2, n, audio.ctx.sampleRate);
    const izq = buffer.getChannelData(0), der = buffer.getChannelData(1);
    for (let i = 0; i < n; i++) { izq[i] = muestras[i * 2]; der[i] = muestras[i * 2 + 1]; }
    const ahora = audio.ctx.currentTime;
    if (audio.siguiente < ahora + 0.01) audio.siguiente = ahora + 0.05;   // se vació la cola: arranca con un poco de margen
    if (audio.siguiente > ahora + 0.25) return;                           // muy adelantado: se descarta para no sumar demora
    const fuente = audio.ctx.createBufferSource();
    fuente.buffer = buffer;
    fuente.connect(audio.ganancia);
    fuente.start(audio.siguiente);
    audio.siguiente += buffer.duration;
}

// ---- Configuración (botón de arriba a la izquierda) ----

function alternarAjustesGameBoy() {
    const panel = document.getElementById('gb-ajustes');
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
}

function cambiarAjusteGameBoy(clave, valor) {
    gbAjustes[clave] = String(valor);
    window.pywebview.api.recordar('gb_' + clave, gbAjustes[clave]).catch(() => {});
    aplicarAjustesGameBoy();
}

function aplicarAjustesGameBoy() {
    document.getElementById('gb-filtro').value = gbAjustes.filtro;
    document.getElementById('gb-paleta').value = gbAjustes.paleta;
    document.getElementById('gb-marco').checked = gbAjustes.marco === 'si';
    document.getElementById('gb-volumen').value = gbAjustes.volumen;
    document.getElementById('gb-pantalla').className = 'gb-pantalla filtro-' + gbAjustes.filtro;
    document.getElementById('gb-cuerpo').className = 'gb-cuerpo ' + (gbAjustes.marco === 'si' ? 'con-marco' : 'sin-marco');
    if (!gbActual) return;
    // Los juegos a color traen sus propios colores: la paleta solo cambia los de la Game Boy clásica
    const aColor = gbActual.gb.color;
    document.getElementById('gb-paleta').disabled = aColor;
    document.getElementById('gb-paleta').title = aColor ? 'Este juego trae sus propios colores' : '';
    document.querySelector('.gb-marca small').textContent = aColor ? 'COLOR' : 'POCKET';
    gbActual.gb.ponerPaleta(GB_PALETAS[gbAjustes.paleta] || GB_PALETAS.verde);
    if (gbActual.audio) gbActual.audio.ganancia.gain.value = Number(gbAjustes.volumen) / 100;
}

// ---- Controles ----

// Teclado: mientras el juego está abierto, las teclas son solo para él (salvo en el panel de configuración)
function teclaGameBoy(ev) {
    if (!gbActual) return;
    const panel = document.getElementById('gb-ajustes');
    if (ev.code === 'Escape') {
        if (ev.type === 'keydown') {
            if (panel.style.display !== 'none') panel.style.display = 'none';
            else cerrarGameBoy();
        }
    } else if (GB_TECLAS[ev.code] && !panel.contains(ev.target)) {
        if (gbActual.audio && gbActual.audio.ctx.state === 'suspended') gbActual.audio.ctx.resume();
        gbActual.gb.boton(GB_TECLAS[ev.code], ev.type === 'keydown');
    } else {
        return;
    }
    ev.preventDefault();
    ev.stopPropagation();
}

function leerJoystickGameBoy(actual) {
    const mando = navigator.getGamepads ? [...navigator.getGamepads()].find(m => m) : null;
    if (!mando) return;
    const ahora = {};
    for (const [indice, boton] of Object.entries(GB_JOYSTICK)) {
        if (mando.buttons[indice] && mando.buttons[indice].pressed) ahora[boton] = true;
    }
    const [x, y] = mando.axes;
    if (x < -0.5) ahora.izquierda = true;
    if (x > 0.5) ahora.derecha = true;
    if (y < -0.5) ahora.arriba = true;
    if (y > 0.5) ahora.abajo = true;
    for (const boton of new Set([...Object.keys(ahora), ...Object.keys(actual.joystick)])) {
        if (!!ahora[boton] !== !!actual.joystick[boton]) actual.gb.boton(boton, !!ahora[boton]);
    }
    actual.joystick = ahora;
}

// Guarda la partida en el .sav solo si el juego la cambió
function guardarGameBoy() {
    const actual = gbActual;
    const partida = actual && actual.gb.partida();
    if (!partida || partida.every((v, i) => v === actual.guardada[i])) return;
    actual.guardada = partida.slice();
    window.pywebview.api.guardar_partida_interna(bytesABase64(partida));
}

function cerrarGameBoy() {
    const actual = gbActual;
    if (!actual) return;
    gbActual = null;
    clearInterval(actual.intervaloGuardado);
    document.removeEventListener('keydown', teclaGameBoy, true);
    document.removeEventListener('keyup', teclaGameBoy, true);
    document.getElementById('gb-modal').style.display = 'none';
    if (actual.audio) actual.audio.ctx.close();
    const partida = actual.gb.partida();
    window.pywebview.api.cerrar_juego_interno(partida ? bytesABase64(partida) : null);
}
