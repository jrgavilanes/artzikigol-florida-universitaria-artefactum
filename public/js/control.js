/* ==================================================================
   ARTZIKIGOL · Panel de control
   ================================================================== */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const PALETTE = [
    '#38bdf8', '#fb7185', '#4ade80', '#fbbf24', '#a78bfa',
    '#f472b6', '#f87171', '#e2e8f0', '#22d3ee', '#84cc16'
  ];

  const el = {
    conn: $('conn'),
    liveClock: $('liveClock'),
    livePhase: $('livePhase'),
    livePeriod: $('livePeriod'),
    liveHomeName: $('liveHomeName'),
    liveAwayName: $('liveAwayName'),
    liveHomeScore: $('liveHomeScore'),
    liveAwayScore: $('liveAwayScore'),
    scoreHome: $('scoreHome'),
    scoreAway: $('scoreAway'),
    nameHomeBtn: $('nameHomeBtn'),
    nameAwayBtn: $('nameAwayBtn'),
    nameHomeInput: $('nameHomeInput'),
    nameAwayInput: $('nameAwayInput'),
    swatchesHome: $('swatchesHome'),
    swatchesAway: $('swatchesAway'),
    cardHome: $('cardHome'),
    cardAway: $('cardAway'),
    imgHome: $('imgHome'),
    imgAway: $('imgAway'),
    initialsHome: $('initialsHome'),
    initialsAway: $('initialsAway'),
    toggleClock: $('toggleClock'),
    toggleClockLabel: $('toggleClockLabel'),
    penHomeLabel: $('penHomeLabel'),
    penAwayLabel: $('penAwayLabel'),
    periodJump: $('periodJump'),
    fTitle: $('fTitle'),
    fSubtitle: $('fSubtitle'),
    fHomeName: $('fHomeName'),
    fAwayName: $('fAwayName'),
    fPeriods: $('fPeriods'),
    fPeriodLength: $('fPeriodLength'),
    fBreakLength: $('fBreakLength'),
    fHalftimeLength: $('fHalftimeLength'),
    fsBtn: $('fsBtn'),
    themeBtn: $('themeBtn'),
    ovl: $('ovl'),
    ovlIcon: $('ovlIcon'),
    ovlTitle: $('ovlTitle'),
    ovlSub: $('ovlSub'),
    ovlActs: $('ovlActs'),
    ovlMore: $('ovlMore'),
    ovlBack: $('ovlBack'),
    toast: $('toast')
  };

  let state = null;
  let editing = null;   // 'home' | 'away' | null
  let toastTimer = null;
  const swatchState = { home: null, away: null };

  /* ---------------- red ---------------- */

  async function send(action, extra) {
    const body = Object.assign({ action }, extra || {});
    try {
      const res = await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (data && data.state) render(data.state);
      else if (data && data.error) toast(data.error);
      return data;
    } catch (err) {
      toast('Sin conexion con el servidor');
      return null;
    }
  }

  /* ---------------- aviso ---------------- */

  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('is-on'), 1900);
  }

  function buzz(ms) {
    if (navigator.vibrate) { try { navigator.vibrate(ms || 12); } catch (e) { /* noop */ } }
  }

  /* ---------------- avatares (DiceBear) ---------------- */

  const DICEBEAR = 'https://api.dicebear.com/9.x/bottts/svg';

  // "REAL MADRID" -> "RM" · "LOCAL" -> "LO"
  function initialsOf(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  }

  function avatarUrl(name, color) {
    const seed = encodeURIComponent(String(name || 'local'));
    const bg = String(color || '#38bdf8').replace('#', '');
    return DICEBEAR + '?seed=' + seed + '&backgroundColor=' + bg + '&radius=50&size=200';
  }

  // El bot se pide a DiceBear; si no hay internet se queda las iniciales.
  function setAvatar(img, initials, name, color) {
    initials.textContent = initialsOf(name);
    const url = avatarUrl(name, color);
    if (img.dataset.url === url) return;
    img.dataset.url = url;
    img.hidden = true;
    img.onload = () => { img.hidden = false; };
    img.onerror = () => { img.hidden = true; };
    img.src = url;
  }

  /* ---------------- celebracion del gol ---------------- */

  let fxTimer = null;

  // winner celebra · perdedor se entristece
  function celebrate(winner, loser) {
    const win = winner === 'home' ? el.cardHome : el.cardAway;
    const lose = loser === 'home' ? el.cardHome : el.cardAway;

    win.classList.remove('is-happy');
    lose.classList.remove('is-sad');
    void win.offsetWidth;
    win.classList.add('is-happy');
    lose.classList.add('is-sad');

    clearTimeout(fxTimer);
    fxTimer = setTimeout(() => {
      win.classList.remove('is-happy');
      lose.classList.remove('is-sad');
    }, 3000);
  }

  /* ---------------- modo del panel ----------------
   * El servidor es la fuente de verdad y ya rechaza las acciones que no
   * apliquen. Aquí solo se desactiva lo que no sirve, para que un toque
   * accidental no rompa el partido. Las reglas deben coincidir con las
   * de server.js (isAllowed).
   */

  function modeOf(m) {
    if (m.phase === 'finished') return 'finished';
    if (m.penalty) return 'penalty';
    if (!m.running && m.phase !== 'pre') return 'stopped';
    return 'open';
  }

  const EDITABLE = ['teams', 'settings', 'swap'];

  function isAllowed(d, m) {
    const mode = modeOf(m);
    // «Iniciar partido» solo tiene sentido con el partido terminado
    if (d.action === 'start') return m.phase === 'finished';
    if (mode === 'open') return true;
    if (mode === 'finished') return false;
    if (EDITABLE.indexOf(d.action) !== -1) return true;
    if (mode === 'stopped') {
      return d.action === 'clock' && (d.op === 'start' || d.op === 'toggle');
    }
    if (d.action === 'goal') return true;
    if (d.action === 'clock') return d.op === 'start' || d.op === 'pause' || d.op === 'toggle';
    if (d.action === 'penalty') return !!(m.penalty && d.team === m.penalty.team);
    return false;
  }

  /** Acción que hace cada botón del panel. */
  function descriptorOf(btn) {
    if (btn.dataset.delta) {
      return {
        action: Number(btn.dataset.delta) > 0 ? 'goal' : 'undo',
        team: btn.dataset.team
      };
    }
    if (btn.dataset.penalty) return { action: 'penalty', team: btn.dataset.penalty };
    if (btn.dataset.clock) {
      return { action: 'clock', op: btn.dataset.clock === 'reset' ? 'reset' : 'set' };
    }
    if (btn.dataset.phase) return { action: 'phase', op: btn.dataset.phase };
    if (btn.dataset.period) return { action: 'period', op: btn.dataset.period };
    if (btn.dataset.action) return { action: btn.dataset.action };
    return null;
  }

  const RULE_BUTTONS = '[data-team][data-delta], [data-penalty], [data-clock],'
    + ' [data-phase], [data-period], [data-action]';

  function applyRules(m) {
    document.body.dataset.mode = modeOf(m);

    const btns = document.querySelectorAll(RULE_BUTTONS);
    for (const btn of btns) {
      const d = descriptorOf(btn);
      if (!d) continue;
      btn.disabled = !isAllowed(d, m);
    }

    // el botón grande del reloj: arrancar o pausar
    const clock = { action: 'clock', op: m.running ? 'pause' : 'start' };
    el.toggleClock.disabled = !isAllowed(clock, m);
  }

  /* ---------------- cartel de estado especial ---------------- */

  const OVERLAY = {
    stopped: {
      icon: '⏸',
      title: 'PARADO',
      sub: 'El reloj esta detenido. Solo puedes arrancarlo.'
    },
    penalty: {
      icon: '⚠',
      title: '¡PENALTI!',
      sub: 'El reloj esta parado. Marca el gol o arranca el tiempo.'
    },
    finished: {
      icon: '🏁',
      title: 'FIN DEL PARTIDO',
      sub: 'Solo puedes iniciar el siguiente partido.'
    }
  };

  let ovlMode = null;
  let ovlSig = null;

  function renderOverlay(m) {
    const mode = modeOf(m);

    // al cambiar de estado el cartel vuelve a su forma completa
    if (mode !== ovlMode) {
      ovlMode = mode;
      ovlSig = null;
      setOverlayMin(false);
    }

    if (mode === 'open') {
      el.ovl.hidden = true;
      return;
    }

    const info = OVERLAY[mode];
    el.ovl.hidden = false;
    el.ovl.dataset.mode = mode;
    el.ovlIcon.textContent = info.icon;
    el.ovlTitle.textContent = info.title;
    el.ovlSub.textContent = info.sub;
    // con el partido terminado no se puede ni abrir los ajustes
    el.ovlMore.hidden = mode === 'finished';

    const acts = [];
    if (mode === 'penalty') {
      acts.push({
        label: 'GOL ' + m.home.name,
        cls: 'ovl__btn--home',
        body: { action: 'goal', team: 'home' }
      });
      acts.push({
        label: 'GOL ' + m.away.name,
        cls: 'ovl__btn--away',
        body: { action: 'goal', team: 'away' }
      });
    }
    if (mode === 'stopped' || mode === 'penalty') {
      acts.push({
        label: m.running ? 'Pausar el reloj' : 'Arrancar el reloj',
        cls: 'ovl__btn--go',
        body: { action: 'clock', op: m.running ? 'pause' : 'start' }
      });
    }
    if (mode === 'finished') {
      acts.push({
        label: 'Iniciar partido',
        cls: 'ovl__btn--go',
        body: { action: 'start' }
      });
    }

    renderOverlayActs(acts);
  }

  // los botones del cartel solo se redibujan cuando cambian
  function renderOverlayActs(acts) {
    const sig = acts.map((a) => a.body.action + ':' + (a.body.op || '') + ':'
      + (a.body.team || '') + ':' + a.label).join('|');
    if (sig === ovlSig) return;
    ovlSig = sig;

    el.ovlActs.innerHTML = '';
    acts.forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ovl__btn ' + a.cls;
      b.textContent = a.label;
      b.addEventListener('click', () => {
        send(a.body.action, a.body);
        buzz(20);
      });
      el.ovlActs.appendChild(b);
    });
  }

  /* ---------------- render ---------------- */

  function fmtClock(seconds) {
    const s = Math.max(0, Math.round(seconds));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  function renderSwatches(container, current, team) {
    // solo se redibuja si cambia el color: evita destruir el DOM en cada tic
    if (swatchState[team] === current) return;
    swatchState[team] = current;
    container.innerHTML = '';
    PALETTE.forEach((color) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.style.background = color;
      b.dataset.team = team;
      b.dataset.color = color;
      if (color.toLowerCase() === String(current).toLowerCase()) b.classList.add('is-on');
      container.appendChild(b);
    });
  }

  function render(s) {
    state = s;
    const m = s.match;

    document.documentElement.style.setProperty('--home', m.home.color);
    document.documentElement.style.setProperty('--away', m.away.color);

    el.liveClock.textContent = fmtClock(m.clock);
    el.livePhase.textContent =
      m.phase === 'live' ? (m.running ? 'EN JUEGO' : 'PARADO') :
      m.phase === 'break' ? (m.longBreak ? 'DESCANSO LARGO' : 'DESCANSO') :
      m.phase === 'finished' ? 'FINALIZADO' : 'EN ESPERA';
    el.livePhase.className = 'live__phase' + (m.phase === 'live' ? ' is-live' : m.phase === 'break' ? ' is-break' : '');
    el.livePeriod.textContent = 'TIEMPO ' + m.period + ' / ' + m.periods;

    el.liveHomeName.textContent = m.home.name;
    el.liveAwayName.textContent = m.away.name;
    el.liveHomeScore.textContent = m.home.score;
    el.liveAwayScore.textContent = m.away.score;

    // avatares: el bot sale del nombre del equipo
    setAvatar(el.imgHome, el.initialsHome, m.home.name, m.home.color);
    setAvatar(el.imgAway, el.initialsAway, m.away.name, m.away.color);

    el.scoreHome.textContent = m.home.score;
    el.scoreAway.textContent = m.away.score;

    if (editing !== 'home') el.nameHomeBtn.textContent = m.home.name;
    if (editing !== 'away') el.nameAwayBtn.textContent = m.away.name;

    el.toggleClockLabel.textContent = m.running ? 'Pausar' : (m.phase === 'finished' ? 'Finalizado' : 'Arrancar');
    el.toggleClock.classList.toggle('is-running', m.running);

    el.periodJump.textContent = 'Tiempo ' + m.period;

    // penalti: los botones reflejan el equipo y si hay aviso activo
    el.penHomeLabel.textContent = 'a favor de ' + m.home.name;
    el.penAwayLabel.textContent = 'a favor de ' + m.away.name;
    document.querySelector('[data-penalty="home"]').classList.toggle('is-on', !!(m.penalty && m.penalty.team === 'home'));
    document.querySelector('[data-penalty="away"]').classList.toggle('is-on', !!(m.penalty && m.penalty.team === 'away'));

    if (document.activeElement !== el.fTitle) el.fTitle.value = m.title;
    if (document.activeElement !== el.fSubtitle) el.fSubtitle.value = m.subtitle || '';
    if (document.activeElement !== el.fHomeName) el.fHomeName.value = m.home.name;
    if (document.activeElement !== el.fAwayName) el.fAwayName.value = m.away.name;
    if (document.activeElement !== el.fPeriods) el.fPeriods.value = m.periods;
    if (document.activeElement !== el.fPeriodLength) el.fPeriodLength.value = Math.round(m.periodLength / 60);
    if (document.activeElement !== el.fBreakLength) el.fBreakLength.value = Math.round(m.breakLength / 60);
    if (document.activeElement !== el.fHalftimeLength) el.fHalftimeLength.value = Math.round(m.halftimeLength / 60);

    renderSwatches(el.swatchesHome, m.home.color, 'home');
    renderSwatches(el.swatchesAway, m.away.color, 'away');

    applyRules(m);
    renderOverlay(m);

    handleEvent(s.event, m);
  }

  /* ---------------- eventos del partido ---------------- */

  let lastEventId = null;
  let firstRender = true;

  function handleEvent(event, m) {
    if (!event) return;

    // el primer volcado solo memoriza el evento: no se celebra nada
    // (son hechos anteriores a la apertura de esta pantalla)
    if (firstRender) {
      firstRender = false;
      lastEventId = event.id;
      return;
    }
    if (event.id === lastEventId) return;
    lastEventId = event.id;

    if (event.kind === 'goal') {
      celebrate(event.team, event.team === 'home' ? 'away' : 'home');
    } else if (event.kind === 'undo') {
      celebrate(event.team === 'home' ? 'away' : 'home', event.team);
    } else if (event.kind === 'reset') {
      el.cardHome.classList.remove('is-happy', 'is-sad');
      el.cardAway.classList.remove('is-happy', 'is-sad');
    }
  }

  /* ---------------- conexion ---------------- */

  function connect() {
    const es = new EventSource('/api/stream');

    es.onopen = () => {
      el.conn.classList.remove('is-off');
      el.conn.querySelector('span').textContent = 'conectado';
    };

    es.onmessage = (msg) => {
      try {
        render(JSON.parse(msg.data));
      } catch (err) { /* ignora */ }
    };

    es.onerror = () => {
      el.conn.classList.add('is-off');
      el.conn.querySelector('span').textContent = 'sin conexion';
    };
  }

  /* ---------------- tema claro / oscuro ---------------- */

  const THEME_KEY = 'artzikigol.theme';

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const light = theme === 'light';
    el.themeBtn.setAttribute('aria-pressed', light ? 'true' : 'false');
    el.themeBtn.setAttribute('aria-label', light ? 'Cambiar a modo oscuro' : 'Cambiar a modo dia');
    el.themeBtn.title = light ? 'Modo oscuro' : 'Modo dia';
    try { localStorage.setItem(THEME_KEY, theme); } catch (err) { /* modo privado */ }
  }

  el.themeBtn.addEventListener('click', () => {
    const next = currentTheme() === 'light' ? 'dark' : 'light';
    applyTheme(next);
    toast(next === 'light' ? 'Modo dia' : 'Modo oscuro');
  });

  // el tema guardado se aplica al arrancar (el HTML ya lo pinta sin parpadeo)
  applyTheme(currentTheme());

  /* ---------------- pantalla completa + vertical ---------------- */

  const fs = {
    wantPortrait: false,   // el arbitro quiere el panel fijo en vertical
    locked: false          // bloqueo nativo de orientacion activo
  };

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function orientationApi() {
    return screen.orientation || screen.mozOrientation || screen.webkitOrientation;
  }

  // Chrome solo bloquea la orientacion en pantalla completa
  function lockPortrait() {
    const api = orientationApi();
    if (!api || typeof api.lock !== 'function') return false;
    try {
      api.lock('portrait');
      fs.locked = true;
      return true;
    } catch (err) {
      fs.locked = false;
      return false;
    }
  }

  function unlockOrientation() {
    const api = orientationApi();
    if (api && typeof api.unlock === 'function') {
      try { api.unlock(); } catch (err) { /* noop */ }
    }
    fs.locked = false;
  }

  // Sin bloqueo nativo se gira el panel con CSS (fallback).
  function syncPortrait() {
    const useCss = fs.wantPortrait && !fs.locked;
    document.documentElement.classList.toggle('is-portrait', useCss);
  }

  function syncFsButton() {
    const on = isFullscreen();
    el.fsBtn.classList.toggle('is-on', on);
    el.fsBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.fsBtn.title = on ? 'Salir de pantalla completa' : 'Pantalla completa';
  }

  async function enterFullscreen() {
    const root = document.documentElement;
    const req = root.requestFullscreen || root.webkitRequestFullscreen || root.msRequestFullscreen;

    if (!req) {
      // iPhone Safari no permite pantalla completa en paginas web:
      // al menos se deja el panel siempre en vertical.
      fs.wantPortrait = true;
      syncPortrait();
      toast('Anade la pagina a la pantalla de inicio para quitar la barra');
      return;
    }

    try {
      await req.call(root, { navigationUI: 'hide' });
    } catch (err) {
      try {
        await req.call(root);
      } catch (err2) {
        toast('No se pudo poner en pantalla completa');
        return;
      }
    }

    fs.wantPortrait = true;
    lockPortrait();
    syncPortrait();
    syncFsButton();
  }

  function exitFullscreen() {
    const exit = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
    if (exit) {
      try { exit.call(document); } catch (err) { /* noop */ }
    }
  }

  function onFullscreenChange() {
    syncFsButton();
    if (isFullscreen()) {
      fs.wantPortrait = true;
      lockPortrait();
    } else {
      fs.wantPortrait = false;
      unlockOrientation();
    }
    syncPortrait();
  }

  el.fsBtn.addEventListener('click', () => {
    if (isFullscreen()) exitFullscreen();
    else enterFullscreen();
  });

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);

  // Si el movil cambia de orientacion se vuelve a fijar en vertical
  window.addEventListener('orientationchange', () => {
    if (fs.wantPortrait && !fs.locked) lockPortrait();
    syncPortrait();
  });

  /* ---------------- eventos ---------------- */

  document.addEventListener('click', (ev) => {
    const t = ev.target;

    // botones de +/- de gol
    const deltaBtn = t.closest('[data-team][data-delta]');
    if (deltaBtn) {
      const team = deltaBtn.dataset.team;
      const delta = Number(deltaBtn.dataset.delta);
      if (delta > 0) { send('goal', { team }); buzz(18); toast('Gol de ' + teamName(team)); }
      else { send('undo', { team }); buzz(10); toast('Gol anulado · ' + teamName(team)); }
      return;
    }

    // color de equipo
    const swatch = t.closest('[data-color]');
    if (swatch) {
      const team = swatch.dataset.team;
      const extra = team === 'home' ? { homeColor: swatch.dataset.color } : { awayColor: swatch.dataset.color };
      send('teams', extra);
      buzz(8);
      return;
    }

    // reloj
    const clockBtn = t.closest('[data-clock]');
    if (clockBtn) {
      const op = clockBtn.dataset.clock;
      if (op === 'reset') { send('clock', { op: 'reset' }); toast('Reloj reiniciado'); }
      if (op === 'minus60') { send('clock', { op: 'set', value: (state ? state.match.clock : 0) - 60 }); }
      if (op === 'plus60') { send('clock', { op: 'set', value: (state ? state.match.clock : 0) + 60 }); }
      return;
    }

    // penalti
    const penBtn = t.closest('[data-penalty]');
    if (penBtn) {
      const team = penBtn.dataset.penalty;
      const active = state && state.match.penalty && state.match.penalty.team === team;
      send('penalty', { team });
      buzz(active ? 12 : 30);
      toast(active ? 'Penalti cancelado' : '¡Penalti a favor de ' + teamName(team));
      return;
    }

    // fases
    const phaseBtn = t.closest('[data-phase]');
    if (phaseBtn) {
      send('phase', { op: phaseBtn.dataset.phase });
      buzz(12);
      return;
    }

    // tiempos
    const periodBtn = t.closest('[data-period]');
    if (periodBtn) {
      const op = periodBtn.dataset.period;
      if (op === 'next') { send('period', { op: 'next' }); toast('Tiempo preparado · pulsa Arrancar'); }
      if (op === 'prev') { send('period', { op: 'prev' }); toast('Tiempo anterior preparado'); }
      if (op === 'set') {
        const max = state ? state.match.periods : 4;
        const value = window.prompt('Numero de tiempo (1 - ' + max + ')', String(state ? state.match.period : 1));
        const n = parseInt(value, 10);
        if (!Number.isNaN(n)) send('period', { op: 'set', value: n });
      }
      buzz(12);
      return;
    }

    // acciones generales
    const actionBtn = t.closest('[data-action]');
    if (actionBtn) {
      const act = actionBtn.dataset.action;
      if (act === 'reset') {
        if (window.confirm('Reiniciar el partido? Se borran los goles.')) {
          send('reset');
          toast('Partido reiniciado');
        }
      }
      if (act === 'resetAll') {
        if (window.confirm('Restablecer todo a los valores por defecto?')) {
          send('resetAll');
          toast('Todo restablecido');
        }
      }
      if (act === 'swap') { send('swap'); toast('Lados intercambiados'); }
      return;
    }
  });

  el.toggleClock.addEventListener('click', () => {
    if (!state || state.match.phase === 'finished') return;
    const running = state.match.running;
    send('clock', { op: running ? 'pause' : 'start' });
    buzz(20);
    toast(running ? 'Reloj en pausa' : 'Reloj en marcha');
  });

  /* ---------------- cartel: plegar para tocar los ajustes ---------------- */

  function setOverlayMin(min) {
    el.ovl.classList.toggle('is-min', min);
    // el panel baja para que la pastilla no tape la cabecera
    document.body.classList.toggle('is-ovl-min', min);
  }

  el.ovlMore.addEventListener('click', () => {
    setOverlayMin(true);
    buzz(8);
  });

  el.ovlBack.addEventListener('click', () => {
    setOverlayMin(false);
    buzz(8);
  });

  /* ---------------- edicion de nombres ---------------- */

  function startEditing(team) {
    const input = team === 'home' ? el.nameHomeInput : el.nameAwayInput;
    const btn = team === 'home' ? el.nameHomeBtn : el.nameAwayBtn;
    const value = state ? state.match[team].name : '';
    input.value = value;
    btn.hidden = true;
    input.hidden = false;
    editing = team;
    input.focus();
    input.select();
  }

  function stopEditing(team, save) {
    const input = team === 'home' ? el.nameHomeInput : el.nameAwayInput;
    const btn = team === 'home' ? el.nameHomeBtn : el.nameAwayBtn;
    if (editing !== team) return;
    editing = null;
    input.hidden = true;
    btn.hidden = false;
    if (save && state) {
      const value = input.value.trim();
      if (value && value !== state.match[team].name) {
        send('teams', team === 'home' ? { homeName: value } : { awayName: value });
        toast('Nombre actualizado');
      }
    }
  }

  el.nameHomeBtn.addEventListener('click', () => startEditing('home'));
  el.nameAwayBtn.addEventListener('click', () => startEditing('away'));

  el.nameHomeInput.addEventListener('blur', () => stopEditing('home', true));
  el.nameAwayInput.addEventListener('blur', () => stopEditing('away', true));
  el.nameHomeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.nameHomeInput.blur(); } });
  el.nameAwayInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.nameAwayInput.blur(); } });

  /* ---------------- ajustes ---------------- */

  function teamName(team) {
    return state ? state.match[team].name : team;
  }

  el.fTitle.addEventListener('change', () => send('teams', { title: el.fTitle.value }));
  el.fSubtitle.addEventListener('change', () => send('teams', { subtitle: el.fSubtitle.value }));

  // nombres de equipo desde Ajustes: se aplican al confirmar o salir del campo
  el.fHomeName.addEventListener('change', () => {
    const value = el.fHomeName.value.trim();
    if (!value || !state || value === state.match.home.name) return;
    send('teams', { homeName: value });
    toast('Nombre actualizado');
  });

  el.fAwayName.addEventListener('change', () => {
    const value = el.fAwayName.value.trim();
    if (!value || !state || value === state.match.away.name) return;
    send('teams', { awayName: value });
    toast('Nombre actualizado');
  });

  el.fHomeName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); el.fHomeName.blur(); }
  });
  el.fAwayName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); el.fAwayName.blur(); }
  });

  el.fPeriods.addEventListener('change', () => {
    if (!state) return;
    send('settings', {
      periods: el.fPeriods.value,
      periodLength: state.match.periodLength,
      breakLength: state.match.breakLength
    });
    toast('Tiempos actualizados');
  });

  el.fPeriodLength.addEventListener('change', () => {
    if (!state) return;
    send('settings', {
      periods: state.match.periods,
      periodLength: Number(el.fPeriodLength.value) * 60,
      breakLength: state.match.breakLength
    });
    toast('Duracion actualizada');
  });

  el.fBreakLength.addEventListener('change', () => {
    if (!state) return;
    send('settings', {
      periods: state.match.periods,
      periodLength: state.match.periodLength,
      breakLength: Number(el.fBreakLength.value) * 60,
      halftimeLength: state.match.halftimeLength
    });
    toast('Descanso actualizado');
  });

  el.fHalftimeLength.addEventListener('change', () => {
    if (!state) return;
    send('settings', {
      periods: state.match.periods,
      periodLength: state.match.periodLength,
      breakLength: state.match.breakLength,
      halftimeLength: Number(el.fHalftimeLength.value) * 60
    });
    toast('Descanso largo actualizado');
  });

  /* ---------------- arranque ---------------- */

  connect();
  fetch('/api/state')
    .then((r) => r.json())
    .then((data) => { if (data && data.state) render(data.state); })
    .catch(() => {});
})();
