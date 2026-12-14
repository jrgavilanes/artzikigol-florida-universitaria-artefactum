'use strict';

/**
 * artzikigol - el partido (logica pura, sin http ni ficheros)
 * ------------------------------------------------------------------
 * Aqui vive todo lo que decide el marcador: el estado, el reloj, las
 * reglas de control y las acciones. No hay I/O, asi que se puede probar
 * en caliente:
 *
 *   node --test test/
 *
 * El servidor (server.js) solo envuelve esto: http, SSE y el fichero
 * de guardado.
 */

const crypto = require('crypto');

const MIN = 60;

function defaultState() {
  return {
    match: {
      title: 'ARTZIKIGOL',
      subtitle: '',
      home: { name: 'LOCAL', score: 0, color: '#38bdf8' },
      away: { name: 'VISITANTE', score: 0, color: '#fb7185' },
      period: 1,
      periods: 4,            // el artzikirol se juega a 4 tiempos
      periodLength: 15 * MIN,
      breakLength: 2 * MIN,      // descanso entre tiempos
      halftimeLength: 5 * MIN,   // descanso largo: entre el 2º y el 3º tiempo
      clock: 15 * MIN,       // segundos restantes del tramo actual
      running: false,
      anchor: 0,             // timestamp de arranque del reloj
      phase: 'pre',          // pre | live | break | finished
      penalty: null          // { team, id, until, paused } · aviso de penalti
    },
    goals: [],               // historial de goles (para deshacer)
    revision: 0,
    event: null,             // { id, kind, team, ts }
    updatedAt: Date.now()
  };
}

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeColor(value, fallback) {
  const s = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fallback;
}

function cleanName(value, fallback) {
  const s = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 28);
  return s.length ? s : fallback;
}

/**
 * Crea un partido.
 *
 *   createMatch({
 *     now:        () => fechaEnMilis,   // reloj inyectable (tests)
 *     onSave:     () => {},             // el estado ha cambiado: guardarlo
 *     onBroadcast:() => {},             // hay que avisar a los clientes
 *     onGoal:     (equipo) => {}        // se ha marcado un gol: la tira
 *   })
 */
function createMatch(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const onSave = typeof options.onSave === 'function' ? options.onSave : () => {};
  const onBroadcast = typeof options.onBroadcast === 'function' ? options.onBroadcast : () => {};
  const onGoal = typeof options.onGoal === 'function' ? options.onGoal : () => {};
  const onMusic = typeof options.onMusic === 'function' ? options.onMusic : () => {};

  let state = defaultState();
  let musicOn = false;   // el ultimo estado de la musica que se ha avisado

  /* ---------------- estado ---------------- */

  /** Segundos que quedan en el tramo actual (reloj autoritativo). */
  function remaining() {
    const m = state.match;
    if (!m.running) return Math.max(0, m.clock);
    return Math.max(0, m.clock - (now() - m.anchor) / 1000);
  }

  /**
   * Descanso que toca ahora: el largo va entre el segundo y el tercer
   * tiempo (reglamento: 2 min entre tiempos, 5 min entre el 2º y el 3º).
   */
  function breakLengthFor(period) {
    const m = state.match;
    return period === Math.floor(m.periods / 2) ? m.halftimeLength : m.breakLength;
  }

  function isLongBreak() {
    const m = state.match;
    return m.phase === 'break' && m.period === Math.floor(m.periods / 2);
  }

  /**
   * Suena musica mientras el reloj esta parado (fin de tiempo, descanso,
   * pausa del arbitro o fin del partido). Es la misma regla que usa el
   * marcador en el navegador (public/js/scoreboard.js): la tira de LED
   * sigue al reloj, no al audio real.
   */
  function musicTime() {
    const m = state.match;
    return m.phase === 'break' || m.phase === 'finished' || (m.phase === 'live' && !m.running);
  }

  // avisa solo cuando el estado de la musica cambia
  function syncMusic() {
    const on = musicTime();
    if (on === musicOn) return;
    musicOn = on;
    onMusic(on);
  }

  function pushEvent(kind, team) {
    state.event = {
      id: crypto.randomUUID(),
      kind,
      team: team || null,
      ts: now()
    };
    state.revision += 1;
  }

  function snapshot() {
    return {
      match: {
        ...state.match,
        clock: Math.round(remaining()),
        running: state.match.running,
        longBreak: isLongBreak()
      },
      goals: state.goals,
      revision: state.revision,
      event: state.event,
      updatedAt: state.updatedAt
    };
  }

  /* ---------------- reloj ---------------- */

  function startClock() {
    const m = state.match;
    if (m.phase === 'finished') return;
    // si ya estaba en marcha no se toca el ancla (el reloj no retrocede)
    if (m.running) return;
    if (m.phase === 'pre') m.phase = 'live';
    if (m.clock <= 0) m.clock = m.phase === 'break' ? breakLengthFor(m.period) : m.periodLength;
    m.anchor = now();
    m.running = true;
  }

  function pauseClock() {
    const m = state.match;
    m.clock = Math.round(remaining());
    m.anchor = 0;
    m.running = false;
  }

  function resetClock() {
    const m = state.match;
    m.running = false;
    m.anchor = 0;
    m.clock = m.phase === 'break' ? breakLengthFor(m.period) : m.periodLength;
  }

  /** Deja el partido como nuevo: 0-0, tiempo 1, fase en espera. */
  function resetMatch() {
    const m = state.match;
    m.home.score = 0;
    m.away.score = 0;
    state.goals = [];
    m.period = 1;
    m.phase = 'pre';
    m.running = false;
    m.anchor = 0;
    m.clock = m.periodLength;
    m.penalty = null;
  }

  // El tiempo siguiente se deja preparado (reloj a cero, en espera): el arbitro
  // decide cuando arrancarlo. Evita que un salto de tiempo reinicie un reloj vivo.
  function nextPeriod() {
    const m = state.match;
    m.period = clampNum(m.period + 1, 1, m.periods, 1);
    m.phase = 'live';
    m.clock = m.periodLength;
    m.anchor = 0;
    m.running = false;
    pushEvent('period-start', null);
  }

  function prevPeriod() {
    const m = state.match;
    m.period = clampNum(m.period - 1, 1, m.periods, 1);
    m.phase = 'live';
    m.clock = m.periodLength;
    m.anchor = 0;
    m.running = false;
    pushEvent('period-start', null);
  }

  /* ---------------- reglas del panel ---------------- */

  /**
   * Estado especial en el que se encuentra el partido. El servidor es la
   * fuente de verdad: el bloqueo de botones del movil es solo una ayuda
   * visual, aqui es donde de verdad se rechazan las acciones invalidas.
   *
   *   open      -> todo permitido (partido en marcha o en espera)
   *   stopped   -> el reloj esta parado: solo se puede arrancar
   *   penalty   -> hay aviso de penalti: solo el gol y el reloj
   *   finished  -> partido terminado: solo iniciar el siguiente
   */
  function controlMode(m = state.match) {
    if (m.phase === 'finished') return 'finished';
    if (m.penalty) return 'penalty';
    // en espera (partido sin empezar) el panel va libre: el arbitro todavia
    // puede rectificar el reloj, los nombres y los ajustes antes de arrancar
    if (!m.running && m.phase !== 'pre') return 'stopped';
    return 'open';
  }

  // acciones de edicion (ajustes, nombres, colores): siempre permitidas
  // salvo que el partido haya terminado
  const EDITABLE = ['teams', 'settings', 'swap'];

  /**
   * ¿Se permite la acción d ({action, op?, team?}) en el estado actual?
   */
  function isAllowed(d, m = state.match) {
    const mode = controlMode(m);
    // «Iniciar partido» solo tiene sentido con el partido terminado
    if (d.action === 'start') return m.phase === 'finished';
    if (mode === 'open') return true;
    if (mode === 'finished') return false;
    if (EDITABLE.includes(d.action)) return true;
    if (mode === 'stopped') {
      // solo queda pulsar Arrancar
      return d.action === 'clock' && (d.op === 'start' || d.op === 'toggle');
    }
    // penalti: el gol y el reloj, nada mas
    if (d.action === 'goal') return true;
    if (d.action === 'clock') return d.op === 'start' || d.op === 'pause' || d.op === 'toggle';
    // se puede cancelar el aviso, pero no cambiarlo de equipo
    if (d.action === 'penalty') return !!(m.penalty && d.team === m.penalty.team);
    return false;
  }

  /** Traduce la peticion cruda a una accion comparable con las reglas. */
  function descriptorOf(action, body = {}) {
    const team = body.team === 'away' ? 'away' : 'home';
    switch (action) {
      case 'goal':
      case 'undo':
      case 'setScore':
      case 'penalty':
        return { action, team };
      case 'clock':
      case 'phase':
      case 'period':
        return { action, op: String(body.op || '') };
      default:
        return { action };
    }
  }

  function blockedMessage(mode) {
    if (mode === 'finished') return 'El partido ha terminado: usa «Iniciar partido»';
    if (mode === 'penalty') return 'Hay un penalti en curso: solo el gol y el reloj';
    return 'El reloj esta parado: solo puedes arrancarlo';
  }

  /* ---------------- acciones ---------------- */

  function applyAction(body) {
    const action = String(body.action || '');
    const m = state.match;

    // el bloqueo va aqui, no en el movil: el servidor no acepta acciones
    // que no apliquen al estado actual del partido
    const mode = controlMode(m);
    const descriptor = descriptorOf(action, body);
    if (!isAllowed(descriptor, m)) {
      return { ok: false, error: blockedMessage(mode) };
    }

    switch (action) {
      case 'teams': {
        m.home.name = cleanName(body.homeName, m.home.name);
        m.away.name = cleanName(body.awayName, m.away.name);
        m.home.color = sanitizeColor(body.homeColor, m.home.color);
        m.away.color = sanitizeColor(body.awayColor, m.away.color);
        m.title = cleanName(body.title, m.title).toUpperCase();
        // el subtitulo solo se toca si viene en la peticion (si no, se conserva)
        if (body.subtitle !== undefined) {
          m.subtitle = String(body.subtitle).trim().slice(0, 60);
        }
        pushEvent('teams', null);
        break;
      }

      case 'goal': {
        const team = body.team === 'away' ? 'away' : 'home';
        m[team].score += 1;
        state.goals.push({ id: crypto.randomUUID(), team, ts: now() });
        // el penalti se resuelve con el gol: el aviso desaparece y, si el
        // propio aviso habia parado el reloj, este vuelve a correr solo
        if (m.penalty) {
          if (m.penalty.paused && m.phase !== 'pre') startClock();
          m.penalty = null;
        }
        pushEvent('goal', team);
        // la tira de LED se enciende con el gol (no con deshacer ni con
        // el resto de acciones)
        onGoal(team);
        break;
      }

      case 'penalty': {
        // aviso de penalti (portero tocado en campo con balon).
        // segunda pulsacion en el mismo equipo = cancelarlo.
        const team = body.team === 'away' ? 'away' : 'home';
        if (m.penalty && m.penalty.team === team) {
          // cancelar el aviso: si el penalti habia parado el reloj, arranca
          if (m.penalty.paused) startClock();
          m.penalty = null;
          pushEvent('penalty-off', team);
        } else {
          // el penalti para el reloj: el arbitro necesita tiempo para el lance
          const stopped = m.running;
          if (stopped) pauseClock();
          m.penalty = {
            team,
            id: crypto.randomUUID(),
            // con el reloj parado el aviso no caduca: solo caduca si el
            // arbitro vuelve a poner el reloj en marcha (o si ya estaba parado)
            until: stopped ? null : now() + 30000,
            paused: stopped
          };
          pushEvent('penalty', team);
        }
        break;
      }

      case 'undo': {
        // si se indica equipo, deshace el ultimo gol de ese equipo
        let idx = state.goals.length - 1;
        if (body.team === 'home' || body.team === 'away') {
          idx = -1;
          for (let i = state.goals.length - 1; i >= 0; i--) {
            if (state.goals[i].team === body.team) { idx = i; break; }
          }
        }
        if (idx < 0) {
          pushEvent('noop', null);
          break;
        }
        const [goal] = state.goals.splice(idx, 1);
        m[goal.team].score = Math.max(0, m[goal.team].score - 1);
        pushEvent('undo', goal.team);
        break;
      }

      case 'setScore': {
        const team = body.team === 'away' ? 'away' : 'home';
        const value = clampNum(body.score, 0, 999, m[team].score);
        m[team].score = value;
        state.goals = state.goals.filter((g) => g.team !== team);
        pushEvent('score', team);
        break;
      }

      case 'swap': {
        const h = m.home;
        m.home = m.away;
        m.away = h;
        pushEvent('teams', null);
        break;
      }

      case 'clock': {
        const op = String(body.op || '');
        if (op === 'start') {
          startClock();
          // el arbitro pone el reloj en marcha: el aviso de penalti recupera
          // su caducidad para que no se quede colgado en el marcador
          if (m.penalty) {
            m.penalty.paused = false;
            m.penalty.until = now() + 30000;
          }
        } else if (op === 'pause') {
          pauseClock();
          if (m.penalty) m.penalty.paused = false;
        } else if (op === 'toggle') {
          if (m.running) {
            pauseClock();
            if (m.penalty) m.penalty.paused = false;
          } else {
            startClock();
            if (m.penalty) {
              m.penalty.paused = false;
              m.penalty.until = now() + 30000;
            }
          }
        } else if (op === 'reset') {
          resetClock();
        } else if (op === 'set') {
          m.clock = clampNum(body.value, 0, m.periodLength * 2, m.clock);
          m.anchor = m.running ? now() : 0;
        }
        pushEvent(op === 'start' ? 'start' : op === 'pause' ? 'pause' : 'clock', null);
        break;
      }

      case 'period': {
        const op = String(body.op || '');
        if (op === 'next') nextPeriod();
        else if (op === 'prev') prevPeriod();
        else if (op === 'set') {
          m.period = clampNum(body.value, 1, m.periods, m.period);
          m.clock = m.periodLength;
          pushEvent('period-start', null);
        }
        break;
      }

      case 'phase': {
        const op = String(body.op || '');
        if (op === 'break') {
          m.phase = 'break';
          m.clock = breakLengthFor(m.period);
          m.running = true;
          m.anchor = now();
        } else if (op === 'live') {
          m.phase = 'live';
          m.clock = m.periodLength;
          m.running = true;
          m.anchor = now();
        } else if (op === 'finish') {
          m.phase = 'finished';
          m.running = false;
          m.anchor = 0;
          m.clock = 0;
        } else if (op === 'pre') {
          m.phase = 'pre';
          m.running = false;
          m.anchor = 0;
          m.clock = m.periodLength;
        }
        pushEvent('phase', null);
        break;
      }

      case 'settings': {
        m.periods = clampNum(body.periods, 1, 9, m.periods);
        m.periodLength = clampNum(body.periodLength, 30, 60 * MIN, m.periodLength);
        m.breakLength = clampNum(body.breakLength, 0, 30 * MIN, m.breakLength);
        m.halftimeLength = clampNum(body.halftimeLength, 0, 30 * MIN, m.halftimeLength);
        m.period = clampNum(m.period, 1, m.periods, 1);
        if (!m.running) m.clock = m.phase === 'break' ? breakLengthFor(m.period) : m.periodLength;
        pushEvent('settings', null);
        break;
      }

      case 'reset': {
        resetMatch();
        pushEvent('reset', null);
        break;
      }

      case 'start': {
        // «Iniciar partido»: solo vale con el partido terminado. Deja el
        // marcador a 0-0, el tiempo 1 y la fase en espera.
        resetMatch();
        pushEvent('reset', null);
        break;
      }

      case 'resetAll': {
        const names = {
          homeName: m.home.name,
          awayName: m.away.name,
          homeColor: m.home.color,
          awayColor: m.away.color,
          title: m.title
        };
        state = defaultState();
        // los nombres se guardan en el estado nuevo (m apuntaba al anterior)
        const fresh = state.match;
        Object.assign(fresh.home, { name: names.homeName, color: names.homeColor });
        Object.assign(fresh.away, { name: names.awayName, color: names.awayColor });
        fresh.title = names.title;
        pushEvent('reset', null);
        break;
      }

      default:
        return { ok: false, error: `accion desconocida: ${action}` };
    }

    syncMusic();
    onSave();
    onBroadcast();
    return { ok: true };
  }

  /* ---------------- el tic del reloj ---------------- */

  /**
   * Se llama cada medio segundo: caduca el aviso de penalti y, si el
   * reloj se agota, cambia de fase (descanso / tiempo nuevo / final).
   */
  function tick() {
    const m = state.match;

    // el aviso de penalti caduca solo (30 s) por si el arbitro se olvida.
    // con el reloj parado por el propio penalti no caduca: el arbitro
    // necesita tiempo para el lance
    if (m.penalty && m.penalty.until && now() >= m.penalty.until) {
      m.penalty = null;
      onSave();
      onBroadcast();
    }

    if (!m.running) return;

    if (remaining() <= 0) {
      if (m.phase === 'live') {
        if (m.period >= m.periods) {
          m.phase = 'finished';
          m.running = false;
          m.anchor = 0;
          m.clock = 0;
          pushEvent('match-end', null);
        } else {
          m.phase = 'break';
          m.clock = breakLengthFor(m.period);
          m.anchor = now();
          pushEvent('period-end', null);
        }
      } else if (m.phase === 'break') {
        m.period += 1;
        m.phase = 'live';
        m.clock = m.periodLength;
        m.anchor = now();
        pushEvent('period-start', null);
      }
      syncMusic();
      onSave();
      onBroadcast();
      return;
    }

    onBroadcast();
  }

  /* ---------------- carga ---------------- */

  /**
   * Recupera el estado guardado. El reloj nunca se queda "corriendo" tras
   * reiniciar el proceso y un penalti no sobrevive al reinicio (quedaria
   * colgado en el marcador).
   */
  function load(parsed) {
    const base = defaultState();
    const home = { ...base.match.home, ...((parsed.match || {}).home || {}) };
    const away = { ...base.match.away, ...((parsed.match || {}).away || {}) };
    // el estado guardado en versiones anteriores traia "exclusions"
    delete home.exclusions;
    delete away.exclusions;
    state = {
      ...base,
      ...parsed,
      match: {
        ...base.match,
        ...(parsed.match || {}),
        home,
        away
      },
      goals: Array.isArray(parsed.goals) ? parsed.goals : []
    };
    state.match.running = false;
    state.match.anchor = 0;
    state.match.penalty = null;
    // el partido puede venir guardado ya parado: la musica (y la tira)
    // arrancan con el servidor
    syncMusic();
    return state;
  }

  return {
    applyAction,
    tick,
    snapshot,
    load,
    controlMode,
    isAllowed,
    descriptorOf,
    get state() { return state; }
  };
}

module.exports = {
  createMatch,
  defaultState,
  MIN
};
