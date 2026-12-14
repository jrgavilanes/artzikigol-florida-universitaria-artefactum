'use strict';

/**
 * artzikigol - test de integracion: marcar un gol enciende la tira
 * ------------------------------------------------------------------
 *   npm test
 *
 * El servidor se levanta de verdad, pero en vez de python_led/ usa el
 * script de mentira test/fake_led.js, que anota el equipo en un
 * fichero. Asi se comprueba el camino entero (HTTP -> match -> spawn)
 * sin Raspberry Pi.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// las variables se leen al cargar el servidor: antes de require
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'artzikigol-led-'));
const SALIDA = path.join(DIR, 'equipo.txt');
process.env.ARTZIKIGOL_TEST_LED_OUT = SALIDA;
process.env.ARTZIKIGOL_LED_SCRIPT = path.join(__dirname, 'fake_led.js');
process.env.ARTZIKIGOL_LED_FIESTA_SCRIPT = path.join(__dirname, 'fake_led.js');
process.env.ARTZIKIGOL_LED_PYTHON = process.execPath;
process.env.ARTZIKIGOL_STATE = path.join(DIR, 'state.json');
process.env.PORT = '0';

const { start, stop, server } = require('../server.js');

/** Lineas escritas en el fichero de la tira hasta ahora. */
function leidas() {
  if (!fs.existsSync(SALIDA)) return [];
  const txt = fs.readFileSync(SALIDA, 'utf8').trim();
  return txt ? txt.split('\n') : [];
}

/** Espera a que el fichero tenga al menos n lineas. */
async function esperarLineas(n, ms = 4000) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    if (leidas().length >= n) return leidas();
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`la tira no escribio ${n} lineas (llego a: ${leidas().join(',') || 'nada'})`);
}

/** Espera a que el fichero tenga una linea concreta. */
async function esperarLinea(texto, ms = 4000) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    if (leidas().includes(texto)) return leidas();
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`la tira no escribio "${texto}" (llego a: ${leidas().join(',') || 'nada'})`);
}

/** Marca un gol desde el panel de control. */
async function marcarGol(base, team) {
  const res = await fetch(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'goal', team })
  });
  assert.equal(res.status, 200, `el gol de ${team} deberia aceptarse`);
}

test('marcar un gol lanza el script con el equipo', async (t) => {
  await start();
  t.after(async () => {
    await stop();
    fs.rmSync(DIR, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${server.address().port}`;

  await marcarGol(base, 'home');
  const lineas = await esperarLineas(1);
  assert.equal(lineas[0], '1', 'el local es la mitad 1 de la tira');

  // el efecto sigue corriendo: el siguiente gol lo mata y arranca el suyo
  await marcarGol(base, 'away');
  const todas = await esperarLineas(2);
  assert.deepEqual(todas.slice(0, 2), ['1', '2'], 'el visitante es la mitad 2');
});

test('parar el reloj enciende la tira y arrancarla la apaga', async (t) => {
  await start();
  t.after(async () => {
    await stop();
    fs.rmSync(DIR, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${server.address().port}`;

  // el test anterior borra el directorio temporal: hay que rehacerlo
  fs.mkdirSync(DIR, { recursive: true });

  // el reloj en marcha: no hay musica
  await fetch(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'clock', op: 'start' })
  });

  // el arbitro para el reloj: arranca la musica (y la fiesta)
  await fetch(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'clock', op: 'pause' })
  });

  const lineas = await esperarLinea('fiesta');
  assert.ok(lineas.includes('fiesta'), 'la tira se enciende con la musica');

  // el arbitro arranca el tiempo: la musica (y la fiesta) se cortan
  await fetch(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'clock', op: 'start' })
  });

  await esperarLinea('fiesta-off');
});
