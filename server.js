'use strict';

/**
 * artzikigol - marcador de Artzikirol
 * ------------------------------------------------------------------
 * Node puro (http nativo). Sin dependencias.
 *
 *   /            -> pantalla de marcador (proyector / TV)
 *   /control     -> panel de control (movil del arbitro)
 *   /api/state   -> estado completo en JSON
 *   /api/stream  -> Server-Sent Events: el marcador se actualiza solo
 *   /api/action  -> acciones del panel de control
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

/* ------------------------------------------------------------------ *
 * Estado
 * ------------------------------------------------------------------ */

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
      penalty: null          // { team, id, until } · aviso de penalti
    },
    goals: [],               // historial de goles (para deshacer)
    revision: 0,
    event: null,             // { id, kind, team, ts }
    updatedAt: Date.now()
  };
}

let state = defaultState();

function loadState() {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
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
    // el reloj nunca se queda "corriendo" tras reiniciar el proceso
    state.match.running = false;
    state.match.anchor = 0;
    // un penalti no sobrevive al reinicio (quedaria colgado en el marcador)
    state.match.penalty = null;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[artzikigol] estado ilegible, se empieza de cero:', err.message);
    state = defaultState();
  }
}

let saveTimer = null;
function saveState() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      state.updatedAt = Date.now();
      fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    } catch (err) {
      console.error('[artzikigol] no se pudo guardar el estado:', err.message);
    }
  }, 150);
}

/** Segundos que quedan en el tramo actual (reloj autoritativo del servidor). */
function remaining() {
  const m = state.match;
  if (!m.running) return Math.max(0, m.clock);
  return Math.max(0, m.clock - (Date.now() - m.anchor) / 1000);
}

/**
 * Descanso que toca ahora: el largo va entre el segundo y el tercer tiempo
 * (reglamento: 2 min entre tiempos, 5 min entre el 2º y el 3º).
 */
function breakLengthFor(period) {
  const m = state.match;
  return period === Math.floor(m.periods / 2) ? m.halftimeLength : m.breakLength;
}

function isLongBreak() {
  const m = state.match;
  return m.phase === 'break' && m.period === Math.floor(m.periods / 2);
}

/* ------------------------------------------------------------------ *
 * Modo del panel de control
 * ------------------------------------------------------------------ */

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
function controlMode(m) {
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
function isAllowed(d, m) {
  const mode = controlMode(m);
  if (mode === 'open') return true;
  if (mode === 'finished') return d.action === 'start';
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
function descriptorOf(action, body) {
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

function pushEvent(kind, team) {
  state.event = {
    id: crypto.randomUUID(),
    kind,
    team: team || null,
    ts: Date.now()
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

/* ------------------------------------------------------------------ *
 * Clientes SSE
 * ------------------------------------------------------------------ */

const clients = new Set();

function broadcast() {
  const payload = `data: ${JSON.stringify(snapshot())}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

/* ------------------------------------------------------------------ *
 * Acciones del panel de control
 * ------------------------------------------------------------------ */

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

function startClock() {
  const m = state.match;
  if (m.phase === 'finished') return;
  // si ya estaba en marcha no se toca el ancla (el reloj no retrocede)
  if (m.running) return;
  if (m.phase === 'pre') m.phase = 'live';
  if (m.clock <= 0) m.clock = m.phase === 'break' ? breakLengthFor(m.period) : m.periodLength;
  m.anchor = Date.now();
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
      state.goals.push({ id: crypto.randomUUID(), team, ts: Date.now() });
      // el penalti se resuelve con el gol: el aviso desaparece y, si el
      // propio aviso habia parado el reloj, este vuelve a correr solo
      if (m.penalty) {
        if (m.penalty.paused && m.phase !== 'pre') startClock();
        m.penalty = null;
      }
      pushEvent('goal', team);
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
          until: stopped ? null : Date.now() + 30000,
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
          m.penalty.until = Date.now() + 30000;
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
            m.penalty.until = Date.now() + 30000;
          }
        }
      } else if (op === 'reset') {
        resetClock();
      } else if (op === 'set') {
        m.clock = clampNum(body.value, 0, m.periodLength * 2, m.clock);
        m.anchor = m.running ? Date.now() : 0;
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
        m.anchor = Date.now();
      } else if (op === 'live') {
        m.phase = 'live';
        m.clock = m.periodLength;
        m.running = true;
        m.anchor = Date.now();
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

  saveState();
  broadcast();
  return { ok: true };
}

/* ------------------------------------------------------------------ *
 * Servidor HTTP
 * ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac'
};

function sendJson(res, code, body) {
  const data = JSON.stringify(body);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store'
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    let tooBig = false;
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
        tooBig = true;
        req.destroy();
      }
    });
    req.on('end', () => {
      if (tooBig) return resolve({});
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function serveFile(res, filePath, req) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 - no encontrado');
      return;
    }
    const etag = `W/"${stat.size}-${stat.mtimeMs.toString(16)}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304);
      res.end();
      return;
    }
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';

    // peticiones por rango: el navegador puede buscar dentro del mp3 y
    // Safari/iOS solo reproduce audio con estas respuestas
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
      if (m) {
        let start = m[1] === '' ? null : parseInt(m[1], 10);
        let end = m[2] === '' ? null : parseInt(m[2], 10);
        if (start === null && end !== null) {
          start = Math.max(0, stat.size - end);
          end = stat.size - 1;
        } else if (start !== null && end === null) {
          end = stat.size - 1;
        }
        if (start !== null && end !== null && start <= end && start < stat.size) {
          end = Math.min(end, stat.size - 1);
          res.writeHead(206, {
            'Content-Type': type,
            'Content-Length': end - start + 1,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            ETag: etag,
            'Cache-Control': 'no-cache'
          });
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return;
        }
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
    }

    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
      ETag: etag,
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(parsed.pathname);

  if (pathname === '/api/state') {
    sendJson(res, 200, { ok: true, state: snapshot() });
    return;
  }

  if (pathname === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write('retry: 2000\n\n');
    res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
    clients.add(res);
    const ping = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        /* se limpia en el close */
      }
    }, 15000);
    req.on('close', () => {
      clearInterval(ping);
      clients.delete(res);
    });
    return;
  }

  if (pathname === '/api/action' && req.method === 'POST') {
    const body = await readBody(req);
    const result = applyAction(body);
    sendJson(res, result.ok ? 200 : 400, result.ok ? { ok: true, state: snapshot() } : result);
    return;
  }

  if (pathname === '/api/info') {
    sendJson(res, 200, { ok: true, host: lanAddress(), port: PORT });
    return;
  }

  // ---- estatico ----
  if (pathname === '/' || pathname === '/index.html') {
    serveFile(res, path.join(PUBLIC_DIR, 'index.html'), req);
    return;
  }
  if (pathname === '/control' || pathname === '/control/' || pathname === '/control.html') {
    serveFile(res, path.join(PUBLIC_DIR, 'control.html'), req);
    return;
  }
  if (pathname.startsWith('/assets/')) {
    const safe = path.normalize(pathname.replace('/assets/', '')).replace(/^(\.\.[/\\])+/, '');
    serveFile(res, path.join(PUBLIC_DIR, safe), req);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('404 - no encontrado');
});

/* ------------------------------------------------------------------ *
 * Reloj: el servidor es la fuente de verdad
 * ------------------------------------------------------------------ */

setInterval(() => {
  const m = state.match;

  // el aviso de penalti caduca solo (30 s) por si el arbitro se olvida.
  // con el reloj parado por el propio penalti no caduca: el arbitro
  // necesita tiempo para el lance
  if (m.penalty && m.penalty.until && Date.now() >= m.penalty.until) {
    m.penalty = null;
    saveState();
    broadcast();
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
        m.anchor = Date.now();
        pushEvent('period-end', null);
      }
    } else if (m.phase === 'break') {
      m.period += 1;
      m.phase = 'live';
      m.clock = m.periodLength;
      m.anchor = Date.now();
      pushEvent('period-start', null);
    }
    saveState();
    broadcast();
    return;
  }

  broadcast();
}, 500);

/* ------------------------------------------------------------------ *
 * Arranque
 * ------------------------------------------------------------------ */

function lanAddress() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      candidates.push({ name, address: net.address });
    }
  }
  const preferred = candidates.find((c) => /^en/.test(c.name)) || candidates[0];
  return preferred ? preferred.address : 'localhost';
}

loadState();

server.listen(PORT, HOST, () => {
  const lan = lanAddress();
  console.log('');
  console.log('  ⚽  ARTZIKIGOL');
  console.log('');
  console.log(`     Marcador : http://localhost:${PORT}/`);
  console.log(`     Control  : http://${lan}:${PORT}/control`);
  console.log('');
  console.log('     Comparte la segunda direccion con el movil (misma wifi).');
  console.log('');
});

process.on('SIGINT', () => {
  saveState();
  process.exit(0);
});
process.on('SIGTERM', () => {
  saveState();
  process.exit(0);
});
