'use strict';

/**
 * artzikigol - tests de la tira de LED
 * ------------------------------------------------------------------
 *   npm test
 *
 * No hay SPI ni Raspberry Pi aqui: se inyecta un spawn falso que
 * imita a un proceso hijo (EventEmitter + kill) para comprobar como
 * se lanza, se mata y se encadena el efecto de gol.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');

const { createLed } = require('../lib/led.js');

/* ------------------------------------------------------------------ *
 * Ayudas
 * ------------------------------------------------------------------ */

/** Spawn falso: imita a un proceso hijo y guarda como se le llama. */
function spawnFalso() {
  const calls = [];
  const children = [];

  const spawnFn = (cmd, args, opts) => {
    const child = new EventEmitter();
    child.cmd = cmd;
    child.args = args;
    child.opts = opts;
    child.señales = [];
    child.stderr = new PassThrough();
    child.kill = (senal) => {
      child.señales.push(senal || 'SIGTERM');
      return true;
    };
    calls.push(child);
    children.push(child);
    return child;
  };

  return { spawnFn, calls, children };
}

/** Tira de led con todo inyectado (sin python, sin SPI, sin logs). */
function tira(opciones = {}) {
  const falso = spawnFalso();
  const logs = [];
  const led = createLed({
    enabled: true,
    python: 'python3',
    script: '/opt/artzikigol/python_led/gol_marcador.py',
    fiestaScript: '/opt/artzikigol/python_led/fiesta.py',
    spawn: falso.spawnFn,
    log: (msg) => logs.push(msg),
    ...opciones
  });
  return { led, ...falso, logs };
}

/* ------------------------------------------------------------------ *
 * Lanzar el script
 * ------------------------------------------------------------------ */

test('el gol local lanza el script con el equipo 1', () => {
  const t = tira();
  t.led.goal('home');

  assert.equal(t.calls.length, 1, 'se lanza un proceso');
  assert.equal(t.calls[0].cmd, 'python3');
  assert.equal(t.calls[0].args[0], '/opt/artzikigol/python_led/gol_marcador.py');
  assert.equal(t.calls[0].args[1], '1', 'el local es la mitad 1 de la tira');
});

test('el gol visitante lanza el script con el equipo 2', () => {
  const t = tira();
  t.led.goal('away');

  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0].args[1], '2', 'el visitante es la mitad 2 de la tira');
});

test('un equipo desconocido se trata como el local', () => {
  const t = tira();
  t.led.goal('banana');
  assert.equal(t.calls[0].args[1], '1');

  const t2 = tira();
  t2.led.goal();
  assert.equal(t2.calls[0].args[1], '1');
});

test('con la tira desactivada no se lanza nada', () => {
  const t = tira({ enabled: false });
  t.led.goal('home');
  t.led.goal('away');

  assert.equal(t.calls.length, 0);
});

/* ------------------------------------------------------------------ *
 * Goles seguidos
 * ------------------------------------------------------------------ */

test('un segundo gol mata el efecto anterior', () => {
  const t = tira();
  t.led.goal('home');
  t.led.goal('away');

  assert.equal(t.calls.length, 1, 'el nuevo espera a que muera el anterior');
  assert.deepEqual(t.calls[0].señales, ['SIGINT'], 'se pide la parada educada');
});

test('el gol nuevo arranca cuando termina el anterior', () => {
  const t = tira();
  t.led.goal('home');
  t.led.goal('away');

  t.calls[0].emit('exit', 0);

  assert.equal(t.calls.length, 2, 'ahora si se lanza el segundo');
  assert.equal(t.calls[1].args[1], '2');
});

test('si el efecto anterior no muere se le fuerza', (ctx) => {
  const t = tira();
  ctx.mock.timers.enable({ apis: ['setTimeout'] });

  t.led.goal('home');
  t.led.goal('away');

  // el hijo ignora SIGINT: el runner debe escalonar a SIGKILL
  ctx.mock.timers.tick(1500);

  assert.deepEqual(t.calls[0].señales, ['SIGINT', 'SIGKILL']);
});

/* ------------------------------------------------------------------ *
 * Fallos
 * ------------------------------------------------------------------ */

test('un fallo al lanzar no rompe el marcador', () => {
  const t = tira();
  t.led.goal('home');

  assert.doesNotThrow(() => t.calls[0].emit('error', new Error('spawn python3 ENOENT')));
});

test('tras un fallo el siguiente gol vuelve a intentarlo', () => {
  const t = tira();
  t.led.goal('home');
  t.calls[0].emit('error', new Error('spawn python3 ENOENT'));

  t.led.goal('away');

  assert.equal(t.calls.length, 2, 'se vuelve a lanzar');
  assert.equal(t.calls[1].args[1], '2');
});

test('el fallo se avisa una sola vez', () => {
  const t = tira();
  t.led.goal('home');
  t.calls[0].emit('error', new Error('boom'));

  t.led.goal('away');
  t.calls[1].emit('error', new Error('boom'));

  assert.equal(t.logs.length, 1, 'no se repite el aviso');
});

test('un spawn que revienta no rompe el marcador', () => {
  const { led } = tira({
    spawn: () => { throw new Error('boom sincrono'); }
  });

  assert.doesNotThrow(() => led.goal('home'));
});

test('el aviso dice por que fallo el script', () => {
  const t = tira();
  t.led.goal('home');

  t.calls[0].stderr.emit('data', Buffer.from('ModuleNotFoundError: No module named \'spidev\'\n'));
  t.calls[0].emit('exit', 1);

  assert.equal(t.logs.length, 1);
  assert.match(t.logs[0], /spidev/, 'el aviso dice la causa');
});

/* ------------------------------------------------------------------ *
 * Apagado
 * ------------------------------------------------------------------ */

test('stop() mata el efecto que este corriendo', () => {
  const t = tira();
  t.led.goal('home');

  t.led.stop();

  assert.deepEqual(t.calls[0].señales, ['SIGINT']);
});

/* ------------------------------------------------------------------ *
 * La fiesta: el ambiente mientras suena la musica
 * ------------------------------------------------------------------ */

test('la fiesta lanza su propio script', () => {
  const t = tira();
  t.led.festa(true);

  assert.equal(t.calls.length, 1, 'se lanza un proceso');
  assert.equal(t.calls[0].cmd, 'python3');
  assert.equal(t.calls[0].args[0], '/opt/artzikigol/python_led/fiesta.py');
  assert.equal(t.calls[0].args.length, 1, 'el script de fiesta no lleva equipo');
});

test('cortar la musica apaga la fiesta', () => {
  const t = tira();
  t.led.festa(true);
  t.led.festa(false);

  assert.deepEqual(t.calls[0].señales, ['SIGINT']);
});

test('un gol mata la fiesta y arranca el efecto de gol', () => {
  const t = tira();
  t.led.festa(true);
  t.led.goal('home');

  assert.deepEqual(t.calls[0].señales, ['SIGINT'], 'la fiesta se apaga');
  assert.equal(t.calls.length, 1, 'el gol espera a que la fiesta suelte el SPI');

  t.calls[0].emit('exit', 0);
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].args[1], '1', 'arranca el efecto de gol');
});

test('la fiesta vuelve cuando termina el efecto de gol', () => {
  const t = tira();
  t.led.festa(true);
  t.led.goal('home');

  t.calls[0].emit('exit', 0);   // muere la fiesta
  assert.equal(t.calls.length, 2, 'arranca el gol');

  t.calls[1].emit('exit', 0);   // muere el gol
  assert.equal(t.calls.length, 3, 'vuelve la fiesta');
  assert.equal(t.calls[2].args[0], '/opt/artzikigol/python_led/fiesta.py');
});

test('el efecto de gol no se corta cuando la musica se corta', () => {
  const t = tira();
  t.led.goal('home');
  t.led.festa(true);
  t.led.festa(false);

  assert.deepEqual(t.calls[0].señales, [], 'la celebracion del gol sigue su curso');
});

test('la fiesta espera a que termine el efecto de gol', () => {
  const t = tira();
  t.led.goal('home');
  t.led.festa(true);

  assert.equal(t.calls.length, 1, 'nunca hay dos procesos a la vez');
  t.calls[0].emit('exit', 0);
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].args[0], '/opt/artzikigol/python_led/fiesta.py');
});

test('si el script de la fiesta falla no se relanza en bucle', () => {
  const t = tira();
  t.led.festa(true);
  t.calls[0].emit('exit', 1);

  assert.equal(t.calls.length, 1, 'no se reintenta solo');
  assert.equal(t.logs.length, 1, 'el fallo se avisa una sola vez');
});

test('si el script de la fiesta se acaba solo no se relanza en bucle', () => {
  const t = tira();
  t.led.festa(true);
  t.calls[0].emit('exit', 0);

  assert.equal(t.calls.length, 1, 'la fiesta no se ha pedido de nuevo: no se relanza');
});

test('un proceso viejo que muere tarde no relanza nada', () => {
  const t = tira();
  t.led.goal('home');        // A
  t.led.stop();               // el servidor para: A sigue vivo pero ya no manda
  t.led.festa(true);          // B (la fiesta)

  assert.equal(t.calls.length, 2);

  t.calls[0].emit('exit', 0);  // A se acaba tarde

  assert.equal(t.calls.length, 2, 'no se relanza nada');
});

test('con la tira desactivada no se lanza la fiesta', () => {
  const t = tira({ enabled: false });
  t.led.festa(true);
  t.led.festa(false);

  assert.equal(t.calls.length, 0);
});
