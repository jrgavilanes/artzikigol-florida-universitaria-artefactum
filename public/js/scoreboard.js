/* ==================================================================
   ARTZIKIGOL · Pantalla de marcador
   ================================================================== */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const el = {
    board: $('board'),
    title: $('title'),
    subtitle: $('subtitle'),
    status: $('status'),
    statusText: document.querySelector('#status .status__text'),
    conn: $('conn'),
    nameHome: $('nameHome'),
    nameAway: $('nameAway'),
    teamHome: $('teamHome'),
    teamAway: $('teamAway'),
    avatarHome: $('avatarHome'),
    avatarAway: $('avatarAway'),
    imgHome: $('imgHome'),
    imgAway: $('imgAway'),
    initialsHome: $('initialsHome'),
    initialsAway: $('initialsAway'),
    fxHome: $('fxHome'),
    fxAway: $('fxAway'),
    scoreHome: $('scoreHome'),
    scoreAway: $('scoreAway'),
    penHome: $('penHome'),
    penAway: $('penAway'),
    periodLabel: $('periodLabel'),
    periodTotal: $('periodTotal'),
    clockDigits: $('clockDigits'),
    clock: $('clock'),
    phase: $('phase'),
    dots: $('dots'),
    gol: $('gol'),
    golText: document.querySelector('#gol .gol__text'),
    golTeam: $('golTeam'),
    golAvatar: $('golAvatar'),
    golImg: $('golImg'),
    golInitials: $('golInitials'),
    final: $('final'),
    finalHome: $('finalHome'),
    finalAway: $('finalAway'),
    finalEvent: $('finalEvent'),
    finalTeamHome: $('finalTeamHome'),
    finalTeamAway: $('finalTeamAway'),
    finalNameHome: $('finalNameHome'),
    finalNameAway: $('finalNameAway'),
    finalImgHome: $('finalImgHome'),
    finalImgAway: $('finalImgAway'),
    finalInitialsHome: $('finalInitialsHome'),
    finalInitialsAway: $('finalInitialsAway'),
    finalBadgeHome: $('finalBadgeHome'),
    finalBadgeAway: $('finalBadgeAway'),
    finalFx: $('finalFx'),
    pausa: $('pausa'),
    controlUrl: $('controlUrl'),
    lastPlay: $('lastPlay'),
    fullscreen: $('fullscreen'),
    sound: $('sound'),
    hint: $('hint')
  };

  const PHASES = {
    pre: { status: 'SIN INICIAR', cls: 'is-pre', phase: 'EN ESPERA' },
    live: { status: 'EN JUEGO', cls: 'is-live', phase: 'EN JUEGO' },
    break: { status: 'DESCANSO', cls: 'is-break', phase: 'DESCANSO' },
    finished: { status: 'FINALIZADO', cls: 'is-finished', phase: 'FINALIZADO' }
  };

  let lastEventId = null;
  let lastScores = { home: 0, away: 0 };
  let firstRender = true;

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

  const CONFETTI = 16;
  const RAIN = 9;
  const HUES = [0, 32, 55, 140, 190, 265, 330];

  function buildConfetti(node) {
    node.innerHTML = '';
    for (let i = 0; i < CONFETTI; i++) {
      const p = document.createElement('i');
      p.className = 'c';
      const angle = (Math.PI * 2 * i) / CONFETTI + Math.random() * 0.45;
      const dist = 90 + Math.random() * 150;
      p.style.setProperty('--x', Math.round(Math.cos(angle) * dist) + 'px');
      p.style.setProperty('--y', Math.round(Math.sin(angle) * dist - 30) + 'px');
      p.style.setProperty('--r', Math.round(Math.random() * 760 - 380) + 'deg');
      p.style.setProperty('--h', HUES[i % HUES.length] + 'deg');
      p.style.setProperty('--d', (Math.random() * 0.18).toFixed(2) + 's');
      node.appendChild(p);
    }
  }

  function buildRain(node) {
    node.innerHTML = '';
    for (let i = 0; i < RAIN; i++) {
      const p = document.createElement('i');
      p.className = 'r';
      p.style.setProperty('--x', (Math.random() * 100).toFixed(1) + '%');
      p.style.setProperty('--d', (Math.random() * 0.6).toFixed(2) + 's');
      p.style.setProperty('--t', (0.55 + Math.random() * 0.55).toFixed(2) + 's');
      node.appendChild(p);
    }
  }

  let fxTimer = null;

  // winner celebra · perdedor se entristece
  function celebrate(winner, loser) {
    const win = winner === 'home' ? el.teamHome : el.teamAway;
    const lose = loser === 'home' ? el.teamHome : el.teamAway;
    const winFx = winner === 'home' ? el.fxHome : el.fxAway;
    const loseFx = loser === 'home' ? el.fxHome : el.fxAway;

    buildConfetti(winFx);
    buildRain(loseFx);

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

  function stopCelebration() {
    clearTimeout(fxTimer);
    el.teamHome.classList.remove('is-happy', 'is-sad');
    el.teamAway.classList.remove('is-happy', 'is-sad');
  }

  /* ---------------- fin de partido ---------------- */

  const FINAL_CONFETTI = 46;
  const FINAL_HUES = [0, 32, 55, 140, 190, 265, 330];

  let finalShown = false;

  // Reparte el confeti de la victoria por toda la pantalla
  function buildFinalConfetti() {
    const node = el.finalFx;
    node.innerHTML = '';
    for (let i = 0; i < FINAL_CONFETTI; i++) {
      const p = document.createElement('i');
      p.style.setProperty('--x', (Math.random() * 100).toFixed(1) + '%');
      p.style.setProperty('--r', Math.round(Math.random() * 1080 - 540) + 'deg');
      p.style.setProperty('--h', FINAL_HUES[i % FINAL_HUES.length] + 'deg');
      p.style.setProperty('--t', (3.2 + Math.random() * 3).toFixed(2) + 's');
      p.style.setProperty('--d', (Math.random() * 3).toFixed(2) + 's');
      node.appendChild(p);
    }
  }

  // Marca quien gano: el ganador destaca, el otro se apaga
  function showFinal(home, away) {
    const draw = home.score === away.score;
    const homeWin = home.score > away.score;
    const awayWin = away.score > home.score;

    el.finalTeamHome.classList.toggle('is-winner', homeWin || draw);
    el.finalTeamAway.classList.toggle('is-winner', awayWin || draw);
    el.finalTeamHome.classList.toggle('is-loser', !homeWin && !draw);
    el.finalTeamAway.classList.toggle('is-loser', !awayWin && !draw);

    el.finalBadgeHome.textContent = draw ? 'EMPATE' : 'CAMPEON';
    el.finalBadgeAway.textContent = draw ? 'EMPATE' : 'CAMPEON';
    el.finalBadgeHome.hidden = !(draw || homeWin);
    el.finalBadgeAway.hidden = !(draw || awayWin);

    el.final.style.setProperty('--final-color', homeWin ? home.color : awayWin ? away.color : '#ffffff');

    buildFinalConfetti();
  }

  /* ---------------- sonido ---------------- */

  const SOUND = window.ArtzikiSound;

  let hintTimer = null;
  let musicWanted = false;
  let musicKnown = false;

  function showHint(text, ms) {
    if (!el.hint) return;
    el.hint.textContent = text;
    el.hint.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { el.hint.hidden = true; }, ms || 6000);
  }

  function hideHint() {
    clearTimeout(hintTimer);
    if (el.hint) el.hint.hidden = true;
  }

  if (SOUND) {
    // el archivo no carga o no se puede reproducir
    SOUND.onMusicError = (err, text) => {
      showHint(text || 'No se pudo reproducir la musica: revisa public/audio/', 9000);
      console.warn('[artzikigol] musica no disponible:', err && err.message);
    };
    // el navegador bloquea la musica hasta que el usuario toca la pagina
    SOUND.onMusicBlocked = () => {
      showHint('Toca la pantalla o el altavoz para activar el sonido', 9000);
    };
  }

  // el icono refleja el estado real: desbloqueado y sin silenciar
  function updateSoundButton() {
    if (!SOUND || !el.sound) return;
    const on = SOUND.isUnlocked() && !SOUND.isMuted();
    el.sound.classList.toggle('is-on', on);
    el.sound.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.sound.title = on ? 'Silenciar' : 'Activar sonido';
    el.sound.setAttribute('aria-label', on ? 'Silenciar' : 'Activar sonido');
  }

  el.sound.addEventListener('click', () => {
    if (!SOUND) return;
    if (!SOUND.isUnlocked()) {
      // primer toque: desbloquea el audio (resume() es asincrono, hay que esperar)
      SOUND.unlock().then((ok) => {
        SOUND.setMuted(false);
        updateSoundButton();
        hideHint();
        if (!ok) showHint('Este navegador no permite sonido');
        else SOUND.horn(0.5);   // prueba de sonido
      });
      return;
    }
    // los siguientes toques silencian y reactivan
    const muted = SOUND.toggleMuted();
    updateSoundButton();
    hideHint();
    if (!muted) SOUND.horn(0.5);   // prueba de sonido
  });

  // la musica suena mientras el reloj esta parado (fin de tiempo, descanso o
  // pausa) y se corta en cuanto arranca un tiempo nuevo o un partido nuevo
  function syncMusicWithClock(stopped, first) {
    if (!SOUND) return;
    if (first) {
      // al abrir la pantalla no suena de golpe: espera a que se toque algo
      musicWanted = stopped;
      SOUND.setMusicWanted(stopped);
      return;
    }
    if (stopped === musicWanted) return;
    musicWanted = stopped;
    if (stopped) {
      SOUND.whistle();   // silbato del arbitro
      setTimeout(() => { if (musicWanted) SOUND.setMusicWanted(true); }, 1200);
    } else {
      SOUND.setMusicWanted(false);
    }
  }

  // sin un toque previo el navegador deja el sonido bloqueado
  setTimeout(() => {
    if (SOUND && !SOUND.isUnlocked()) showHint('Toca la pantalla o el altavoz para activar el sonido', 8000);
  }, 1500);

  /* ---------------- utilidades ---------------- */

  function fmtClock(seconds) {
    const s = Math.max(0, Math.round(seconds));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  function bump(node) {
    node.classList.remove('is-bump');
    void node.offsetWidth;
    node.classList.add('is-bump');
    setTimeout(() => node.classList.remove('is-bump'), 320);
  }

  function render(state) {
    const m = state.match;
    const home = m.home;
    const away = m.away;
    const phase = PHASES[m.phase] || PHASES.pre;

    document.documentElement.style.setProperty('--home', home.color);
    document.documentElement.style.setProperty('--away', away.color);

    el.title.textContent = m.title || 'ARTZIKIGOL';
    el.subtitle.textContent = m.subtitle || '';
    el.subtitle.hidden = !m.subtitle;

    el.nameHome.textContent = home.name;
    el.nameAway.textContent = away.name;

    // avatares: el bot sale del nombre del equipo
    setAvatar(el.imgHome, el.initialsHome, home.name, home.color);
    setAvatar(el.imgAway, el.initialsAway, away.name, away.color);

    if (String(el.scoreHome.textContent) !== String(home.score)) {
      el.scoreHome.textContent = home.score;
      if (lastScores.home !== home.score && lastScores.home !== null) bump(el.scoreHome);
    }
    if (String(el.scoreAway.textContent) !== String(away.score)) {
      el.scoreAway.textContent = away.score;
      if (lastScores.away !== away.score && lastScores.away !== null) bump(el.scoreAway);
    }
    lastScores = { home: home.score, away: away.score };

    // aviso de penalti en curso
    el.penHome.hidden = !(m.penalty && m.penalty.team === 'home');
    el.penAway.hidden = !(m.penalty && m.penalty.team === 'away');

    // el reloj esta detenido con el partido en marcha: aviso PARADO.
    // con un penalti en curso manda el aviso de penalti, no este.
    const paused = (m.phase === 'live' || m.phase === 'break') && !m.running && !m.penalty;
    el.pausa.classList.toggle('is-on', paused);

    el.status.className = 'status ' + (paused ? 'is-paused' : phase.cls);
    el.statusText.textContent = paused
      ? 'PARADO'
      : (m.phase === 'break' && m.longBreak ? 'DESCANSO LARGO' : phase.status);

    el.phase.textContent = paused
      ? 'PARADO'
      : (m.phase === 'break' && m.longBreak ? 'DESCANSO LARGO' : phase.phase);
    el.phase.className = 'center__phase ' + (paused ? 'is-paused' : m.phase === 'live' ? 'is-live' : m.phase === 'break' ? 'is-break' : '');

    el.periodLabel.textContent = 'TIEMPO ' + m.period;
    el.periodTotal.textContent = '/ ' + m.periods;

    // reloj
    el.clockDigits.textContent = fmtClock(m.clock);
    el.clock.classList.toggle('is-low', m.phase === 'live' && m.clock <= 60 && m.clock > 10);
    el.clock.classList.toggle('is-critical', m.phase === 'live' && m.clock <= 10);

    // puntos de tiempo
    if (el.dots.childElementCount !== m.periods) {
      el.dots.innerHTML = '';
      for (let i = 0; i < m.periods; i++) el.dots.appendChild(document.createElement('i'));
    }
    [...el.dots.children].forEach((dot, i) => {
      dot.classList.toggle('is-done', i + 1 < m.period || m.phase === 'finished');
      dot.classList.toggle('is-current', i + 1 === m.period && m.phase !== 'finished');
    });

    // fin de partido
    const finished = m.phase === 'finished';
    el.final.classList.toggle('is-on', finished);
    el.finalHome.textContent = home.score;
    el.finalAway.textContent = away.score;
    el.finalEvent.textContent = [m.title, m.subtitle].filter(Boolean).join('  ·  ');
    el.finalNameHome.textContent = home.name;
    el.finalNameAway.textContent = away.name;
    setAvatar(el.finalImgHome, el.finalInitialsHome, home.name, home.color);
    setAvatar(el.finalImgAway, el.finalInitialsAway, away.name, away.color);

    // el confeti solo se lanza al terminar, no en cada tic del reloj
    if (finished && !finalShown) {
      finalShown = true;
      showFinal(home, away);
    } else if (!finished) {
      finalShown = false;
    }

    // la musica arranca al parar el reloj y se corta al empezar otro tiempo
    const stopped = m.phase === 'break' || m.phase === 'finished' || (m.phase === 'live' && !m.running);
    syncMusicWithClock(stopped, !musicKnown);
    musicKnown = true;

    // el icono del altavoz refleja el estado real del sonido
    updateSoundButton();

    // El primer volcado solo memoriza el evento: no dispara avisos, porque
    // son hechos anteriores a la apertura de esta pantalla.
    if (firstRender) {
      firstRender = false;
      lastEventId = state.event ? state.event.id : null;
    } else {
      handleEvent(state.event, state);
    }
  }

  /* ---------------- eventos ---------------- */

  function handleEvent(event, state) {
    if (!event || event.id === lastEventId) return;
    lastEventId = event.id;
    const m = state.match;

    switch (event.kind) {
      case 'goal': {
        const team = m[event.team];
        el.golText.textContent = '¡GOL!';
        el.golTeam.textContent = team.name;
        setAvatar(el.golImg, el.golInitials, team.name, team.color);
        flashGol(team.color);
        celebrate(event.team, event.team === 'home' ? 'away' : 'home');
        if (SOUND) SOUND.horn();
        el.lastPlay.textContent = 'GOL de ' + team.name + ' (' + fmtClock(m.clock) + ')';
        break;
      }
      case 'undo': {
        const team = m[event.team];
        el.golText.textContent = 'ANULADO';
        el.golTeam.textContent = team.name;
        flashGol('#64748b');
        // el gol anulado deja al equipo sin scoring: el otro se lleva la alegria
        celebrate(event.team === 'home' ? 'away' : 'home', event.team);
        el.lastPlay.textContent = 'Gol anulado · ' + team.name;
        break;
      }
      case 'period-end': {
        el.lastPlay.textContent = 'Fin del tiempo ' + m.period;
        break;
      }
      case 'period-start': {
        el.lastPlay.textContent = 'Comienza el tiempo ' + m.period;
        break;
      }
      case 'match-end': {
        el.lastPlay.textContent = 'Fin del partido';
        break;
      }
      case 'penalty': {
        const team = m[event.team];
        el.golText.textContent = '¡PENALTI!';
        el.golTeam.textContent = team.name;
        flashGol(team.color, true);
        el.lastPlay.textContent = 'Penalti a favor de ' + team.name;
        break;
      }
      case 'penalty-off': {
        el.lastPlay.textContent = 'Penalti anulado · ' + m[event.team].name;
        break;
      }
      case 'reset': {
        stopCelebration();
        el.lastPlay.textContent = '—';
        break;
      }
    }
  }

  function flashGol(color, isPenalty) {
    el.gol.style.setProperty('--gol-color', color || '#fff');
    el.gol.classList.remove('is-on', 'is-penalty');
    void el.gol.offsetWidth;
    if (isPenalty) el.gol.classList.add('is-penalty');
    el.gol.classList.add('is-on');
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
      } catch (err) {
        console.error('[artzikigol] estado ilegible', err);
      }
    };

    es.onerror = () => {
      el.conn.classList.add('is-off');
      el.conn.querySelector('span').textContent = 'sin conexion';
    };
  }

  /* ---------------- extras ---------------- */

  function loadControlUrl() {
    fetch('/api/info')
      .then((r) => r.json())
      .then((data) => {
        if (data && data.host) {
          el.controlUrl.textContent = 'http://' + data.host + ':' + data.port + '/control';
        }
      })
      .catch(() => {});
  }

  el.fullscreen.addEventListener('click', () => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'f' || e.key === 'F') el.fullscreen.click();
  });

  connect();
  loadControlUrl();

  // primer volcado por si el SSE tarda
  fetch('/api/state')
    .then((r) => r.json())
    .then((data) => { if (data && data.state) render(data.state); })
    .catch(() => {});
})();
