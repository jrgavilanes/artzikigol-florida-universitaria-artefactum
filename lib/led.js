'use strict';

/**
 * artzikigol - la tira de LED (WS2812B por SPI)
 * ------------------------------------------------------------------
 * Al marcar un gol se lanza python_led/gol_marcador.py con el numero
 * de equipo (1 = local, 2 = visitante). El efecto dura unos 5 s, asi
 * que si llega otro gol se mata el anterior: dos scripts a la vez
 * pelearian por /dev/spidev0.0.
 *
 *   goal('home')  ->  python3 python_led/gol_marcador.py 1
 *   goal('away')  ->  python3 python_led/gol_marcador.py 2
 *
 * Mientras suena la musica (el reloj parado) se lanza en su lugar
 * python_led/fiesta.py, que deja la tira con un arcoiris animado hasta
 * que se para. Solo puede haber un script a la vez (pelearian por
 * /dev/spidev0.0), asi que el gol tiene prioridad sobre la fiesta.
 *
 *   festa(true)   ->  python3 python_led/fiesta.py
 *   festa(false)  ->  (la tira se apaga)
 */

const path = require('path');
const { spawn } = require('child_process');

const DEFAULT_SCRIPT = path.join(__dirname, '..', 'python_led', 'gol_marcador.py');
const DEFAULT_FIESTA_SCRIPT = path.join(__dirname, '..', 'python_led', 'fiesta.py');

// el script se para con SIGINT (lo recoge como KeyboardInterrupt y
// apaga la tira limpiamente); si no hizo caso, se le fuerza.
const STOP_SIGNAL = 'SIGINT';
const KILL_SIGNAL = 'SIGKILL';
const KILL_AFTER_MS = 1000;

/**
 * Crea el controlador de la tira.
 *
 *   createLed({
 *     enabled: true,                 // si no, no se lanza nada
 *     python: 'python3',             // interprete
 *     script: '/opt/.../gol_marcador.py',
 *     fiestaScript: '/opt/.../fiesta.py',
 *     spawn: require('child_process').spawn,   // inyectable (tests)
 *     log: console.log
 *   })
 *
 * Devuelve { goal(team), festa(on), stop() }.
 */
function createLed(options = {}) {
  const enabled = options.enabled !== false;
  const python = options.python || 'python3';
  const script = options.script || DEFAULT_SCRIPT;
  const fiestaScript = options.fiestaScript || DEFAULT_FIESTA_SCRIPT;
  const spawnFn = options.spawn || spawn;
  const log = options.log || console.log;

  let current = null;      // proceso vivo
  let currentMode = null;  // 'goal' | 'fiesta': que esta corriendo
  let pending = null;      // equipo en cola (espera a que termine el otro)
  let fiesta = false;      // el ambiente festivo esta pedido
  let fiestaFallida = false; // el script fallo: no se relanza en bucle
  let killTimer = null;    // escalonado a SIGKILL
  let warned = false;      // el fallo ya se ha avisado

  function warn(msg) {
    if (warned) return;
    warned = true;
    log(`[artzikigol] ${msg}`);
  }

  function clearKillTimer() {
    if (!killTimer) return;
    clearTimeout(killTimer);
    killTimer = null;
  }

  function armKillTimer(child) {
    clearKillTimer();
    killTimer = setTimeout(() => {
      killTimer = null;
      if (current !== child) return;
      try {
        child.kill(KILL_SIGNAL);
      } catch {
        /* ya estaba muerto */
      }
    }, KILL_AFTER_MS);
    if (typeof killTimer.unref === 'function') killTimer.unref();
  }

  /**
   * Mata lo que este corriendo. El proceso sigue vivo hasta que sale,
   * asi que nunca hay dos scripts peleando por /dev/spidev0.0.
   */
  function killCurrent() {
    if (!current) return;
    current.stopped = true;   // este proceso lo hemos parado nosotros
    try {
      current.kill(STOP_SIGNAL);
    } catch {
      /* ya estaba muerto */
    }
    armKillTimer(current);
  }

  /**
   * Que toca ahora: un gol pendiente, la fiesta, o nada.
   * Se llama cuando termina un script (o cuando cambia lo que se pide).
   */
  function next() {
    // si ya hay un script corriendo, no se relanza nada
    if (current) return;
    if (pending) {
      const arg = pending;
      pending = null;
      start('goal', arg);
      return;
    }
    if (fiesta && !fiestaFallida) start('fiesta');
  }

  function start(mode, arg) {
    pending = null;

    const args = mode === 'fiesta' ? [fiestaScript] : [script, arg];

    let child;
    try {
      child = spawnFn(python, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (err) {
      warn(`no se pudo lanzar la tira LED: ${err.message}`);
      return;
    }

    current = child;
    currentMode = mode;
    let settled = false;

    // el error de python (spidev que falta, permisos, ...) se guarda para
    // poder decir la causa en el aviso y no solo el codigo de salida
    let causa = '';
    if (child.stderr) {
      child.stderr.on('data', (chunk) => {
        causa += chunk.toString();
        if (causa.length > 400) causa = causa.slice(-400);
      });
    }

    const finish = (code) => {
      if (settled) return;
      settled = true;
      if (current === child) {
        current = null;
        currentMode = null;
        clearKillTimer();
      }
      if (code === 0) {
        warned = false;    // la tira volvio a estar sana
      } else if (code !== null) {
        const motivo = causa.trim().split('\n').filter(Boolean).pop() || '';
        warn(`la tira LED termino con codigo ${code}${motivo ? `: ${motivo}` : ''}`);
      }
      // la fiesta solo se vuelve a poner si la hemos parado nosotros: si
      // se acaba sola es que ha fallado (no hay SPI, falta spidev, ...) y
      // no se relanza en bucle
      if (mode === 'fiesta' && !child.stopped) fiestaFallida = true;
      next();
    };

    child.on('error', (err) => {
      warn(`no se pudo lanzar la tira LED: ${err.message}`);
      finish(null);
    });

    child.on('exit', (code) => finish(code));
  }

  /**
   * Lanza el efecto de gol del equipo indicado ('home' | 'away').
   * Si ya hay un efecto en marcha, lo para y este arranca en cuanto
   * el anterior suelte el SPI.
   */
  function goal(team) {
    if (!enabled) return;
    pending = team === 'away' ? '2' : '1';

    if (current) {
      killCurrent();
      return;
    }

    next();
  }

  /**
   * Enciende (o apaga) el ambiente festivo: la tira se ilumina con el
   * arcoiris mientras suena la musica y se apaga en cuanto se corta.
   * El efecto de gol tiene prioridad: si hay uno en marcha, la fiesta
   * espera a que termine.
   */
  function festa(on) {
    if (!enabled) return;
    const want = !!on;
    if (want === fiesta) return;
    fiesta = want;

    if (!want) {
      // la musica se corta: la fiesta se apaga en el acto
      if (current && currentMode === 'fiesta') killCurrent();
      return;
    }

    // un intento nuevo: si antes fallo, se vuelve a probar
    fiestaFallida = false;
    // si corre el efecto de gol, la fiesta espera a que termine
    if (!current) next();
  }

  /** Para lo que este corriendo y no deja nada en cola. */
  function stop() {
    pending = null;
    fiesta = false;
    clearKillTimer();
    if (!current) return;
    const child = current;
    current = null;
    currentMode = null;
    child.stopped = true;
    try {
      child.kill(STOP_SIGNAL);
    } catch {
      /* ya estaba muerto */
    }
  }

  return { goal, festa, stop };
}

module.exports = { createLed, DEFAULT_SCRIPT, DEFAULT_FIESTA_SCRIPT };
