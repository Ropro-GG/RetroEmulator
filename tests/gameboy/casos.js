// Casos puntuales del emulador que las ROMs de prueba no cubren.
// 1) Reloj de los cartuchos MBC3: ponerlo en hora, congelarlo para leerlo, guardarlo y que siga andando con el juego cerrado.
const assert = require("assert");
const GameBoy = require("../../ui/gameboy.js");

let ahora = Date.UTC(2026, 0, 1);
Date.now = () => ahora;

// ROM mínima: cartucho MBC3 con reloj, RAM y pila (tipo 0x10, 32 KB de RAM)
const rom = new Uint8Array(0x8000);
rom[0x147] = 0x10; rom[0x149] = 0x03;

// Lee el registro del reloj r (08 segundos ... 0C día alto) después de congelar la hora
function leerReloj(gb, r) {
    gb.escribir(0x6000, 0); gb.escribir(0x6000, 1);
    gb.escribir(0x4000, r);
    return gb.leer(0xA000);
}

const gb = new GameBoy(rom);
gb.escribir(0x0000, 0x0A);                           // activa RAM y reloj
gb.escribir(0x4000, 0x0A); gb.escribir(0xA000, 23);  // 23 horas
gb.escribir(0x4000, 0x09); gb.escribir(0xA000, 59);  // 59 minutos
gb.escribir(0x4000, 0x08); gb.escribir(0xA000, 30);  // 30 segundos
gb.escribir(0x4000, 0x00); gb.escribir(0xA000, 0x42);  // un byte de la partida
assert.strictEqual(leerReloj(gb, 0x08), 30);

ahora += 45 * 1000;   // 45 s jugando: pasa a 00:00:15 del día 1
assert.deepStrictEqual([0x08, 0x09, 0x0A, 0x0B].map(r => leerReloj(gb, r)), [15, 0, 0, 1]);

const partida = gb.partida();
assert.strictEqual(partida.length, 0x8000 + 48);    // RAM + reloj, como los .sav de otros emuladores

ahora += 2 * 3600 * 1000;   // 2 horas con el juego cerrado
const otra = new GameBoy(rom, partida);
otra.escribir(0x0000, 0x0A);
assert.strictEqual(otra.leer(0xA000), 0x42);
assert.deepStrictEqual([0x08, 0x09, 0x0A, 0x0B].map(r => leerReloj(otra, r)), [15, 0, 2, 1]);

// Detenido (bit 6 del día alto), no avanza
otra.escribir(0x4000, 0x0C); otra.escribir(0xA000, 0x40);
ahora += 600 * 1000;
assert.strictEqual(leerReloj(otra, 0x0A), 2);
assert.strictEqual(leerReloj(otra, 0x09), 0);

// 2) EI seguido de HALT con una interrupción ya pendiente: se atiende y vuelve al HALT (sin el bug de leer dos veces)
const programa = new Uint8Array(0x8000);
programa.set([0x0C, 0xD9], 0x40);   // VBlank: INC C; RETI
programa.set([0x0E, 0x00, 0x3E, 0x01, 0xE0, 0xFF, 0xE0, 0x0F, 0xFB, 0x76, 0x06, 0x42, 0x18, 0xFE], 0x100);   // C=0; IE=IF=1; EI; HALT; LD B,42; JR $
const cpu = new GameBoy(programa);
while (cpu.pc !== 0x40) cpu.paso();
assert.strictEqual(cpu.leer16(cpu.sp), 0x109);   // vuelve al HALT, no a la instrucción siguiente
cpu.paso(); cpu.paso();
assert.strictEqual(cpu.c, 1);                    // INC C corrió una sola vez
assert.strictEqual(cpu.pc, 0x109);

// 3) Game Boy Color: bancos de WRAM, copia HDMA a la VRAM y cambio a doble velocidad con STOP
const color = new Uint8Array(0x8000);
color[0x143] = 0x80;
color.set([0x3E, 0x01, 0xE0, 0x4D, 0x10, 0x00, 0x18, 0xFE], 0x100);   // LD A,1; LDH (4D),A; STOP; JR $
const gbc = new GameBoy(color);
assert.strictEqual(gbc.a, 0x11);                          // así detectan los juegos que es una Game Boy Color
gbc.escribir(0xD000, 0x11);
gbc.escribir(0xFF70, 3); gbc.escribir(0xD000, 0x33);
assert.strictEqual(gbc.leer(0xF000), 0x33);               // el espejo también ve el banco elegido
gbc.escribir(0xFF70, 1);
assert.strictEqual(gbc.leer(0xD000), 0x11);
for (let i = 0; i < 32; i++) gbc.escribir(0xC000 + i, i + 1);
gbc.escribir(0xFF4F, 1);                                  // banco 1 de la VRAM
[0xC0, 0x00, 0x00, 0x00].forEach((v, i) => gbc.escribir(0xFF51 + i, v));
gbc.escribir(0xFF55, 0x01);                               // 2 bloques de 16 bytes, todo junto
assert.deepStrictEqual(Array.from(gbc.vram.subarray(0x2000, 0x2020)), Array.from({ length: 32 }, (_, i) => i + 1));
assert.strictEqual(gbc.leer(0xFF55), 0xFF);               // terminó
while (gbc.pc !== 0x106) gbc.paso();
assert.ok(gbc.dobleVelocidad);
assert.strictEqual(gbc.leer(0xFF4D) & 0x80, 0x80);
assert.strictEqual(gbc.paso(), 6);                        // JR (12 ciclos) son 6 de pantalla a doble velocidad
console.log("casos ok");
