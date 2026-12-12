'use strict';

/**
 * artzikigol - script de mentira para los tests
 * ------------------------------------------------------------------
 * Escribe el numero de equipo en un fichero, en vez de encender LED.
 * El servidor lo lanza igual que a gol_marcador.py, asi que el test
 * comprueba el camino completo sin Raspberry Pi ni SPI.
 *
 *   ARTZIKIGOL_TEST_LED_OUT=/tmp/led.txt node fake_led.js 1
 *
 * Se queda vivo un rato (como el efecto real, que dura unos 5 s) para
 * que el test pueda comprobar que un gol nuevo mata al anterior.
 */

const fs = require('node:fs');

const salida = process.env.ARTZIKIGOL_TEST_LED_OUT;
const ms = Number(process.env.ARTZIKIGOL_TEST_LED_MS || 1500);

if (salida) {
  fs.appendFileSync(salida, `${process.argv[2] || ''}\n`);
}

setTimeout(() => process.exit(0), ms);
