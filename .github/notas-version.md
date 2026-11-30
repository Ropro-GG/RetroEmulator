## Cómo instalar y usar RetroEmulator

### 1. Descargar la app (Windows)
1. Descargá **RetroEmulator-windows.zip** (está más abajo, en *Assets*).
2. Descomprimilo en una carpeta tuya, por ejemplo **Documentos**. No lo pongas en *Archivos de programa*: la app guarda ahí tu biblioteca y su caché.
3. Abrí **RetroEmulator.exe**. Si Windows muestra "Windows protegió su PC", elegí **Más información → Ejecutar de todas formas**.

> Si aparece un error con `Python.Runtime.dll`, abrí PowerShell y ejecutá (cambiando la ruta por la de tu carpeta):
> `Get-ChildItem -Path "C:\ruta\a\RetroEmulator" -Recurse | Unblock-File`

### 2. Crear tu cuenta
1. Registrate con tu correo y una contraseña, o iniciá sesión si ya tenés cuenta.
2. Para usar el chat cifrado y las llamadas, activá tu **frase de recuperación** cuando la app te la pida y guardala en un lugar seguro.

### 3. Instalar los emuladores
RetroEmulator abre cada juego con el emulador de su consola. Descargá el de cada consola que vayas a usar, por ejemplo:

| Consola | Emulador |
|---|---|
| NES | Mesen — https://www.mesen.ca/ |
| Super Nintendo | Snes9x — https://www.snes9x.com/ |
| Game Boy / Color / Advance | mGBA — https://mgba.io/ |
| Nintendo DS | melonDS — https://melonds.kuribo64.net/ |
| GameCube / Wii | Dolphin — https://dolphin-emu.org/ |
| PlayStation | DuckStation — https://www.duckstation.org/ |
| PlayStation 2 | PCSX2 — https://pcsx2.net/ |
| PSP | PPSSPP — https://www.ppsspp.org/ |

Algunas consolas (PlayStation, PlayStation 2 y otras) necesitan además el **BIOS** de tu propia consola; cada emulador explica dónde ponerlo.

### 4. Configurar la app
1. En **Configuración → Rutas y Emuladores**, tocá **Escanear ROMs** una vez: se crea la carpeta **roms**, con una subcarpeta por consola, al lado de `RetroEmulator.exe`.
2. Copiá tus juegos en la subcarpeta de su consola (por ejemplo, los de Super Nintendo en `roms\snes` y los de PlayStation en `roms\psx`).
3. En la misma sección, elegí el `.exe` del emulador de cada consola que uses.
4. Tocá **Escanear ROMs** otra vez para que aparezcan en tu biblioteca, con sus carátulas.

¿No tenés juegos? En el **Catálogo** hay juegos gratis y legales de itch.io y Homebrew Hub hechos para consolas clásicas.

### 5. Extras (opcionales)
- **Logros:** en **Configuración → RetroAchievements** poné tu usuario y clave de https://retroachievements.org/.
- **GIFs en el chat:** abrí el archivo `.env` de la carpeta con el Bloc de notas y escribí tu clave en la línea `KLIPY_API_KEY=`.

### Requisitos
- Windows 10 u 11 de 64 bits.
- **WebView2**: ya viene en Windows 10 y 11 actualizados. Si la ventana queda en blanco, instalalo desde https://developer.microsoft.com/microsoft-edge/webview2/

---

### En Linux
1. Descargá **RetroEmulator-linux.tar.gz** y descomprimilo en una carpeta tuya: `tar -xzf RetroEmulator-linux.tar.gz`
2. Abrí `RetroEmulator/RetroEmulator` (doble clic o desde la terminal).
3. Seguí los pasos 2 a 5 de arriba. Las rutas usan `/` (por ejemplo `roms/snes`) y en el paso 4 elegís el programa del emulador en vez de un `.exe`. Muchos emuladores están en los repositorios de tu distro o en Flathub.

Requisitos: Linux de 64 bits con un escritorio X11 o Wayland (Ubuntu 22.04 o más nuevo, Fedora, Arch y similares). Si no abre y la terminal menciona `xcb-cursor`, instalá `libxcb-cursor0` (Ubuntu/Debian) o `xcb-util-cursor` (Fedora/Arch).
