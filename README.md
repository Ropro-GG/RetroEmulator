# RetroEmulator

Biblioteca para juegos retro con amigos, chat y comunidad, en una sola app. Organiza tus juegos de consolas clásicas, los abre con el emulador de cada consola y suma lo social de un launcher moderno. Es gratis, sin anuncios ni funciones pagas.

**[Descargar para Windows](https://github.com/Ropro-GG/RetroEmulator/releases/latest)**. El paso a paso de instalación está en la página de la versión.

![Biblioteca](.github/capturas/biblioteca.png)

<p>
  <img src=".github/capturas/catalogo.png" width="49%" alt="Catálogo">
  <img src=".github/capturas/noticias.png" width="49%" alt="Noticias">
</p>

## Qué hace

**Biblioteca**
- Encuentra tus juegos en la carpeta `roms` y les busca la carátula.
- Abre cada juego con el emulador que elijas para su consola y anota cuánto tiempo jugaste.
- Trae su propio emulador de Game Boy, con sonido, filtros (CRT, LCD y más) y marco de la consola: no hace falta instalar nada para esos juegos.
- Muestra los logros de RetroAchievements y avisa cuando desbloqueás uno mientras jugás.

**Catálogo**
- Muestra los juegos de cada consola con su ficha, género, logros y opiniones de otros jugadores.
- Ofrece juegos gratis y legales hechos para consolas clásicas, de itch.io y Homebrew Hub.
- No descarga juegos comerciales ni enlaza a ellos.

**Social**
- Amigos, con su estado de conexión y lo que están jugando.
- Chat y grupos con cifrado de extremo a extremo, imágenes, GIFs y stickers.
- Llamadas de voz y video, y compartir pantalla.
- Perfil con nivel, insignias, estadísticas y lista de deseados.
- Comunidad de cada juego, con publicaciones y guías.
- Noticias de sitios de gaming retro.

## Usarla desde el código

Necesitás Python 3.10 o más nuevo.

```bash
git clone https://github.com/Ropro-GG/RetroEmulator.git
cd RetroEmulator
python -m venv .venv
source .venv/bin/activate        # en Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # completá la dirección y la clave pública de Supabase
python gui_app.py
```

En Linux, las llamadas usan Qt WebEngine, que ya viene en `requirements.txt`.

## Estructura

```
gui_app.py     Ventana de la app y puente entre la interfaz y Python
nucleo/        Biblioteca, catálogo, nube, cifrado, llamadas y logros
ui/            Interfaz (HTML, CSS y JavaScript)
supabase/      Cambios de la base de datos
tests/         Pruebas: python -m unittest discover -s tests
```

Cada versión para Windows y Linux se arma sola con GitHub Actions al publicar una etiqueta `v*` (ver `.github/workflows/versiones.yml`).
