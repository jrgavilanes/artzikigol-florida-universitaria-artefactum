'use strict';

/**
 * artzikigol - script de mentira para los tests
 * ------------------------------------------------------------------
 * Escribe el numero de equipo en un fichero, en vez de encender LED.
 * El servidor lo lanza igual que a gol_marcador.py, asi el test
 * comprueba el camino completo Raspberry Pi ni SPI.
 *
 *   ARTZIKIGOL_TEST_LED_OUT=/tmp/h.txt node fake_led.js 1
 *
 * Sin numero de equipo hace de fiesta: escribe "fiesta" y se queda
 * vivo hasta que lo maten (entonces escribe "fiesta-off").
 */

const fs = require('node:fs');

const salida = process.env.ARTZIKIGOL_TEST_LED_OUT;
const ms = Number(process.env.ARTZIKIGOL_TEST_LED_MS || 1500);
const etiqueta = process.argv[2] || 'fiesta';

if (salida) {
  fs.appendFileSync(salida, `${etiqueta}\n`);
}

if (salida && etiqueta === 'fiesta') {
  // la fiesta no se acaba sola: se queda hasta que la maten. un listener
  // de señal no mantiene el proceso vivo, asi que hace falta esperar
  setInterval(() => {}, 1000);
  process.on('SIGINT', () => {
    fs.appendFileSync(salida, 'fiesta-off\n');
    process.exit(0);
  });
} else {
  // el efecto del gol dura un rato (como el real, unos 5 s) para que el
  // test pueda comprobar que un gol nuevo mata al anterior
  setTimeout(() => process.exit(0), ms);
}
