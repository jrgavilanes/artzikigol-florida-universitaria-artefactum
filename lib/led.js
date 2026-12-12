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
 */

const path = require('path');
const { spawn } = require('child_process');

const DEFAULT_SCRIPT = path.join(__dirname, '..', 'python_led', 'gol_marcador.py');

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
 *     spawn: require('child_process').spawn,   // inyectable (tests)
 *     log: console.log
 *   })
 *
 * Devuelve { goal(team), stop() }.
 */
function createLed(options = {}) {
  const enabled = options.enabled !== false;
  const python = options.python || 'python3';
  const script = options.script || DEFAULT_SCRIPT;
  const spawnFn = options.spawn || spawn;
  const log = options.log || console.log;

  let current = null;    // proceso vivo
  let pending = null;    // equipo en cola (espera a que termine el otro)
  let killTimer = null;  // escalonado a SIGKILL
  let warned = false;    // el fallo ya se ha avisado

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

  function start(arg) {
    pending = null;

    let child;
    try {
      child = spawnFn(python, [script, arg], { stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (err) {
      warn(`no se pudo lanzar la tira LED: ${err.message}`);
      return;
    }

    current = child;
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
      if (current === child) current = null;
      clearKillTimer();
      if (code === 0) {
        warned = false;    // la tira volvio a estar sana
      } else if (code !== null) {
        const motivo = causa.trim().split('\n').filter(Boolean).pop() || '';
        warn(`la tira LED termino con codigo ${code}${motivo ? `: ${motivo}` : ''}`);
      }
      if (pending) {
        const next = pending;
        pending = null;
        start(next);
      }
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
    const arg = team === 'away' ? '2' : '1';

    if (current) {
      pending = arg;
      try {
        current.kill(STOP_SIGNAL);
      } catch {
        /* ya estaba muerto */
      }
      armKillTimer(current);
      return;
    }

    start(arg);
  }

  /** Para lo que este corriendo y no deja nada en cola. */
  function stop() {
    pending = null;
    clearKillTimer();
    if (!current) return;
    const child = current;
    current = null;
    try {
      child.kill(STOP_SIGNAL);
    } catch {
      /* ya estaba muerto */
    }
  }

  return { goal, stop };
}

module.exports = { createLed, DEFAULT_SCRIPT };
