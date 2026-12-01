/* ==================================================================
   ARTZIKIGOL · Sonido
   ------------------------------------------------------------------
   Bocina y silbato sintetizados con la Web Audio API (sin archivos).
   La musica se busca en /assets/audio/freed-from-desire.mp3.

   Los navegadores no dejan sonar nada hasta que el usuario interactua
   con la pagina: por eso el contexto se desbloquea con CUALQUIER toque
   (pointerdown, touchstart, keydown) y no solo con el boton del altavoz.
   ================================================================== */
(function (global) {
  'use strict';

  const MUSIC_FILE = '/assets/audio/freed-from-desire.mp3';

  let ctx = null;
  let master = null;
  let muted = false;
  let musicEl = null;
  let musicSrc = '';
  let musicWanted = false;

  function ensureCtx() {
    if (!ctx) {
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      master.connect(ctx.destination);
    }
    return ctx;
  }

  // el contexto esta vivo y permitido sonar
  function isUnlocked() {
    return !!(ctx && ctx.state === 'running');
  }

  function noiseBuffer(c, seconds) {
    const len = Math.max(1, Math.floor(c.sampleRate * seconds));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  /* ---------------- musica ---------------- */

  function report(text, err) {
    if (global.ArtzikiSound && global.ArtzikiSound.onMusicError) {
      global.ArtzikiSound.onMusicError(err || new Error(text), text);
    }
  }

  function music() {
    if (!musicEl) {
      musicEl = new global.Audio();
      musicEl.preload = 'auto';
      musicEl.loop = true;
      musicEl.volume = 0.9;
      musicEl.addEventListener('error', () => {
        report('No se pudo cargar la musica: revisa public/audio/');
      });
    }
    return musicEl;
  }

  function playMusic(src) {
    const url = src || MUSIC_FILE;
    const el = music();
    if (musicSrc !== url) {
      musicSrc = url;
      el.src = url;
      el.load();
    }
    try { el.currentTime = 0; } catch (e) { /* el archivo aun no ha cargado */ }
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        // el navegador bloquea la reproduccion automatica: hay que tocar la pagina
        if (err && err.name === 'NotAllowedError') {
          if (global.ArtzikiSound && global.ArtzikiSound.onMusicBlocked) {
            global.ArtzikiSound.onMusicBlocked(err);
          }
        } else {
          report('No se pudo reproducir la musica', err);
        }
      });
    }
    return el;
  }

  function stopMusic() {
    if (!musicEl) return;
    try { musicEl.pause(); } catch (e) { /* noop */ }
    try { musicEl.currentTime = 0; } catch (e) { /* noop */ }
  }

  function isMusicPlaying() {
    return !!(musicEl && !musicEl.paused);
  }

  // arranca o para la musica segun lo que diga el marcador
  function syncMusic() {
    if (!musicWanted || muted) { stopMusic(); return; }
    if (!isUnlocked()) return;      // sin gesto del usuario el navegador no deja sonar
    if (isMusicPlaying()) return;
    playMusic();
  }

  function setMusicWanted(value) {
    musicWanted = !!value;
    syncMusic();
  }

  /* ---------------- desbloqueo ---------------- */

  // reanuda el contexto de audio. resume() es asincrono, asi que devuelve
  // una promesa: el que la llama tiene que esperar al estado real.
  function unlock() {
    const c = ensureCtx();
    if (!c) return Promise.resolve(false);
    if (c.state === 'running') { syncMusic(); return Promise.resolve(true); }
    let p = null;
    try { p = c.resume(); } catch (e) { p = null; }
    if (!p || typeof p.then !== 'function') {
      syncMusic();
      return Promise.resolve(isUnlocked());
    }
    return p.then(() => { syncMusic(); return isUnlocked(); })
      .catch(() => { syncMusic(); return false; });
  }

  // cualquier interaccion con la pagina desbloquea el sonido: el marcador
  // esta en un proyector y a veces nadie lo toca nunca
  function bindGestures() {
    const wake = () => { if (!isUnlocked()) unlock(); };
    ['pointerdown', 'touchstart', 'keydown'].forEach((ev) => {
      global.addEventListener(ev, wake, { passive: true });
    });
  }

  /* ---------------- bocina de estadio ---------------- */

  function horn(duration) {
    const dur = duration || 1.9;
    const c = ensureCtx();
    if (!c || muted) return;
    // si el contexto esta dormido, se intenta despertar: las notas quedan
    // programadas y suenan en cuanto el navegador lo permite
    if (c.state !== 'running') unlock();

    const t = c.currentTime;

    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.55, t + 0.04);
    out.gain.setValueAtTime(0.55, t + dur * 0.6);
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    // el tono cae un poco al final, como un metal real
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(700, t);
    filter.frequency.exponentialRampToValueAtTime(1700, t + 0.18);
    filter.frequency.exponentialRampToValueAtTime(900, t + dur);
    filter.Q.value = 1.1;

    const base = 175;
    const partials = [
      { mult: 1, type: 'sawtooth', gain: 0.50 },
      { mult: 1.5, type: 'square', gain: 0.20 },
      { mult: 2, type: 'sawtooth', gain: 0.26 },
      { mult: 3, type: 'square', gain: 0.11 },
      { mult: 4.02, type: 'sawtooth', gain: 0.07 }
    ];

    partials.forEach((p) => {
      const osc = c.createOscillator();
      osc.type = p.type;
      osc.frequency.setValueAtTime(base * p.mult * 0.72, t);
      osc.frequency.exponentialRampToValueAtTime(base * p.mult, t + 0.1);
      osc.frequency.exponentialRampToValueAtTime(base * p.mult * 0.97, t + dur);
      const g = c.createGain();
      g.gain.value = p.gain;
      osc.connect(g).connect(filter);
      osc.start(t);
      osc.stop(t + dur + 0.15);
    });

    // soplo del aire al atacar
    const noise = c.createBufferSource();
    noise.buffer = noiseBuffer(c, 0.4);
    const nf = c.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 2400;
    nf.Q.value = 0.9;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.2, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    noise.connect(nf).connect(ng).connect(filter);

    filter.connect(out).connect(master);
    noise.start(t);
    noise.stop(t + 0.45);
  }

  /* ---------------- silbato del arbitro ---------------- */

  function whistle(duration) {
    const dur = duration || 1.15;
    const c = ensureCtx();
    if (!c || muted) return;
    if (c.state !== 'running') unlock();

    const t = c.currentTime;

    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.34, t + 0.03);
    out.gain.setValueAtTime(0.34, t + dur - 0.18);
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    out.connect(master);

    // trillo: dos tonos alternos
    const step = 0.085;
    for (let i = 0; i * step < dur; i++) {
      const st = t + i * step;
      const osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i % 2 ? 2760 : 2450, st);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(1, st + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, st + step);
      osc.connect(g).connect(out);
      osc.start(st);
      osc.stop(st + step + 0.02);
    }

    // aire
    const noise = c.createBufferSource();
    noise.buffer = noiseBuffer(c, dur);
    const nf = c.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 2600;
    nf.Q.value = 2.4;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.11, t);
    ng.gain.setValueAtTime(0.11, t + dur - 0.22);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    noise.connect(nf).connect(ng).connect(out);
    noise.start(t);
    noise.stop(t + dur);
  }

  /* ---------------- api ---------------- */

  global.ArtzikiSound = {
    unlock: unlock,
    isUnlocked: isUnlocked,
    isRunning: isUnlocked,
    isMuted: function () { return muted; },
    setMuted: function (value) {
      muted = !!value;
      if (master) master.gain.value = muted ? 0 : 0.9;
      // al quitar el mute la musica sigue donde estaba
      syncMusic();
      return muted;
    },
    toggleMuted: function () {
      return this.setMuted(!muted);
    },
    horn: horn,
    whistle: whistle,
    playMusic: playMusic,
    stopMusic: stopMusic,
    isMusicPlaying: isMusicPlaying,
    setMusicWanted: setMusicWanted,
    musicFile: MUSIC_FILE,
    onMusicError: null,
    onMusicBlocked: null,
    musicState: function () {
      if (!musicEl) return { exists: false };
      return {
        exists: true,
        paused: musicEl.paused,
        currentTime: musicEl.currentTime,
        src: musicEl.currentSrc || musicEl.src,
        error: musicEl.error ? musicEl.error.code : null
      };
    }
  };

  bindGestures();

  // el contexto se crea ya, para que el boton del altavoz refleje el estado
  // real (desbloqueado o dormido) desde el primer momento
  try { ensureCtx(); } catch (e) { /* el navegador no tiene Web Audio */ }
})(window);
