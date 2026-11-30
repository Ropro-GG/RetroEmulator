// Corre una ROM en el emulador de Game Boy sin ventana, para las pruebas.
// Uso: node correr.js <rom> <cuadros> [archivo de pantalla]. Escribe lo que la ROM informó.
const fs = require("fs");
const GameBoy = require("../../ui/gameboy.js");

const [rom, cuadros, salida] = process.argv.slice(2);
const gb = new GameBoy(fs.readFileSync(rom));
const ram = gb.cartucho.ram;

// Las pruebas nuevas de Blargg dejan el resultado en la RAM del cartucho: firma DE B0 61, estado en A000 (80 = corriendo) y texto desde A004
const informeEnRam = () => ram.length > 4 && ram[1] === 0xDE && ram[2] === 0xB0 && ram[3] === 0x61;
const terminada = () => /Passed|Failed/.test(gb.serie) || (informeEnRam() && ram[0] !== 0x80);

for (let i = 0; i < Number(cuadros) && !terminada(); i++) gb.cuadro();
for (let j = 0; j < 30; j++) gb.cuadro();   // deja terminar el mensaje
if (salida) fs.writeFileSync(salida, gb.color ? gb.pantalla : gb.indices);   // a color: RGBA; clásica: tono 0-3
let texto = gb.serie;
if (informeEnRam()) texto += Buffer.from(ram.subarray(4, ram.indexOf(0, 4))).toString("latin1");
// Si no informó por otro lado, el texto que quedó en pantalla (Blargg usa los códigos ASCII como número de tile)
if (!texto) {
    for (let fila = 0; fila < 18; fila++) {
        const linea = Array.from(gb.vram.subarray(0x1800 + fila * 32, 0x1800 + fila * 32 + 20), b => (b >= 32 && b < 127 ? String.fromCharCode(b) : " "));
        texto += linea.join("").trimEnd() + "\n";
    }
}
process.stdout.write(texto);
