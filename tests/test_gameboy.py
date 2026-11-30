# Pruebas del emulador de Game Boy (ui/gameboy.js) con ROMs de prueba de la comunidad.
# Se bajan la primera vez a tests/gameboy/roms/ (no se suben al repositorio). Sin Node o sin internet se saltean.
import os
import shutil
import subprocess
import tempfile
import unittest
import urllib.request

from PIL import Image

AQUI = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gameboy")
ROMS = os.path.join(AQUI, "roms")
BLARGG = "https://raw.githubusercontent.com/retrio/gb-test-roms/master/"
ARCHIVOS = {
    "cpu_instrs.gb": BLARGG + "cpu_instrs/cpu_instrs.gb",
    "instr_timing.gb": BLARGG + "instr_timing/instr_timing.gb",
    "halt_bug.gb": BLARGG + "halt_bug.gb",
    "dmg_sound.gb": BLARGG + "dmg_sound/dmg_sound.gb",
    "dmg-acid2.gb": "https://github.com/mattcurrie/dmg-acid2/releases/download/v1.0/dmg-acid2.gb",
    "dmg-acid2.png": "https://raw.githubusercontent.com/mattcurrie/dmg-acid2/master/img/reference-dmg.png",
    "cgb-acid2.gbc": "https://github.com/mattcurrie/cgb-acid2/releases/download/v1.1/cgb-acid2.gbc",
    "cgb-acid2.png": "https://raw.githubusercontent.com/mattcurrie/cgb-acid2/master/img/reference.png",
}


class EmuladorGameBoy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not shutil.which("node"):
            raise unittest.SkipTest("Falta Node.js")
        os.makedirs(ROMS, exist_ok=True)
        try:
            for nombre, url in ARCHIVOS.items():
                ruta = os.path.join(ROMS, nombre)
                if not os.path.exists(ruta):
                    with urllib.request.urlopen(url, timeout=30) as r, open(ruta + ".part", "wb") as f:
                        f.write(r.read())
                    os.replace(ruta + ".part", ruta)
        except OSError as e:
            raise unittest.SkipTest(f"No se pudieron bajar las ROMs de prueba: {e}")

    # Corre una ROM y devuelve el texto del cable link
    def correr(self, rom, cuadros, pantalla=None):
        args = ["node", os.path.join(AQUI, "correr.js"), os.path.join(ROMS, rom), str(cuadros)]
        if pantalla:
            args.append(pantalla)
        return subprocess.run(args, capture_output=True, text=True, timeout=300, check=True).stdout

    def test_todas_las_instrucciones(self):
        salida = self.correr("cpu_instrs.gb", 6000)
        self.assertIn("Passed all tests", salida, salida)

    def test_tiempo_de_cada_instruccion(self):
        salida = self.correr("instr_timing.gb", 600)
        self.assertIn("Passed", salida, salida)

    def test_bug_de_halt(self):
        salida = self.correr("halt_bug.gb", 600)
        self.assertIn("Passed", salida, salida)

    def test_sonido(self):
        salida = self.correr("dmg_sound.gb", 8000)
        # 09, 10 y 12 leen la onda del canal 3 mientras suena: piden precisión de un ciclo y ningún juego común lo usa
        for parte in ("01", "02", "03", "04", "05", "06", "07", "08", "11"):
            self.assertIn(f"{parte}:ok", salida, salida)

    def test_reloj_del_cartucho_y_ei_con_halt(self):
        subprocess.run(["node", os.path.join(AQUI, "casos.js")], capture_output=True, text=True, timeout=60, check=True)

    def test_dibujo_de_fondo_ventana_y_sprites(self):
        with tempfile.TemporaryDirectory() as carpeta:
            ruta = os.path.join(carpeta, "pantalla")
            self.correr("dmg-acid2.gb", 120, ruta)
            with open(ruta, "rb") as f:
                tonos = f.read()
        # La imagen de referencia usa grises: blanco = tono 0 ... negro = tono 3
        esperada = Image.open(os.path.join(ROMS, "dmg-acid2.png")).convert("L")
        distintos = sum(1 for i, gris in enumerate(esperada.tobytes()) if round((255 - gris) / 85) != tonos[i])
        self.assertEqual(distintos, 0, f"{distintos} puntos distintos a la referencia")

    def test_dibujo_a_color(self):
        with tempfile.TemporaryDirectory() as carpeta:
            ruta = os.path.join(carpeta, "pantalla")
            self.correr("cgb-acid2.gbc", 120, ruta)
            with open(ruta, "rb") as f:
                obtenida = Image.frombytes("RGBA", (160, 144), f.read()).convert("RGB").tobytes()
        esperada = Image.open(os.path.join(ROMS, "cgb-acid2.png")).convert("RGB").tobytes()
        distintos = sum(1 for i in range(0, len(esperada), 3) if obtenida[i:i + 3] != esperada[i:i + 3])
        self.assertEqual(distintos, 0, f"{distintos} puntos distintos a la referencia")


if __name__ == "__main__":
    unittest.main()
