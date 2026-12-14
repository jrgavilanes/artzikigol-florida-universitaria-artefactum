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
 *
 * La logica del partido (estado, reloj, reglas) vive en lib/match.js:
 * aqui solo hay http, SSE y el fichero de guardado.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const { createMatch } = require('./lib/match.js');
const { createLed } = require('./lib/led.js');

const PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = process.env.ARTZIKIGOL_STATE || path.join(DATA_DIR, 'state.json');

/* ------------------------------------------------------------------ *
 * Tira de LED (Raspberry Pi)
 * ------------------------------------------------------------------ */

// ARTZIKIGOL_LED=0 apaga la tira (util en un portatil).
const LED_ENABLED = process.env.ARTZIKIGOL_LED !== '0';
const LED_PYTHON = process.env.ARTZIKIGOL_LED_PYTHON || 'python3';
const LED_SCRIPT = process.env.ARTZIKIGOL_LED_SCRIPT || path.join(ROOT, 'python_led', 'gol_marcador.py');
// la fiesta es el ambiente mientras suena la musica (el reloj parado)
const LED_FIESTA_SCRIPT = process.env.ARTZIKIGOL_LED_FIESTA_SCRIPT || path.join(ROOT, 'python_led', 'fiesta.py');

const led = createLed({
  enabled: LED_ENABLED,
  python: LED_PYTHON,
  script: LED_SCRIPT,
  fiestaScript: LED_FIESTA_SCRIPT
});

/* ------------------------------------------------------------------ *
 * Estado
 * ------------------------------------------------------------------ */

const match = createMatch({
  onSave: () => saveState(),
  onBroadcast: () => broadcast(),
  onGoal: (team) => led.goal(team),
  // el reloj parado es la musica: la tira se enciende con ella
  onMusic: (playing) => led.festa(playing)
});

let saveTimer = null;
function saveState() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
      match.state.updatedAt = Date.now();
      fs.writeFileSync(STATE_FILE, JSON.stringify(match.state, null, 2));
    } catch (err) {
      console.error('[artzikigol] no se pudo guardar el estado:', err.message);
    }
  }, 150);
}

function loadState() {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    match.load(JSON.parse(raw));
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[artzikigol] estado ilegible, se empieza de cero:', err.message);
  }
}

/* ------------------------------------------------------------------ *
 * Clientes SSE
 * ------------------------------------------------------------------ */

const clients = new Set();

function broadcast() {
  const payload = `data: ${JSON.stringify(match.snapshot())}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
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
    sendJson(res, 200, { ok: true, state: match.snapshot() });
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
    res.write(`data: ${JSON.stringify(match.snapshot())}\n\n`);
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
    const result = match.applyAction(body);
    sendJson(res, result.ok ? 200 : 400, result.ok ? { ok: true, state: match.snapshot() } : result);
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

let ticker = null;

/** Arranca el servidor y el reloj. Devuelve una promesa con el puerto. */
function start() {
  loadState();
  ticker = setInterval(() => match.tick(), 500);
  return new Promise((resolve) => {
    server.listen(PORT, HOST, () => {
      const lan = lanAddress();
      const puerto = server.address().port;
      console.log('');
      console.log('  ⚽  ARTZIKIGOL');
      console.log('');
      console.log(`     Marcador : http://localhost:${puerto}/`);
      console.log(`     Control  : http://${lan}:${puerto}/control`);
      console.log('');
      console.log('     Comparte la segunda direccion con el movil (misma wifi).');
      console.log('');
      if (LED_ENABLED) console.log(`     Tira LED : ${LED_SCRIPT}\n`);
      resolve(server.address());
    });
  });
}

/** Para el servidor y el reloj (tests). */
function stop() {
  if (ticker) {
    clearInterval(ticker);
    ticker = null;
  }
  led.stop();
  for (const res of clients) {
    try { res.end(); } catch { /* ya estaba cerrado */ }
  }
  clients.clear();
  return new Promise((resolve) => server.close(() => resolve()));
}

if (require.main === module) {
  start();
  process.on('SIGINT', () => { saveState(); led.stop(); process.exit(0); });
  process.on('SIGTERM', () => { saveState(); led.stop(); process.exit(0); });
}

module.exports = { server, match, start, stop, led };
