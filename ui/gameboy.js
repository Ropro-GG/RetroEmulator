// Emulador de Game Boy y Game Boy Color propio de RetroEmulator.
// Los juegos de Game Boy corren como en la clásica (DMG); los que traen color, como en la Game Boy Color (CGB).
// Corre dentro de la ventana de la app y también en Node, para las pruebas automáticas.
// Referencia del hardware: Pan Docs (https://gbdev.io/pandocs/).
(function (global) {
"use strict";

const ANCHO = 160, ALTO = 144;
const CICLOS_POR_CUADRO = 70224;   // 154 líneas de 456 ciclos: ~59,7 cuadros por segundo
const COLORES = [[0xE0, 0xF8, 0xD0], [0x88, 0xC0, 0x70], [0x34, 0x68, 0x56], [0x08, 0x18, 0x20]];
const BOTONES = { derecha: 0, izquierda: 1, arriba: 2, abajo: 3, a: 4, b: 5, select: 6, start: 7 };
const FZ = 0x80, FN = 0x40, FH = 0x20, FC = 0x10;   // banderas del registro F
const CON_BATERIA = [0x03, 0x06, 0x0D, 0x0F, 0x10, 0x13, 0x1B, 0x1E];   // cartuchos que guardan partida

// Cartucho: la ROM y la RAM se ven por "bancos" que el juego elige escribiendo en la ROM.
class Cartucho {
    constructor(rom, ramGuardada) {
        this.rom = rom;
        this.tipo = rom[0x147];
        this.bancosRom = Math.max(2, rom.length >> 14);
        const tamRam = [0, 0, 0x2000, 0x8000, 0x20000, 0x10000][rom[0x149]] || 0;
        this.ram = new Uint8Array(this.esMbc2() ? 512 : tamRam);
        this.conBateria = CON_BATERIA.includes(this.tipo);
        this.conReloj = this.tipo === 0x0F || this.tipo === 0x10;
        this.ramActiva = false;
        this.banco = 1; this.banco2 = 0; this.modo = 0; this.bancoRam = 0;
        // Reloj: segundos contados hasta "marca" (ms del sistema); sigue andando con la app cerrada, como la pila del cartucho
        this.reloj = { segundos: 0, marca: Date.now(), detenido: false, acarreo: false };
        this.latch = [0, 0, 0, 0, 0]; this.ultimoLatch = 0xFF;
        if (ramGuardada && ramGuardada.length >= this.ram.length) {
            this.ram.set(ramGuardada.subarray(0, this.ram.length));
            if (this.conReloj && ramGuardada.length >= this.ram.length + 44) this.cargarReloj(ramGuardada.subarray(this.ram.length));
        }
    }

    // ---------- Reloj del MBC3 (Pokémon Oro/Plata/Cristal y otros) ----------

    segundosReloj() {
        const r = this.reloj;
        let total = r.segundos + (r.detenido ? 0 : (Date.now() - r.marca) / 1000);
        if (total >= 512 * 86400) {   // pasó el día 511: vuelve a 0 y queda marcado el desborde
            total %= 512 * 86400; r.acarreo = true;
            r.segundos = total; r.marca = Date.now();
        }
        return Math.floor(total);
    }

    // Segundos, minutos, horas, día (8 bits bajos) y día alto + detenido + desborde, como los lee el juego
    registrosReloj() {
        const t = this.segundosReloj(), dia = Math.floor(t / 86400);
        return [t % 60, Math.floor(t / 60) % 60, Math.floor(t / 3600) % 24, dia & 0xFF,
            ((dia >> 8) & 1) | (this.reloj.detenido ? 0x40 : 0) | (this.reloj.acarreo ? 0x80 : 0)];
    }

    // El juego cambia un registro del reloj (al ponerlo en hora)
    escribirReloj(indice, v) {
        const regs = this.registrosReloj();
        regs[indice] = v;
        const r = this.reloj;
        r.segundos = (regs[0] % 60) + (regs[1] % 60) * 60 + (regs[2] % 24) * 3600 + (regs[3] | ((regs[4] & 1) << 8)) * 86400;
        r.marca = Date.now();
        r.detenido = !!(regs[4] & 0x40);
        r.acarreo = !!(regs[4] & 0x80);
    }

    // Formato de los .sav con reloj que usan otros emuladores (VBA, BGB, mGBA): 5 registros, 5 congelados y la hora en segundos
    datosReloj() {
        const datos = new DataView(new ArrayBuffer(48));
        this.registrosReloj().forEach((v, i) => datos.setUint32(i * 4, v, true));
        this.latch.forEach((v, i) => datos.setUint32(20 + i * 4, v, true));
        datos.setUint32(40, Math.floor(Date.now() / 1000), true);
        return new Uint8Array(datos.buffer);
    }

    cargarReloj(bytes) {
        const datos = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
        const regs = [0, 1, 2, 3, 4].map(i => datos.getUint32(i * 4, true) & 0xFF);
        this.latch = [0, 1, 2, 3, 4].map(i => datos.getUint32(20 + i * 4, true) & 0xFF);
        this.escribirReloj(0, regs[0]);
        [1, 2, 3, 4].forEach(i => this.escribirReloj(i, regs[i]));
        // Suma lo que pasó desde que se guardó, si el reloj no estaba detenido
        const pasado = Math.floor(Date.now() / 1000) - datos.getUint32(40, true);
        if (!this.reloj.detenido && pasado > 0) this.reloj.segundos += pasado;
    }

    esMbc1() { return this.tipo >= 0x01 && this.tipo <= 0x03; }
    esMbc2() { return this.tipo === 0x05 || this.tipo === 0x06; }
    esMbc3() { return this.tipo >= 0x0F && this.tipo <= 0x13; }
    esMbc5() { return this.tipo >= 0x19 && this.tipo <= 0x1E; }

    // Lee de la ROM (0000-7FFF): los primeros 16 KB son fijos y los segundos, el banco elegido
    leerRom(dir) {
        let banco;
        if (dir < 0x4000) banco = this.esMbc1() && this.modo ? this.banco2 << 5 : 0;
        else if (this.esMbc1()) banco = (this.banco2 << 5) | this.banco;
        else banco = this.banco;
        return this.rom[((banco % this.bancosRom) << 14) | (dir & 0x3FFF)];
    }

    // Escrituras en la ROM: no cambian la ROM, eligen bancos o activan la RAM
    escribirRom(dir, v) {
        if (this.esMbc2()) {
            if (dir < 0x4000) {
                if (dir & 0x100) this.banco = (v & 0x0F) || 1;
                else this.ramActiva = (v & 0x0F) === 0x0A;
            }
        } else if (dir < 0x2000) {
            this.ramActiva = (v & 0x0F) === 0x0A;
        } else if (dir < 0x4000) {
            if (this.esMbc5()) this.banco = dir < 0x3000 ? (this.banco & 0x100) | v : (this.banco & 0xFF) | ((v & 1) << 8);
            else if (this.esMbc3()) this.banco = (v & 0x7F) || 1;
            else if (this.esMbc1()) this.banco = (v & 0x1F) || 1;
        } else if (dir < 0x6000) {
            if (this.esMbc1()) this.banco2 = v & 3;
            else this.bancoRam = v & 0x0F;   // MBC3: 08-0C eligen un registro del reloj
        } else if (this.esMbc1()) {
            this.modo = v & 1;
        } else if (this.esMbc3()) {
            if (this.ultimoLatch === 0 && v === 1) this.latch = this.registrosReloj();   // escribir 0 y después 1 congela la hora para leerla
            this.ultimoLatch = v;
        }
    }

    // Posición real dentro de la RAM del cartucho para A000-BFFF, o -1 si no hay
    posicionRam(dir) {
        if (!this.ramActiva || !this.ram.length) return -1;
        if (this.esMbc2()) return dir & 0x1FF;
        let banco = this.bancoRam;
        if (this.esMbc1()) banco = this.modo ? this.banco2 : 0;
        else if (this.esMbc3() && banco > 3) return -1;
        return ((banco << 13) | (dir & 0x1FFF)) % this.ram.length;
    }

    // ¿El juego eligió un registro del reloj en lugar de la RAM?
    enReloj() { return this.conReloj && this.ramActiva && this.bancoRam >= 0x08 && this.bancoRam <= 0x0C; }

    leerRam(dir) {
        if (this.enReloj()) return this.latch[this.bancoRam - 0x08];
        const i = this.posicionRam(dir);
        if (i < 0) return 0xFF;
        return this.esMbc2() ? this.ram[i] | 0xF0 : this.ram[i];
    }

    escribirRam(dir, v) {
        if (this.enReloj()) { this.escribirReloj(this.bancoRam - 0x08, v); return; }
        const i = this.posicionRam(dir);
        if (i >= 0) this.ram[i] = this.esMbc2() ? v & 0x0F : v;
    }
}

// ---------- Sonido: 2 canales de onda cuadrada (el 1 con barrido), 1 de onda libre y 1 de ruido ----------

const RELOJ = 4194304;                                                  // ciclos por segundo
const FORMAS_CUADRADA = [0b00000001, 0b10000001, 0b10000111, 0b01111110];   // 12,5 %, 25 %, 50 % y 75 %
const DIVISORES_RUIDO = [8, 16, 32, 48, 64, 80, 96, 112];
// Bits que se leen siempre en 1 en FF10-FF26 (los registros de solo escritura)
const LECTURA_SONIDO = [0x80, 0x3F, 0x00, 0xFF, 0xBF, 0xFF, 0x3F, 0x00, 0xFF, 0xBF, 0x7F, 0xFF, 0x9F, 0xFF, 0xBF,
    0xFF, 0xFF, 0x00, 0x00, 0xBF, 0x00, 0x00, 0x70];

class Sonido {
    constructor() {
        this.regs = new Uint8Array(0x30);   // FF10-FF3F; desde FF30, la forma de onda del canal 3
        [0x80, 0xBF, 0xF3, 0xFF, 0xBF, 0xFF, 0x3F, 0x00, 0xFF, 0xBF, 0x7F, 0xFF, 0x9F, 0xFF, 0xBF, 0xFF, 0xFF, 0x00, 0x00, 0xBF, 0x77, 0xF3]
            .forEach((v, i) => { this.regs[i] = v; });   // valores al terminar el arranque de la consola
        this.encendido = true;
        this.color = false;   // la Game Boy Color borra también el largo de las notas al apagar el sonido
        this.canales = [0, 1, 2, 3].map(() => ({ activo: false, largo: 0, volumen: 0, envTimer: 0, timer: 0, pos: 0, lfsr: 0x7FFF }));
        this.barrido = { timer: 0, activo: false, sombra: 0, conResta: false };
        this.paso = 0; this.ciclosSecuenciador = 0;
        this.configurar(48000);
        this.buffer = new Float32Array(16384);   // muestras izquierda/derecha intercaladas, hasta que la página las pide
        this.cantidad = 0;
        this.entradaAnterior = [0, 0]; this.salidaAnterior = [0, 0];
    }

    // Muestras por segundo de la placa de sonido de la PC
    configurar(tasa) {
        this.ciclosPorMuestra = RELOJ / tasa;
        this.ciclosMuestra = 0; this.sumaI = 0; this.sumaD = 0;
    }

    // Devuelve las muestras generadas desde la última vez y vacía la cola
    tomar() {
        const muestras = this.buffer.slice(0, this.cantidad);
        this.cantidad = 0;
        return muestras;
    }

    // Registro k (0-4) del canal c: NRc0..NRc4
    nr(c, k) { return this.regs[c * 5 + k]; }
    frecuencia(c) { return ((this.nr(c, 4) & 7) << 8) | this.nr(c, 3); }
    dacEncendido(c) { return c === 2 ? !!(this.nr(2, 0) & 0x80) : !!(this.nr(c, 2) & 0xF8); }

    // Ciclos entre cada paso de la forma de onda del canal
    periodo(c) {
        if (c < 2) return (2048 - this.frecuencia(c)) * 4;
        if (c === 2) return (2048 - this.frecuencia(2)) * 2;
        const nr43 = this.nr(3, 3);
        return DIVISORES_RUIDO[nr43 & 7] << (nr43 >> 4);
    }

    leer(dir) {
        const i = dir - 0xFF10;
        if (dir >= 0xFF30) return this.regs[i];   // shortcut: con el canal 3 sonando la consola real cambia esta lectura según el ciclo exacto; ningún juego común lo usa
        if (dir === 0xFF26) return 0x70 | (this.encendido ? 0x80 : 0) | this.canales.reduce((b, ch, c) => b | (ch.activo ? 1 << c : 0), 0);
        if (dir > 0xFF26) return 0xFF;
        return this.regs[i] | LECTURA_SONIDO[i];
    }

    escribir(dir, v) {
        const i = dir - 0xFF10;
        if (dir >= 0xFF30) { this.regs[i] = v; return; }
        if (dir === 0xFF26) {
            if (!(v & 0x80) && this.encendido) {   // apagar el sonido borra sus registros (el largo de las notas queda)
                this.regs.fill(0, 0, 0x16);
                this.canales.forEach(ch => { ch.activo = false; ch.pos = 0; if (this.color) ch.largo = 0; });
            } else if ((v & 0x80) && !this.encendido) {
                this.paso = 0;
            }
            this.encendido = !!(v & 0x80);
            return;
        }
        if (dir > 0xFF25 || i >= 0x14 && !this.encendido) return;
        if (i >= 0x14) { this.regs[i] = v; return; }   // FF24 y FF25: volumen general y a qué parlante va cada canal
        const c = Math.floor(i / 5), k = i % 5, ch = this.canales[c];
        if (!this.encendido) {
            // Apagado, la Game Boy clásica solo acepta el largo de las notas
            if (k === 1 && !this.color) ch.largo = c === 2 ? 256 - v : 64 - (v & 0x3F);
            return;
        }
        const antes = this.regs[i];
        this.regs[i] = v;
        if (k === 1) ch.largo = c === 2 ? 256 - v : 64 - (v & 0x3F);
        if (c === 0 && k === 0 && this.barrido.conResta && !(v & 0x08)) this.canales[0].activo = false;   // quitar la resta después de usarla apaga el canal
        if (!this.dacEncendido(c)) ch.activo = false;
        if (k === 4) {
            // Si el próximo paso del secuenciador no descuenta largo, activar el largo descuenta uno enseguida
            const sinDescuentoProximo = this.paso & 1;
            if (sinDescuentoProximo && !(antes & 0x40) && (v & 0x40) && ch.largo > 0 && --ch.largo === 0 && !(v & 0x80)) ch.activo = false;
            if (v & 0x80) {
                const sinLargo = ch.largo === 0;
                this.disparar(c);
                if (sinLargo && (v & 0x40) && sinDescuentoProximo) ch.largo--;
            }
        }
    }

    // El juego (re)inicia una nota en el canal c
    disparar(c) {
        const ch = this.canales[c];
        ch.activo = this.dacEncendido(c);
        if (ch.largo === 0) ch.largo = c === 2 ? 256 : 64;
        ch.timer = this.periodo(c);
        ch.volumen = this.nr(c, 2) >> 4;
        ch.envTimer = (this.nr(c, 2) & 7) || 8;
        if (c === 2) ch.pos = 0;
        if (c === 3) ch.lfsr = 0x7FFF;
        if (c === 0) {
            const b = this.barrido, nr10 = this.regs[0];
            b.sombra = this.frecuencia(0);
            b.timer = ((nr10 >> 4) & 7) || 8;
            b.activo = !!(nr10 & 0x77);
            b.conResta = false;
            if (nr10 & 7) this.calcularBarrido();
        }
    }

    // Frecuencia siguiente del barrido del canal 1; si se pasa de 2047, el canal se apaga
    calcularBarrido() {
        const b = this.barrido, nr10 = this.regs[0];
        const cambio = b.sombra >> (nr10 & 7);
        const nueva = nr10 & 0x08 ? b.sombra - cambio : b.sombra + cambio;
        if (nr10 & 0x08) b.conResta = true;
        if (nueva > 2047) this.canales[0].activo = false;
        return nueva;
    }

    // Secuenciador de 512 Hz: largo de las notas (256 Hz), barrido (128 Hz) y volumen que sube o baja (64 Hz)
    secuenciar() {
        const paso = this.paso;
        this.paso = (paso + 1) & 7;
        if (!(paso & 1)) {
            this.canales.forEach((ch, c) => {
                if ((this.nr(c, 4) & 0x40) && ch.largo > 0 && --ch.largo === 0) ch.activo = false;
            });
        }
        if (paso === 2 || paso === 6) {
            const b = this.barrido, nr10 = this.regs[0], periodo = (nr10 >> 4) & 7;
            if (--b.timer <= 0) {
                b.timer = periodo || 8;
                if (b.activo && periodo) {
                    const nueva = this.calcularBarrido();
                    if (nueva <= 2047 && (nr10 & 7)) {
                        b.sombra = nueva;
                        this.regs[3] = nueva & 0xFF;
                        this.regs[4] = (this.regs[4] & 0xF8) | (nueva >> 8);
                        this.calcularBarrido();
                    }
                }
            }
        }
        if (paso === 7) {
            for (const c of [0, 1, 3]) {
                const ch = this.canales[c], nrx2 = this.nr(c, 2), periodo = nrx2 & 7;
                if (!periodo || --ch.envTimer > 0) continue;
                ch.envTimer = periodo;
                if ((nrx2 & 0x08) && ch.volumen < 15) ch.volumen++;
                else if (!(nrx2 & 0x08) && ch.volumen > 0) ch.volumen--;
            }
        }
    }

    // Nivel actual del canal c, de 0 a 15
    salida(c) {
        const ch = this.canales[c];
        if (!ch.activo || !this.dacEncendido(c)) return 0;
        if (c < 2) return (FORMAS_CUADRADA[this.nr(c, 1) >> 6] >> (7 - ch.pos)) & 1 ? ch.volumen : 0;
        if (c === 2) {
            const byte = this.regs[0x20 + (ch.pos >> 1)], nivel = ch.pos & 1 ? byte & 0x0F : byte >> 4;
            const codigo = (this.nr(2, 2) >> 5) & 3;   // 0 mudo, 1 100 %, 2 50 %, 3 25 %
            return codigo ? nivel >> (codigo - 1) : 0;
        }
        return ch.lfsr & 1 ? 0 : ch.volumen;
    }

    avanzar(ciclos) {
        if (this.encendido) {
            this.ciclosSecuenciador += ciclos;
            while (this.ciclosSecuenciador >= 8192) { this.ciclosSecuenciador -= 8192; this.secuenciar(); }
            for (let c = 0; c < 4; c++) {
                const ch = this.canales[c];
                ch.timer -= ciclos;
                while (ch.timer <= 0) {
                    ch.timer += this.periodo(c);
                    if (c < 2) ch.pos = (ch.pos + 1) & 7;
                    else if (c === 2) ch.pos = (ch.pos + 1) & 31;
                    else {
                        // Ruido: registro de 15 bits (o 7, para un sonido más "metálico")
                        const x = (ch.lfsr ^ (ch.lfsr >> 1)) & 1;
                        ch.lfsr = (ch.lfsr >> 1) | (x << 14);
                        if (this.nr(3, 3) & 0x08) ch.lfsr = (ch.lfsr & ~0x40) | (x << 6);
                    }
                }
            }
        }
        // Mezcla: cada canal va a la izquierda, a la derecha o a los dos, con el volumen general de cada lado
        let izq = 0, der = 0;
        if (this.encendido) {
            const nr51 = this.regs[0x15], nr50 = this.regs[0x14];
            for (let c = 0; c < 4; c++) {
                const nivel = this.salida(c);
                if (nr51 & (0x10 << c)) izq += nivel;
                if (nr51 & (1 << c)) der += nivel;
            }
            izq *= ((nr50 >> 4) & 7) + 1;
            der *= (nr50 & 7) + 1;
        }
        // Cada muestra es el promedio de los ciclos que abarca (suena más limpio que tomar un punto suelto)
        this.sumaI += izq * ciclos; this.sumaD += der * ciclos; this.ciclosMuestra += ciclos;
        if (this.ciclosMuestra >= this.ciclosPorMuestra) {
            this.agregar(this.sumaI / this.ciclosMuestra / 480, this.sumaD / this.ciclosMuestra / 480);   // 480 = 15 × 4 canales × 8
            this.ciclosMuestra -= this.ciclosPorMuestra;
            this.sumaI = izq * this.ciclosMuestra; this.sumaD = der * this.ciclosMuestra;
        }
    }

    // Guarda una muestra quitándole la parte continua (como el capacitor de la consola), para que no haya chasquidos
    agregar(izq, der) {
        if (this.cantidad >= this.buffer.length) return;   // nadie las está pidiendo (pruebas sin sonido)
        const valores = [izq, der];
        for (let lado = 0; lado < 2; lado++) {
            const salida = valores[lado] - this.entradaAnterior[lado] + 0.996 * this.salidaAnterior[lado];
            this.entradaAnterior[lado] = valores[lado];
            this.salidaAnterior[lado] = salida;
            this.buffer[this.cantidad++] = salida;
        }
    }
}

class GameBoy {
    // rom: los bytes del juego; ramGuardada: la partida guardada (.sav), si hay
    constructor(rom, ramGuardada) {
        if (rom.length < 0x150) throw new Error("El archivo es demasiado chico para ser un juego de Game Boy.");
        this.color = !!(rom[0x143] & 0x80);   // 80: anda en las dos y usa color; C0: solo Game Boy Color
        this.cartucho = new Cartucho(rom, ramGuardada);
        this.vram = new Uint8Array(0x4000);   // 2 bancos de 8 KB (el segundo solo en la Color)
        this.wram = new Uint8Array(0x8000);   // 8 bancos de 4 KB (la clásica usa los 2 primeros)
        this.oam = new Uint8Array(0xA0);
        this.hram = new Uint8Array(0x7F);
        this.pantalla = new Uint8ClampedArray(ANCHO * ALTO * 4);   // RGBA, lista para un canvas
        this.indices = new Uint8Array(ANCHO * ALTO);               // tono 0-3 de cada punto (para las pruebas)
        this.fondoLinea = new Uint8Array(ANCHO);
        this.ocupado = new Uint8Array(ANCHO);
        this.prioridadFondo = new Uint8Array(ANCHO);
        this.serie = "";   // lo que el juego manda por el cable link (las ROMs de prueba escriben ahí)
        this.colores = COLORES;
        this.sonido = new Sonido();
        this.sonido.color = this.color;

        // Estado en que la consola deja todo al terminar su arranque (sin la ROM de arranque de Nintendo)
        this.a = 0x01; this.f = 0xB0; this.b = 0x00; this.c = 0x13;
        this.d = 0x00; this.e = 0xD8; this.h = 0x01; this.l = 0x4D;
        if (this.color) {   // A = 11 es como los juegos saben que están en una Game Boy Color
            this.a = 0x11; this.f = 0x80; this.c = 0x00; this.d = 0xFF; this.e = 0x56; this.h = 0x00; this.l = 0x0D;
        }
        this.sp = 0xFFFE; this.pc = 0x0100;
        this.ime = false; this.eiPendiente = false; this.eiActivando = false; this.detenido = false;
        this.ie = 0; this.if_ = 0x01;
        this.contador = 0xABCC; this.tima = 0; this.tma = 0; this.tac = 0;
        this.p1 = 0x30; this.teclas = 0xFF; this.sb = 0; this.sc = 0;
        this.lcdc = 0x91; this.stat = 0; this.scy = 0; this.scx = 0; this.ly = 0; this.lyc = 0;
        this.bgp = 0xFC; this.obp0 = 0xFF; this.obp1 = 0xFF; this.wy = 0; this.wx = 0;
        this.modo = 2; this.puntos = 0; this.lineaVentana = 0; this.lineaStat = false;
        this.ciclosCuadro = 0; this.bugHalt = false;
        this.dmaActivo = false; this.dmaRegistro = 0xFF; this.dmaOrigen = 0; this.dmaPos = 0; this.dmaCiclos = 0;
        // Solo Game Boy Color: bancos de VRAM y WRAM, paletas (64 bytes cada una, 15 bits por color), doble velocidad y HDMA
        this.vbk = 0; this.svbk = 1;
        this.paletasFondo = new Uint8Array(64).fill(0xFF); this.paletasSprites = new Uint8Array(64).fill(0xFF);
        this.bcps = 0; this.ocps = 0;
        this.dobleVelocidad = false; this.key1 = 0; this.ciclosPausa = 0;
        this.hdmaOrigen = 0; this.hdmaDestino = 0; this.hdmaRestante = 0; this.hdmaActivo = false;
        for (let i = 0; i < ANCHO * ALTO; i++) this.pintar(i, 0);
    }

    // RAM del cartucho para guardar en un .sav, o null si el juego no guarda partidas
    partida() {
        const c = this.cartucho;
        if (c.conReloj) {
            const todo = new Uint8Array(c.ram.length + 48);
            todo.set(c.ram); todo.set(c.datosReloj(), c.ram.length);
            return todo;
        }
        return c.conBateria && c.ram.length ? c.ram : null;
    }

    // Cambia los 4 colores (de claro a oscuro) y repinta la imagen actual
    ponerPaleta(colores) {
        this.colores = colores;
        if (this.color) return;   // los juegos a color traen sus propias paletas
        for (let i = 0; i < ANCHO * ALTO; i++) this.pintar(i, this.indices[i]);
    }

    // Aprieta o suelta un botón (nombres de BOTONES)
    boton(nombre, apretado) {
        const bit = 1 << BOTONES[nombre];
        if (apretado) {
            if (this.teclas & bit) this.if_ |= 0x10;   // interrupción de botones al apretar
            this.teclas &= ~bit;
        } else {
            this.teclas |= bit;
        }
    }

    // Emula un cuadro completo (1/60 s) y deja la imagen en this.pantalla
    cuadro() {
        while (this.ciclosCuadro < CICLOS_POR_CUADRO) this.ciclosCuadro += this.paso();
        this.ciclosCuadro -= CICLOS_POR_CUADRO;
        return this.pantalla;
    }

    // ---------- Memoria ----------

    // Lectura del procesador: mientras se copian los sprites, solo ve la HRAM y los registros
    leer(dir) {
        if (this.dmaActivo && dir < 0xFF00) return 0xFF;
        return this.leerBus(dir);
    }

    leerBus(dir) {
        if (dir < 0x8000) return this.cartucho.leerRom(dir);
        if (dir < 0xA000) return this.vram[this.vbk * 0x2000 + dir - 0x8000];
        if (dir < 0xC000) return this.cartucho.leerRam(dir);
        if (dir < 0xFE00) return this.wram[this.posicionWram(dir)];
        if (dir < 0xFEA0) return this.oam[dir - 0xFE00];
        if (dir < 0xFF00) return 0xFF;
        if (dir < 0xFF80) return this.leerIo(dir);
        if (dir < 0xFFFF) return this.hram[dir - 0xFF80];
        return this.ie;
    }

    escribir(dir, v) {
        v &= 0xFF;
        if (dir < 0x8000) this.cartucho.escribirRom(dir, v);
        else if (dir < 0xA000) this.vram[this.vbk * 0x2000 + dir - 0x8000] = v;
        else if (dir < 0xC000) this.cartucho.escribirRam(dir, v);
        else if (dir < 0xFE00) this.wram[this.posicionWram(dir)] = v;
        else if (dir < 0xFEA0) { if (!this.dmaActivo) this.oam[dir - 0xFE00] = v; }
        else if (dir < 0xFF00) { /* zona sin uso */ }
        else if (dir < 0xFF80) this.escribirIo(dir, v);
        else if (dir < 0xFFFF) this.hram[dir - 0xFF80] = v;
        else this.ie = v;
    }

    // C000-CFFF es el banco 0 y D000-DFFF el elegido en SVBK; E000-FDFF es una copia espejo
    posicionWram(dir) {
        const d = (dir - 0xC000) & 0x1FFF;
        return d < 0x1000 ? d : this.svbk * 0x1000 + d - 0x1000;
    }

    leer16(dir) { return this.leer(dir) | (this.leer((dir + 1) & 0xFFFF) << 8); }
    escribir16(dir, v) { this.escribir(dir, v & 0xFF); this.escribir((dir + 1) & 0xFFFF, v >> 8); }

    // Registros de hardware (FF00-FF7F)
    leerIo(dir) {
        switch (dir) {
            case 0xFF00: {
                let bajos = 0x0F;
                if (!(this.p1 & 0x10)) bajos &= this.teclas & 0x0F;          // flechas
                if (!(this.p1 & 0x20)) bajos &= (this.teclas >> 4) & 0x0F;   // A, B, Select, Start
                return 0xC0 | this.p1 | bajos;
            }
            case 0xFF01: return this.sb;
            case 0xFF02: return this.sc | 0x7E;
            case 0xFF04: return this.contador >> 8;
            case 0xFF05: return this.tima;
            case 0xFF06: return this.tma;
            case 0xFF07: return this.tac | 0xF8;
            case 0xFF0F: return this.if_ | 0xE0;
            case 0xFF40: return this.lcdc;
            case 0xFF41: return 0x80 | this.stat | (this.ly === this.lyc ? 4 : 0) | ((this.lcdc & 0x80) ? this.modo : 0);
            case 0xFF42: return this.scy;
            case 0xFF43: return this.scx;
            case 0xFF44: return this.ly;
            case 0xFF45: return this.lyc;
            case 0xFF46: return this.dmaRegistro;
            case 0xFF47: return this.bgp;
            case 0xFF48: return this.obp0;
            case 0xFF49: return this.obp1;
            case 0xFF4A: return this.wy;
            case 0xFF4B: return this.wx;
        }
        if (dir >= 0xFF10 && dir < 0xFF40) return this.sonido.leer(dir);
        if (this.color) {
            switch (dir) {
                case 0xFF4D: return 0x7E | (this.dobleVelocidad ? 0x80 : 0) | this.key1;
                case 0xFF4F: return 0xFE | this.vbk;
                case 0xFF55: return (this.hdmaActivo ? 0 : 0x80) | ((this.hdmaRestante - 1) & 0x7F);
                case 0xFF68: return this.bcps | 0x40;
                case 0xFF69: return this.paletasFondo[this.bcps & 0x3F];
                case 0xFF6A: return this.ocps | 0x40;
                case 0xFF6B: return this.paletasSprites[this.ocps & 0x3F];
                case 0xFF70: return 0xF8 | this.svbk;
            }
        }
        return 0xFF;
    }

    escribirIo(dir, v) {
        switch (dir) {
            case 0xFF00: this.p1 = v & 0x30; return;
            case 0xFF01: this.sb = v; return;
            case 0xFF02:
                // Sin otra consola: si esta marca el ritmo (bit 0), el byte "sale" enseguida y vuelve FF;
                // si espera el ritmo de la otra, la transferencia nunca termina, como en la consola real
                if ((v & 0x81) === 0x81) { this.serie += String.fromCharCode(this.sb); this.sb = 0xFF; this.if_ |= 0x08; }
                this.sc = (v & 0x81) === 0x81 ? v & 0x7F : v;
                return;
            case 0xFF04:
                if (this.tac & 4 && this.contador & this.bitTimer()) this.subirTima();   // al ponerse en 0 puede bajar el bit que mira el temporizador
                this.contador = 0;
                return;
            case 0xFF05: this.tima = v; return;
            case 0xFF06: this.tma = v; return;
            case 0xFF07: this.tac = v & 7; return;
            case 0xFF0F: this.if_ = v & 0x1F; return;
            case 0xFF40: {
                const antes = this.lcdc;
                this.lcdc = v;
                if ((antes & 0x80) && !(v & 0x80)) { this.ly = 0; this.modo = 0; this.puntos = 0; this.lineaVentana = 0; }
                else if (!(antes & 0x80) && (v & 0x80)) { this.modo = 2; this.puntos = 0; }
                this.revisarStat();
                return;
            }
            case 0xFF41: this.stat = v & 0x78; this.revisarStat(); return;
            case 0xFF42: this.scy = v; return;
            case 0xFF43: this.scx = v; return;
            case 0xFF45: this.lyc = v; this.revisarStat(); return;
            case 0xFF46:
                // Copia 160 bytes a la OAM (sprites), uno cada 4 ciclos
                this.dmaRegistro = v; this.dmaOrigen = v << 8; this.dmaPos = 0; this.dmaCiclos = 0; this.dmaActivo = true;
                return;
            case 0xFF47: this.bgp = v; return;
            case 0xFF48: this.obp0 = v; return;
            case 0xFF49: this.obp1 = v; return;
            case 0xFF4A: this.wy = v; return;
            case 0xFF4B: this.wx = v; return;
        }
        if (dir >= 0xFF10 && dir < 0xFF40) { this.sonido.escribir(dir, v); return; }
        if (!this.color) return;
        switch (dir) {
            case 0xFF4D: this.key1 = v & 1; return;   // pide doble velocidad: se cambia con la próxima instrucción STOP
            case 0xFF4F: this.vbk = v & 1; return;
            case 0xFF51: this.hdmaOrigen = (this.hdmaOrigen & 0x00F0) | (v << 8); return;
            case 0xFF52: this.hdmaOrigen = (this.hdmaOrigen & 0xFF00) | (v & 0xF0); return;
            case 0xFF53: this.hdmaDestino = (this.hdmaDestino & 0x00F0) | ((v & 0x1F) << 8); return;
            case 0xFF54: this.hdmaDestino = (this.hdmaDestino & 0x1F00) | (v & 0xF0); return;
            case 0xFF55:
                // Copia a la VRAM de a 16 bytes: toda junta (bit 7 en 0) o un bloque en cada pausa de línea (bit 7 en 1)
                if (this.hdmaActivo && !(v & 0x80)) { this.hdmaActivo = false; return; }   // cortar la copia por líneas
                this.hdmaRestante = (v & 0x7F) + 1;
                if (v & 0x80) { this.hdmaActivo = true; return; }
                this.ciclosPausa += this.hdmaRestante * (this.dobleVelocidad ? 64 : 32);   // el procesador espera mientras copia
                while (this.hdmaRestante) this.copiarBloqueHdma();
                return;
            case 0xFF68: this.bcps = v & 0xBF; return;
            case 0xFF69: this.paletasFondo[this.bcps & 0x3F] = v; if (this.bcps & 0x80) this.bcps = 0x80 | ((this.bcps + 1) & 0x3F); return;
            case 0xFF6A: this.ocps = v & 0xBF; return;
            case 0xFF6B: this.paletasSprites[this.ocps & 0x3F] = v; if (this.ocps & 0x80) this.ocps = 0x80 | ((this.ocps + 1) & 0x3F); return;
            case 0xFF70: this.svbk = (v & 7) || 1; return;
        }
    }

    copiarBloqueHdma() {
        for (let i = 0; i < 16; i++) {
            this.vram[this.vbk * 0x2000 + ((this.hdmaDestino + i) & 0x1FFF)] = this.leerBus((this.hdmaOrigen + i) & 0xFFFF);
        }
        this.hdmaOrigen = (this.hdmaOrigen + 16) & 0xFFFF;
        this.hdmaDestino = (this.hdmaDestino + 16) & 0x1FFF;
        if (--this.hdmaRestante === 0) this.hdmaActivo = false;
    }

    avanzarDma(ciclos) {
        if (!this.dmaActivo) return;
        this.dmaCiclos += ciclos;
        while (this.dmaCiclos >= 4 && this.dmaPos < 0xA0) {
            this.oam[this.dmaPos] = this.leerBus(this.dmaOrigen + this.dmaPos);
            this.dmaPos++; this.dmaCiclos -= 4;
        }
        if (this.dmaPos >= 0xA0) this.dmaActivo = false;
    }

    // ---------- Temporizador ----------

    // Bit del contador interno cuya bajada suma 1 a TIMA (según la velocidad elegida en TAC)
    bitTimer() { return [1 << 9, 1 << 3, 1 << 5, 1 << 7][this.tac & 3]; }

    subirTima() {
        if (this.tima === 0xFF) { this.tima = this.tma; this.if_ |= 0x04; }
        else this.tima++;
    }

    avanzarTimer(ciclos) {
        for (let i = 0; i < ciclos; i += 4) {
            const antes = this.contador;
            this.contador = (this.contador + 4) & 0xFFFF;
            if (this.tac & 4) {
                const bit = this.bitTimer();
                if ((antes & bit) && !(this.contador & bit)) this.subirTima();
            }
        }
    }

    // ---------- Pantalla ----------

    // Pide la interrupción de STAT cuando alguna de sus condiciones pasa de falsa a verdadera
    revisarStat() {
        const encendida = this.lcdc & 0x80;
        const linea = !!encendida && (
            ((this.stat & 0x40) && this.ly === this.lyc) ||
            ((this.stat & 0x08) && this.modo === 0) ||
            ((this.stat & 0x10) && this.modo === 1) ||
            ((this.stat & 0x20) && this.modo === 2));
        if (linea && !this.lineaStat) this.if_ |= 0x02;
        this.lineaStat = linea;
    }

    // Cada línea: 80 ciclos buscando sprites (modo 2), 172 dibujando (3) y el resto en pausa (0); 10 líneas de VBlank (1)
    avanzarPpu(ciclos) {
        if (!(this.lcdc & 0x80)) return;
        this.puntos += ciclos;
        for (;;) {
            if (this.modo === 2) {
                if (this.puntos < 80) return;
                this.puntos -= 80; this.modo = 3;
            } else if (this.modo === 3) {
                if (this.puntos < 172) return;
                this.puntos -= 172; this.modo = 0;
                if (this.color) this.dibujarLineaColor(); else this.dibujarLinea();
                if (this.hdmaActivo) this.copiarBloqueHdma();   // shortcut: no frena al procesador esos ciclos; ajustarlo si algún juego se desfasa
            } else if (this.modo === 0) {
                if (this.puntos < 204) return;
                this.puntos -= 204; this.ly++;
                if (this.ly === ALTO) { this.modo = 1; this.if_ |= 0x01; }
                else this.modo = 2;
            } else {
                if (this.puntos < 456) return;
                this.puntos -= 456; this.ly++;
                if (this.ly > 153) { this.ly = 0; this.lineaVentana = 0; this.modo = 2; }
            }
            this.revisarStat();
        }
    }

    pintar(i, tono) {
        const c = this.colores[tono];
        this.indices[i] = tono;
        this.pantalla[i * 4] = c[0]; this.pantalla[i * 4 + 1] = c[1]; this.pantalla[i * 4 + 2] = c[2]; this.pantalla[i * 4 + 3] = 255;
    }

    // Punto i con el color número n de una paleta de la Game Boy Color (15 bits: 5 de rojo, verde y azul)
    pintarColor(i, paletas, n) {
        const c = paletas[n * 2] | (paletas[n * 2 + 1] << 8);
        const r = c & 31, g = (c >> 5) & 31, b = (c >> 10) & 31;
        this.pantalla[i * 4] = (r << 3) | (r >> 2); this.pantalla[i * 4 + 1] = (g << 3) | (g >> 2);
        this.pantalla[i * 4 + 2] = (b << 3) | (b >> 2); this.pantalla[i * 4 + 3] = 255;
    }

    // Color (0-3) de un punto de un tile en la VRAM
    puntoTile(dirTile, fila, columna) {
        const lo = this.vram[dirTile + fila * 2], hi = this.vram[dirTile + fila * 2 + 1];
        const bit = 7 - columna;
        return (((hi >> bit) & 1) << 1) | ((lo >> bit) & 1);
    }

    dibujarLinea() {
        const y = this.ly, base = y * ANCHO, lcdc = this.lcdc;

        // Fondo y ventana
        const ventana = (lcdc & 0x01) && (lcdc & 0x20) && this.wy <= y && this.wx <= 166;
        const inicioVentana = this.wx - 7;
        for (let x = 0; x < ANCHO; x++) {
            let tono = 0;
            if (lcdc & 0x01) {
                let px, py, mapa;
                if (ventana && x >= inicioVentana) { px = x - inicioVentana; py = this.lineaVentana; mapa = lcdc & 0x40 ? 0x1C00 : 0x1800; }
                else { px = (x + this.scx) & 0xFF; py = (y + this.scy) & 0xFF; mapa = lcdc & 0x08 ? 0x1C00 : 0x1800; }
                const num = this.vram[mapa + (py >> 3) * 32 + (px >> 3)];
                // Los tiles del fondo se numeran 0-255 desde 8000, o -128..127 alrededor de 9000
                const dirTile = lcdc & 0x10 ? num * 16 : 0x1000 + ((num << 24) >> 24) * 16;
                tono = this.puntoTile(dirTile, py & 7, px & 7);
            }
            this.fondoLinea[x] = tono;
            this.pintar(base + x, (this.bgp >> (tono * 2)) & 3);
        }
        if (ventana && inicioVentana < ANCHO) this.lineaVentana++;

        // Sprites: hasta 10 por línea; gana el de menor X y, si empatan, el primero en la OAM
        if (!(lcdc & 0x02)) return;
        const alto = lcdc & 0x04 ? 16 : 8;
        const elegidos = [];
        for (let i = 0; i < 40 && elegidos.length < 10; i++) {
            const sy = this.oam[i * 4] - 16;
            if (y >= sy && y < sy + alto) elegidos.push(i);
        }
        elegidos.sort((p, q) => (this.oam[p * 4 + 1] - this.oam[q * 4 + 1]) || (p - q));
        this.ocupado.fill(0);
        for (const i of elegidos) {
            const sy = this.oam[i * 4] - 16, sx = this.oam[i * 4 + 1] - 8, atr = this.oam[i * 4 + 3];
            let tile = this.oam[i * 4 + 2], fila = y - sy;
            if (atr & 0x40) fila = alto - 1 - fila;
            if (alto === 16) tile &= 0xFE;
            const paleta = atr & 0x10 ? this.obp1 : this.obp0;
            for (let c = 0; c < 8; c++) {
                const x = sx + c;
                if (x < 0 || x >= ANCHO || this.ocupado[x]) continue;
                const tono = this.puntoTile(tile * 16, fila, atr & 0x20 ? 7 - c : c);
                if (!tono) continue;   // el color 0 de un sprite es transparente
                this.ocupado[x] = 1;
                if ((atr & 0x80) && this.fondoLinea[x]) continue;   // sprite detrás del fondo
                this.pintar(base + x, (paleta >> (tono * 2)) & 3);
            }
        }
    }

    // Línea en la Game Boy Color: cada tile del fondo tiene atributos en el banco 1 (paleta, banco, espejado y prioridad)
    dibujarLineaColor() {
        const y = this.ly, base = y * ANCHO, lcdc = this.lcdc;
        const ventana = (lcdc & 0x20) && this.wy <= y && this.wx <= 166;
        const inicioVentana = this.wx - 7;
        for (let x = 0; x < ANCHO; x++) {
            let px, py, mapa;
            if (ventana && x >= inicioVentana) { px = x - inicioVentana; py = this.lineaVentana; mapa = lcdc & 0x40 ? 0x1C00 : 0x1800; }
            else { px = (x + this.scx) & 0xFF; py = (y + this.scy) & 0xFF; mapa = lcdc & 0x08 ? 0x1C00 : 0x1800; }
            const pos = mapa + (py >> 3) * 32 + (px >> 3);
            const num = this.vram[pos], atr = this.vram[0x2000 + pos];
            const dirTile = (atr & 0x08 ? 0x2000 : 0) + (lcdc & 0x10 ? num * 16 : 0x1000 + ((num << 24) >> 24) * 16);
            const tono = this.puntoTile(dirTile, atr & 0x40 ? 7 - (py & 7) : py & 7, atr & 0x20 ? 7 - (px & 7) : px & 7);
            this.fondoLinea[x] = tono;
            this.prioridadFondo[x] = atr & 0x80;
            this.pintarColor(base + x, this.paletasFondo, (atr & 7) * 4 + tono);
        }
        if (ventana && inicioVentana < ANCHO) this.lineaVentana++;

        // Sprites: hasta 10 por línea; acá gana siempre el primero en la OAM
        if (!(lcdc & 0x02)) return;
        const alto = lcdc & 0x04 ? 16 : 8;
        this.ocupado.fill(0);
        for (let i = 0, cuenta = 0; i < 40 && cuenta < 10; i++) {
            const sy = this.oam[i * 4] - 16;
            if (y < sy || y >= sy + alto) continue;
            cuenta++;
            const sx = this.oam[i * 4 + 1] - 8, atr = this.oam[i * 4 + 3];
            let tile = this.oam[i * 4 + 2], fila = y - sy;
            if (atr & 0x40) fila = alto - 1 - fila;
            if (alto === 16) tile &= 0xFE;
            const dirTile = (atr & 0x08 ? 0x2000 : 0) + tile * 16;
            for (let c = 0; c < 8; c++) {
                const x = sx + c;
                if (x < 0 || x >= ANCHO || this.ocupado[x]) continue;
                const tono = this.puntoTile(dirTile, fila, atr & 0x20 ? 7 - c : c);
                if (!tono) continue;
                this.ocupado[x] = 1;
                // Con el bit 0 de LCDC en 0 los sprites quedan siempre adelante; si no, el fondo puede taparlos
                if ((lcdc & 0x01) && this.fondoLinea[x] && ((atr & 0x80) || this.prioridadFondo[x])) continue;
                this.pintarColor(base + x, this.paletasSprites, (atr & 7) * 4 + tono);
            }
        }
    }

    // ---------- Procesador (Sharp SM83) ----------

    // Ejecuta una instrucción (o atiende una interrupción) y avanza el resto del hardware; devuelve los ciclos usados
    paso() {
        this.eiActivando = this.eiPendiente;   // EI habilita las interrupciones después de la instrucción siguiente
        this.eiPendiente = false;
        let ciclos;
        if (this.detenido) ciclos = 4;
        else {
            const op = this.leer(this.pc);
            // Bug de HALT: tras un HALT que no llegó a detenerse, el procesador lee dos veces el byte siguiente
            if (this.bugHalt) this.bugHalt = false;
            else this.pc = (this.pc + 1) & 0xFFFF;
            ciclos = this.ejecutar(op) + this.ciclosPausa;
            this.ciclosPausa = 0;
        }
        if (this.eiActivando) this.ime = true;

        const pendientes = this.ie & this.if_ & 0x1F;
        if (pendientes) {
            this.detenido = false;   // HALT termina con cualquier interrupción pendiente, aunque IME esté apagado
            if (this.ime) {
                const n = 31 - Math.clz32(pendientes & -pendientes);   // la de número más bajo tiene prioridad
                this.ime = false;
                this.if_ &= ~(1 << n);
                this.push(this.pc);
                this.pc = 0x40 + n * 8;
                ciclos += 20;
            }
        }
        this.avanzarTimer(ciclos);
        this.avanzarDma(ciclos);
        // En doble velocidad el procesador y el temporizador van al doble, pero la pantalla y el sonido no
        const lentos = this.dobleVelocidad ? ciclos >> 1 : ciclos;
        this.avanzarPpu(lentos);
        this.sonido.avanzar(lentos);
        return lentos;
    }

    byte() { const v = this.leer(this.pc); this.pc = (this.pc + 1) & 0xFFFF; return v; }
    palabra() { const v = this.leer16(this.pc); this.pc = (this.pc + 2) & 0xFFFF; return v; }
    push(v) { this.sp = (this.sp - 2) & 0xFFFF; this.escribir16(this.sp, v); }
    pop() { const v = this.leer16(this.sp); this.sp = (this.sp + 2) & 0xFFFF; return v; }

    hl() { return (this.h << 8) | this.l; }
    ponerHl(v) { this.h = (v >> 8) & 0xFF; this.l = v & 0xFF; }

    // Pares de registros por número: 0 BC, 1 DE, 2 HL, 3 SP (o AF en PUSH/POP)
    par(p, conAf) {
        switch (p) {
            case 0: return (this.b << 8) | this.c;
            case 1: return (this.d << 8) | this.e;
            case 2: return this.hl();
            default: return conAf ? (this.a << 8) | this.f : this.sp;
        }
    }
    ponerPar(p, v, conAf) {
        v &= 0xFFFF;
        switch (p) {
            case 0: this.b = v >> 8; this.c = v & 0xFF; break;
            case 1: this.d = v >> 8; this.e = v & 0xFF; break;
            case 2: this.ponerHl(v); break;
            default: if (conAf) { this.a = v >> 8; this.f = v & 0xF0; } else this.sp = v;
        }
    }

    // Registros de 8 bits por número: B C D E H L (HL) A
    reg(i) {
        switch (i) {
            case 0: return this.b; case 1: return this.c; case 2: return this.d; case 3: return this.e;
            case 4: return this.h; case 5: return this.l; case 6: return this.leer(this.hl()); default: return this.a;
        }
    }
    ponerReg(i, v) {
        v &= 0xFF;
        switch (i) {
            case 0: this.b = v; break; case 1: this.c = v; break; case 2: this.d = v; break; case 3: this.e = v; break;
            case 4: this.h = v; break; case 5: this.l = v; break; case 6: this.escribir(this.hl(), v); break; default: this.a = v;
        }
    }

    // Condiciones de saltos: NZ, Z, NC, C
    condicion(cc) {
        switch (cc) {
            case 0: return !(this.f & FZ); case 1: return !!(this.f & FZ);
            case 2: return !(this.f & FC); default: return !!(this.f & FC);
        }
    }

    // Operaciones aritméticas con A: ADD ADC SUB SBC AND XOR OR CP
    alu(op, v) {
        const a = this.a, carry = this.f & FC ? 1 : 0;
        let r;
        switch (op) {
            case 0: r = a + v; this.f = ((r & 0xFF) ? 0 : FZ) | (((a & 0xF) + (v & 0xF)) > 0xF ? FH : 0) | (r > 0xFF ? FC : 0); break;
            case 1: r = a + v + carry; this.f = ((r & 0xFF) ? 0 : FZ) | (((a & 0xF) + (v & 0xF) + carry) > 0xF ? FH : 0) | (r > 0xFF ? FC : 0); break;
            case 2: case 7: r = a - v; this.f = FN | ((r & 0xFF) ? 0 : FZ) | ((a & 0xF) < (v & 0xF) ? FH : 0) | (r < 0 ? FC : 0); break;
            case 3: r = a - v - carry; this.f = FN | ((r & 0xFF) ? 0 : FZ) | ((a & 0xF) < (v & 0xF) + carry ? FH : 0) | (r < 0 ? FC : 0); break;
            case 4: r = a & v; this.f = (r ? 0 : FZ) | FH; break;
            case 5: r = a ^ v; this.f = r ? 0 : FZ; break;
            default: r = a | v; this.f = r ? 0 : FZ;
        }
        if (op !== 7) this.a = r & 0xFF;   // CP compara sin guardar
    }

    // SP + número con signo (ADD SP,e y LD HL,SP+e): las banderas salen de la suma del byte bajo
    spMas(e) {
        const r = (this.sp + ((e << 24) >> 24)) & 0xFFFF;
        this.f = (((this.sp & 0xF) + (e & 0xF)) > 0xF ? FH : 0) | (((this.sp & 0xFF) + e) > 0xFF ? FC : 0);
        return r;
    }

    ejecutar(op) {
        // 40-7F: LD r,r' (76 es HALT)
        if (op >= 0x40 && op < 0x80) {
            if (op === 0x76) {   // HALT: espera una interrupción
                if (this.ime || !(this.ie & this.if_ & 0x1F)) this.detenido = true;
                // Ya hay una interrupción pendiente con IME apagado: no se detiene. Si venía de EI, la atiende y vuelve
                // a este HALT; si no, lee dos veces el byte siguiente (el "bug de HALT")
                else if (this.eiActivando) this.pc = (this.pc - 1) & 0xFFFF;
                else this.bugHalt = true;
                return 4;
            }
            const z = op & 7, y = (op >> 3) & 7;
            this.ponerReg(y, this.reg(z));
            return z === 6 || y === 6 ? 8 : 4;
        }
        // 80-BF: operaciones de A con un registro
        if (op >= 0x80 && op < 0xC0) {
            const z = op & 7;
            this.alu((op >> 3) & 7, this.reg(z));
            return z === 6 ? 8 : 4;
        }
        const z = op & 7, y = (op >> 3) & 7, p = y >> 1, q = y & 1;
        if (op < 0x40) {
            switch (z) {
                case 0:
                    if (y === 0) return 4;                                                      // NOP
                    if (y === 1) { this.escribir16(this.palabra(), this.sp); return 20; }       // LD (a16),SP
                    if (y === 2) {                                                              // STOP
                        this.byte();
                        if (this.color && this.key1) { this.dobleVelocidad = !this.dobleVelocidad; this.key1 = 0; this.contador = 0; }
                        return 4;
                    }
                    {
                        const e = (this.byte() << 24) >> 24;                                    // JR / JR cc
                        if (y === 3 || this.condicion(y - 4)) { this.pc = (this.pc + e) & 0xFFFF; return 12; }
                        return 8;
                    }
                case 1:
                    if (!q) { this.ponerPar(p, this.palabra()); return 12; }                    // LD rr,d16
                    {
                        const hl = this.hl(), v = this.par(p), r = hl + v;                       // ADD HL,rr
                        this.f = (this.f & FZ) | (((hl & 0xFFF) + (v & 0xFFF)) > 0xFFF ? FH : 0) | (r > 0xFFFF ? FC : 0);
                        this.ponerHl(r);
                        return 8;
                    }
                case 2: {
                    // LD (BC)/(DE)/(HL+)/(HL-) con A, en los dos sentidos
                    const hl = this.hl();
                    const dir = p === 0 ? this.par(0) : p === 1 ? this.par(1) : hl;
                    if (q) this.a = this.leer(dir); else this.escribir(dir, this.a);
                    if (p === 2) this.ponerHl(hl + 1); else if (p === 3) this.ponerHl(hl - 1);
                    return 8;
                }
                case 3: this.ponerPar(p, this.par(p) + (q ? -1 : 1)); return 8;                 // INC/DEC rr
                case 4: {                                                                        // INC r
                    const v = (this.reg(y) + 1) & 0xFF;
                    this.ponerReg(y, v);
                    this.f = (this.f & FC) | (v ? 0 : FZ) | ((v & 0xF) === 0 ? FH : 0);
                    return y === 6 ? 12 : 4;
                }
                case 5: {                                                                        // DEC r
                    const v = (this.reg(y) - 1) & 0xFF;
                    this.ponerReg(y, v);
                    this.f = (this.f & FC) | FN | (v ? 0 : FZ) | ((v & 0xF) === 0xF ? FH : 0);
                    return y === 6 ? 12 : 4;
                }
                case 6: this.ponerReg(y, this.byte()); return y === 6 ? 12 : 8;                 // LD r,d8
                default: {
                    const a = this.a, carry = this.f & FC ? 1 : 0;
                    switch (y) {
                        case 0: this.a = ((a << 1) | (a >> 7)) & 0xFF; this.f = a & 0x80 ? FC : 0; break;     // RLCA
                        case 1: this.a = (a >> 1) | ((a & 1) << 7); this.f = a & 1 ? FC : 0; break;           // RRCA
                        case 2: this.a = ((a << 1) | carry) & 0xFF; this.f = a & 0x80 ? FC : 0; break;        // RLA
                        case 3: this.a = (a >> 1) | (carry << 7); this.f = a & 1 ? FC : 0; break;             // RRA
                        case 4: {                                                                              // DAA: ajusta A a decimal
                            let r = a, c = carry;
                            if (!(this.f & FN)) {
                                if (c || r > 0x99) { r += 0x60; c = 1; }
                                if ((this.f & FH) || (r & 0x0F) > 9) r += 0x06;
                            } else {
                                if (c) r -= 0x60;
                                if (this.f & FH) r -= 0x06;
                            }
                            this.a = r & 0xFF;
                            this.f = (this.f & FN) | (this.a ? 0 : FZ) | (c ? FC : 0);
                            break;
                        }
                        case 5: this.a = a ^ 0xFF; this.f |= FN | FH; break;                                   // CPL
                        case 6: this.f = (this.f & FZ) | FC; break;                                            // SCF
                        default: this.f = (this.f & FZ) | (carry ? 0 : FC);                                    // CCF
                    }
                    return 4;
                }
            }
        }
        switch (z) {
            case 0:
                if (y < 4) { if (this.condicion(y)) { this.pc = this.pop(); return 20; } return 8; }    // RET cc
                if (y === 4) { this.escribir(0xFF00 | this.byte(), this.a); return 12; }               // LDH (a8),A
                if (y === 5) { this.sp = this.spMas(this.byte()); return 16; }                          // ADD SP,e
                if (y === 6) { this.a = this.leer(0xFF00 | this.byte()); return 12; }                  // LDH A,(a8)
                this.ponerHl(this.spMas(this.byte())); return 12;                                       // LD HL,SP+e
            case 1:
                if (!q) { this.ponerPar(p, this.pop(), true); return 12; }                              // POP
                if (p === 0) { this.pc = this.pop(); return 16; }                                        // RET
                if (p === 1) { this.pc = this.pop(); this.ime = true; return 16; }                      // RETI
                if (p === 2) { this.pc = this.hl(); return 4; }                                         // JP HL
                this.sp = this.hl(); return 8;                                                           // LD SP,HL
            case 2:
                if (y < 4) { const d = this.palabra(); if (this.condicion(y)) { this.pc = d; return 16; } return 12; }   // JP cc
                if (y === 4) { this.escribir(0xFF00 | this.c, this.a); return 8; }                     // LD (C),A
                if (y === 5) { this.escribir(this.palabra(), this.a); return 16; }                     // LD (a16),A
                if (y === 6) { this.a = this.leer(0xFF00 | this.c); return 8; }                        // LD A,(C)
                this.a = this.leer(this.palabra()); return 16;                                          // LD A,(a16)
            case 3:
                if (y === 0) { this.pc = this.palabra(); return 16; }                                   // JP
                if (y === 1) return this.ejecutarCb(this.byte());
                if (y === 6) { this.ime = false; this.eiPendiente = false; this.eiActivando = false; return 4; }   // DI
                if (y === 7) { this.eiPendiente = true; return 4; }                                     // EI
                return 4;   // códigos que no existen: la consola se colgaría; acá se ignoran
            case 4:
                if (y < 4) { const d = this.palabra(); if (this.condicion(y)) { this.push(this.pc); this.pc = d; return 24; } return 12; }   // CALL cc
                return 4;
            case 5:
                if (!q) { this.push(this.par(p, true)); return 16; }                                    // PUSH
                if (p === 0) { const d = this.palabra(); this.push(this.pc); this.pc = d; return 24; }  // CALL
                return 4;
            case 6: this.alu(y, this.byte()); return 8;                                                 // operación con d8
            default: this.push(this.pc); this.pc = y * 8; return 16;                                    // RST
        }
    }

    // Instrucciones con prefijo CB: rotaciones, desplazamientos y operaciones de un bit
    ejecutarCb(op) {
        const z = op & 7, y = (op >> 3) & 7, x = op >> 6;
        const v = this.reg(z);
        if (x === 1) {                                                                                   // BIT
            this.f = (this.f & FC) | FH | ((v >> y) & 1 ? 0 : FZ);
            return z === 6 ? 12 : 8;
        }
        let r;
        if (x === 2) r = v & ~(1 << y);                                                                 // RES
        else if (x === 3) r = v | (1 << y);                                                             // SET
        else {
            const carry = this.f & FC ? 1 : 0;
            let c;
            switch (y) {
                case 0: c = v >> 7; r = (v << 1) | c; break;              // RLC
                case 1: c = v & 1; r = (v >> 1) | (c << 7); break;        // RRC
                case 2: c = v >> 7; r = (v << 1) | carry; break;          // RL
                case 3: c = v & 1; r = (v >> 1) | (carry << 7); break;    // RR
                case 4: c = v >> 7; r = v << 1; break;                    // SLA
                case 5: c = v & 1; r = (v >> 1) | (v & 0x80); break;      // SRA
                case 6: c = 0; r = ((v & 0x0F) << 4) | (v >> 4); break;   // SWAP
                default: c = v & 1; r = v >> 1;                           // SRL
            }
            r &= 0xFF;
            this.f = (r ? 0 : FZ) | (c ? FC : 0);
        }
        this.ponerReg(z, r);
        return z === 6 ? 16 : 8;
    }
}

GameBoy.ANCHO = ANCHO;
GameBoy.ALTO = ALTO;

if (typeof module !== "undefined" && module.exports) module.exports = GameBoy;
else global.GameBoy = GameBoy;
})(typeof window !== "undefined" ? window : globalThis);
