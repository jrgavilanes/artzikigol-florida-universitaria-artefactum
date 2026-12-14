'use strict';

/**
 * artzikigol - tests del partido (logica pura)
 * ------------------------------------------------------------------
 *   npm test
 *
 * No hay red ni ficheros: el reloj se inyecta, asi que los tests van
 * rapido y no dependen del tiempo real.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMatch } = require('../lib/match.js');

/* ------------------------------------------------------------------ *
 * Ayudas
 * ------------------------------------------------------------------ */

/** Reloj falso: los tests pueden avanzar el tiempo a voluntad. */
function reloj(t0 = 1700000000000) {
  let t = t0;
  return {
    now: () => t,
    pasar: (ms) => { t += ms; }
  };
}

/** Partido de prueba con reloj inyectado. */
function partido(opts = {}) {
  const r = reloj();
  const avisos = { saved: 0, sent: 0, goles: [], musica: [] };
  const m = createMatch({
    now: r.now,
    onSave: () => { avisos.saved += 1; },
    onBroadcast: () => { avisos.sent += 1; },
    onGoal: (team) => { avisos.goles.push(team); },
    onMusic: (playing) => { avisos.musica.push(playing); }
  });
  return { m, r, avisos };
}

/** Atajo: aplica una accion y devuelve el resultado. */
function act(m, body) {
  return m.applyAction(body);
}

/** Deja el partido en marcha (tiempo 1, reloj corriendo). */
function enMarcha(p) {
  act(p.m, { action: 'clock', op: 'start' });
  return p;
}

const m = (p) => p.m.state.match;

/* ------------------------------------------------------------------ *
 * Estado inicial
 * ------------------------------------------------------------------ */

test('el estado inicial es el del reglamento', () => {
  const { m: mt } = partido();
  const s = mt.state.match;
  assert.equal(s.phase, 'pre');
  assert.equal(s.running, false);
  assert.equal(s.clock, 15 * 60);
  assert.equal(s.period, 1);
  assert.equal(s.periods, 4);
  assert.equal(s.home.score, 0);
  assert.equal(s.away.score, 0);
  assert.equal(s.penalty, null);
});

/* ------------------------------------------------------------------ *
 * Modo del panel: que botones se pueden pulsar
 * ------------------------------------------------------------------ */

test('el modo depende del estado del partido', () => {
  const p = partido();
  assert.equal(p.m.controlMode(), 'open', 'en espera el panel va libre');

  act(p.m, { action: 'clock', op: 'start' });
  assert.equal(p.m.controlMode(), 'open', 'con el reloj en marcha, todo');

  act(p.m, { action: 'clock', op: 'pause' });
  assert.equal(p.m.controlMode(), 'stopped', 'reloj parado: solo arrancar');

  act(p.m, { action: 'clock', op: 'start' });
  act(p.m, { action: 'penalty', team: 'home' });
  assert.equal(p.m.controlMode(), 'penalty', 'con aviso de penalti manda el penalti');

  act(p.m, { action: 'goal', team: 'home' });
  act(p.m, { action: 'phase', op: 'finish' });
  assert.equal(p.m.controlMode(), 'finished', 'partido terminado');
});

test('tabla de acciones permitidas en cada modo', () => {
  const ACCIONES = [
    ['goal', { action: 'goal', team: 'home' }],
    ['undo', { action: 'undo', team: 'home' }],
    ['penalty', { action: 'penalty', team: 'home' }],
    ['clock start', { action: 'clock', op: 'start' }],
    ['clock pause', { action: 'clock', op: 'pause' }],
    ['clock reset', { action: 'clock', op: 'reset' }],
    ['clock set', { action: 'clock', op: 'set', value: 60 }],
    ['phase live', { action: 'phase', op: 'live' }],
    ['phase finish', { action: 'phase', op: 'finish' }],
    ['period next', { action: 'period', op: 'next' }],
    ['settings', { action: 'settings', periods: 3 }],
    ['teams', { action: 'teams', homeName: 'X' }],
    ['swap', { action: 'swap' }],
    ['reset', { action: 'reset' }],
    ['resetAll', { action: 'resetAll' }],
    ['start', { action: 'start' }]
  ];

  // modo -> acciones que SI se permiten
  const ESPERADO = {
    // «start» solo vale con el partido terminado
    open: ACCIONES.map(([n]) => n).filter((n) => n !== 'start'),
    stopped: ['clock start', 'settings', 'teams', 'swap'],
    // con aviso de penalti se puede cancelar el aviso (el de su propio
    // equipo; el del otro equipo no, ver el test de abajo)
    penalty: ['goal', 'penalty', 'clock start', 'clock pause', 'settings', 'teams', 'swap'],
    finished: ['start']
  };

  const p = partido();
  const { m: mt } = p;

  for (const [modo, permitidas] of Object.entries(ESPERADO)) {
    // se deja el partido en el modo pedido
    mt.load({ match: {} });
    if (modo === 'stopped') {
      act(mt, { action: 'clock', op: 'start' });
      act(mt, { action: 'clock', op: 'pause' });
    } else if (modo === 'penalty') {
      act(mt, { action: 'clock', op: 'start' });
      act(mt, { action: 'penalty', team: 'home' });
    } else if (modo === 'finished') {
      act(mt, { action: 'phase', op: 'finish' });
    } else {
      act(mt, { action: 'clock', op: 'start' });
    }
    assert.equal(mt.controlMode(), modo, `modo ${modo}`);

    for (const [nombre, body] of ACCIONES) {
      const esperado = permitidas.includes(nombre);
      const d = mt.descriptorOf(body.action, body);
      assert.equal(
        mt.isAllowed(d),
        esperado,
        `modo ${modo}: ${nombre} ${esperado ? 'deberia' : 'no deberia'} estar permitido`
      );
    }
  }
});

test('en penalti se puede cancelar el aviso pero no cambiar de equipo', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'penalty', team: 'home' });

  const mismo = p.m.descriptorOf('penalty', { team: 'home' });
  const otro = p.m.descriptorOf('penalty', { team: 'away' });
  assert.equal(p.m.isAllowed(mismo), true, 'cancelar el aviso si se puede');
  assert.equal(p.m.isAllowed(otro), false, 'cambiar de equipo no');

  const r = act(p.m, { action: 'penalty', team: 'away' });
  assert.equal(r.ok, false);
  assert.match(r.error, /penalti/i);
});

/* ------------------------------------------------------------------ *
 * El servidor rechaza lo que no toca
 * ------------------------------------------------------------------ */

test('el servidor rechaza las acciones invalidas', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'clock', op: 'pause' });

  const r = act(p.m, { action: 'goal', team: 'home' });
  assert.equal(r.ok, false);
  assert.match(r.error, /parado/i);
  assert.equal(m(p).home.score, 0, 'el gol no se cuenta');

  const r2 = act(p.m, { action: 'period', op: 'next' });
  assert.equal(r2.ok, false);
  assert.equal(m(p).period, 1, 'el tiempo no cambia');
});

test('con el partido terminado solo vale iniciar partido', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'phase', op: 'finish' });

  for (const body of [
    { action: 'goal', team: 'home' },
    { action: 'clock', op: 'start' },
    { action: 'period', op: 'next' },
    { action: 'settings', periods: 2 },
    { action: 'reset' }
  ]) {
    assert.equal(act(p.m, body).ok, false, `${body.action} deberia estar bloqueada`);
  }

  const r = act(p.m, { action: 'start' });
  assert.equal(r.ok, true);
  assert.equal(m(p).phase, 'pre');
  assert.equal(m(p).period, 1);
  assert.equal(m(p).home.score, 0);
});

test('iniciar partido solo vale con el partido terminado', () => {
  const p = partido();
  const r = act(p.m, { action: 'start' });
  assert.equal(r.ok, false);
});

/* ------------------------------------------------------------------ *
 * El reloj
 * ------------------------------------------------------------------ */

test('el reloj corre y se para donde toca', () => {
  const p = partido();
  act(p.m, { action: 'clock', op: 'start' });
  assert.equal(m(p).running, true);
  assert.equal(m(p).phase, 'live');

  p.r.pasar(30 * 1000);
  assert.equal(p.m.snapshot().match.clock, 15 * 60 - 30);

  act(p.m, { action: 'clock', op: 'pause' });
  assert.equal(m(p).running, false);

  p.r.pasar(60 * 1000);
  assert.equal(p.m.snapshot().match.clock, 15 * 60 - 30, 'en pausa el reloj no corre');
});

test('arrancar un reloj ya en marcha no le hace retroceder', () => {
  const p = partido();
  act(p.m, { action: 'clock', op: 'start' });
  p.r.pasar(20 * 1000);

  act(p.m, { action: 'clock', op: 'start' });

  assert.equal(p.m.snapshot().match.clock, 15 * 60 - 20, 'el reloj no vuelve atras');
});

test('reiniciar el reloj devuelve el tiempo del tramo', () => {
  const p = partido();
  act(p.m, { action: 'clock', op: 'start' });
  p.r.pasar(60 * 1000);
  act(p.m, { action: 'clock', op: 'reset' });

  assert.equal(m(p).running, false);
  assert.equal(m(p).clock, 15 * 60);
});

test('el reloj llega a cero y pasa a descanso', () => {
  const p = partido();
  act(p.m, { action: 'clock', op: 'start' });
  act(p.m, { action: 'clock', op: 'set', value: 2 });
  p.r.pasar(3000);

  p.m.tick();

  assert.equal(m(p).phase, 'break');
  assert.equal(m(p).running, true);
  assert.equal(m(p).clock, 2 * 60, 'descanso entre tiempos: 2 min');
  assert.equal(m(p).period, 1, 'sigue en el tiempo 1 durante el descanso');
});

test('al acabar el descanso empieza el tiempo siguiente', () => {
  const p = partido();
  act(p.m, { action: 'clock', op: 'start' });
  act(p.m, { action: 'clock', op: 'set', value: 1 });
  p.r.pasar(2000);
  p.m.tick();
  assert.equal(m(p).phase, 'break');

  p.r.paser?.();
  p.r.pasar(2 * 60 * 1000);
  p.m.tick();

  assert.equal(m(p).phase, 'live');
  assert.equal(m(p).period, 2);
  assert.equal(m(p).clock, 15 * 60);
});

test('el descanso largo va entre el 2º y el 3º tiempo', () => {
  const p = partido();
  act(p.m, { action: 'clock', op: 'start' });
  act(p.m, { action: 'period', op: 'set', value: 2 });
  act(p.m, { action: 'clock', op: 'set', value: 1 });
  p.r.pasar(2000);
  p.m.tick();

  assert.equal(m(p).phase, 'break');
  assert.equal(m(p).clock, 5 * 60, 'descanso largo: 5 min');
  assert.equal(p.m.snapshot().match.longBreak, true);
});

test('al acabar el ultimo tiempo el partido se finishes', () => {
  const p = partido();
  act(p.m, { action: 'settings', periods: 1 });
  act(p.m, { action: 'clock', op: 'start' });
  act(p.m, { action: 'clock', op: 'set', value: 1 });
  p.r.pasar(2000);
  p.m.tick();

  assert.equal(m(p).phase, 'finished');
  assert.equal(m(p).running, false);
  assert.equal(m(p).clock, 0);
  assert.equal(p.m.controlMode(), 'finished');
});

/* ------------------------------------------------------------------ *
 * Penalti
 * ------------------------------------------------------------------ */

test('el penalti para el reloj', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'penalty', team: 'home' });

  assert.equal(m(p).running, false, 'el reloj se para');
  assert.equal(m(p).penalty.team, 'home');
  assert.equal(m(p).penalty.paused, true);
  assert.equal(m(p).penalty.until, null, 'con el reloj parado el aviso no caduca');
});

test('el gol resuelve el penalti y reanuda el reloj solo', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'penalty', team: 'home' });
  act(p.m, { action: 'goal', team: 'home' });

  assert.equal(m(p).penalty, null, 'el aviso desaparece');
  assert.equal(m(p).running, true, 'el reloj vuelve a correr');
  assert.equal(m(p).home.score, 1);
  assert.equal(p.m.controlMode(), 'open');
});

test('cancelar el penalti tambien reanuda el reloj', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'penalty', team: 'away' });
  act(p.m, { action: 'penalty', team: 'away' });

  assert.equal(m(p).penalty, null);
  assert.equal(m(p).running, true);
});

test('el aviso de penalti caduca si el arbitro vuelve a arrancar el reloj', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'penalty', team: 'home' });
  act(p.m, { action: 'clock', op: 'start' });

  assert.equal(m(p).penalty.until, p.r.now() + 30000, 'el aviso recupera su caducidad');

  p.r.pasar(31 * 1000);
  p.m.tick();

  assert.equal(m(p).penalty, null, 'el aviso caduca solo');
});

test('con el reloj parado por el penalti el aviso no caduca', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'penalty', team: 'home' });

  p.r.pasar(60 * 1000);
  p.m.tick();

  assert.ok(m(p).penalty, 'el aviso sigue: el arbitro necesita tiempo para el lance');
});

/* ------------------------------------------------------------------ *
 * Marcador
 * ------------------------------------------------------------------ */

test('los goles se suman y se pueden deshacer por equipo', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'goal', team: 'home' });
  act(p.m, { action: 'goal', team: 'away' });
  act(p.m, { action: 'goal', team: 'home' });

  assert.equal(m(p).home.score, 2);
  assert.equal(m(p).away.score, 1);

  act(p.m, { action: 'undo', team: 'home' });
  assert.equal(m(p).home.score, 1);
  assert.equal(m(p).away.score, 1, 'deshacer un gol no toca al otro equipo');
});

test('deshacer sin goles no rompe nada', () => {
  const p = partido();
  enMarcha(p);
  const r = act(p.m, { action: 'undo', team: 'home' });
  assert.equal(r.ok, true);
  assert.equal(m(p).home.score, 0);
});

test('el marcador no baja de cero', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'undo', team: 'home' });
  act(p.m, { action: 'undo', team: 'home' });
  assert.equal(m(p).home.score, 0);
});

/* ------------------------------------------------------------------ *
 * Reinicios
 * ------------------------------------------------------------------ */

test('reiniciar el partido deja el marcador a cero y el tiempo 1', () => {
  const p = partido();
  act(p.m, { action: 'teams', homeName: 'Gorbeaxx', awayName: 'Artziniega' });
  enMarcha(p);
  act(p.m, { action: 'goal', team: 'home' });

  act(p.m, { action: 'reset' });

  assert.equal(m(p).home.score, 0);
  assert.equal(m(p).away.score, 0);
  assert.equal(m(p).period, 1);
  assert.equal(m(p).phase, 'pre');
  assert.equal(m(p).running, false);
  assert.equal(m(p).home.name, 'Gorbeaxx', 'los nombres se conservan');
});

test('restablecer todo vuelve a los valores por defecto y conserva los nombres', () => {
  const p = partido();
  act(p.m, { action: 'teams', homeName: 'Gorbeaxx', awayName: 'Artziniega', homeColor: '#a78bfa' });
  act(p.m, { action: 'settings', periods: 2 });

  act(p.m, { action: 'resetAll' });

  assert.equal(m(p).home.name, 'Gorbeaxx', 'los nombres se conservan');
  assert.equal(m(p).home.color, '#a78bfa', 'los colores se conservan');
  assert.equal(m(p).periods, 4, 'los tiempos vuelven al valor por defecto');
  assert.equal(m(p).phase, 'pre');
});

/* ------------------------------------------------------------------ *
 * Carga y guardado
 * ------------------------------------------------------------------ */

test('el estado guardado se carga sin dejar el reloj corriendo', () => {
  const p = partido();
  p.m.load({
    match: {
      phase: 'live',
      running: true,
      anchor: 123,
      clock: 100,
      home: { name: 'A', score: 3 },
      away: { name: 'B', score: 2 },
      penalty: { team: 'home', id: 'x', until: 1 }
    },
    goals: [{ id: 'g1', team: 'home' }]
  });

  assert.equal(m(p).running, false, 'el reloj no queda corriendo tras reiniciar');
  assert.equal(m(p).anchor, 0);
  assert.equal(m(p).penalty, null, 'un penalti no sobrevive al reinicio');
  assert.equal(m(p).home.name, 'A');
  assert.equal(m(p).home.score, 3);
  assert.equal(p.m.state.goals.length, 1);
});

test('el estado guardado sin penalty no rompe la carga', () => {
  const p = partido();
  p.m.load({ match: { home: { exclusions: ['x'] } } });
  assert.equal(m(p).home.exclusions, undefined, 'se limpian los campos viejos');
  assert.equal(m(p).home.name, 'LOCAL');
});

/* ------------------------------------------------------------------ *
 * Avisos a los clientes
 * ------------------------------------------------------------------ */

test('cada accion avisa a los clientes', () => {
  const p = partido();
  const antes = p.avisos.sent;
  act(p.m, { action: 'goal', team: 'home' });
  assert.equal(p.avisos.sent, antes + 1);

  // con el reloj parado el gol esta bloqueado: no avisa a nadie
  act(p.m, { action: 'clock', op: 'start' });
  act(p.m, { action: 'clock', op: 'pause' });
  const antes2 = p.avisos.sent;
  act(p.m, { action: 'goal', team: 'home' });
  assert.equal(p.avisos.sent, antes2, 'una accion rechazada no avisa');
});

/* ------------------------------------------------------------------ *
 * La tira de LED
 * ------------------------------------------------------------------ */

test('al marcar un gol se avisa a la tira del equipo', () => {
  const p = partido();

  act(p.m, { action: 'goal', team: 'home' });
  assert.deepEqual(p.avisos.goles, ['home']);

  act(p.m, { action: 'goal', team: 'away' });
  assert.deepEqual(p.avisos.goles, ['home', 'away']);
});

test('solo un gol de verdad enciende la tira', () => {
  const p = partido();

  act(p.m, { action: 'undo', team: 'home' });
  act(p.m, { action: 'setScore', team: 'home', score: 3 });
  act(p.m, { action: 'penalty', team: 'home' });
  act(p.m, { action: 'teams', homeName: 'A' });

  assert.deepEqual(p.avisos.goles, [], 'ni deshacer ni el resto encienden la tira');
});

test('un gol rechazado no enciende la tira', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'clock', op: 'pause' });

  const r = act(p.m, { action: 'goal', team: 'home' });

  assert.equal(r.ok, false);
  assert.deepEqual(p.avisos.goles, [], 'el reloj parado bloquea el gol');
});

test('el gol que resuelve un penalti tambien enciende la tira', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'penalty', team: 'away' });

  act(p.m, { action: 'goal', team: 'away' });

  assert.deepEqual(p.avisos.goles, ['away']);
});

/* ------------------------------------------------------------------ *
 * Musica: el aviso que enciende la tira cuando el reloj se para
 * ------------------------------------------------------------------ */

test('al parar el reloj se avisa de que empieza la musica', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'clock', op: 'pause' });
  assert.deepEqual(p.avisos.musica, [true]);
});

test('al arrancar el reloj se avisa de que se corta la musica', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'clock', op: 'pause' });
  act(p.m, { action: 'clock', op: 'start' });
  assert.deepEqual(p.avisos.musica, [true, false]);
});

test('mientras el reloj corre no hay musica', () => {
  const p = partido();
  act(p.m, { action: 'teams', homeName: 'A' });   // en espera (fase pre)
  assert.deepEqual(p.avisos.musica, [], 'en espera no hay musica');

  enMarcha(p);
  act(p.m, { action: 'teams', homeName: 'B' });
  assert.deepEqual(p.avisos.musica, [], 'el aviso solo sale al cambiar');
});

test('en el descanso y al final del partido hay musica', () => {
  const p = partido();
  act(p.m, { action: 'phase', op: 'break' });
  act(p.m, { action: 'phase', op: 'live' });
  act(p.m, { action: 'phase', op: 'finish' });
  assert.deepEqual(p.avisos.musica, [true, false, true]);
});

test('el fin de un tiempo avisa de que empieza la musica', () => {
  const p = partido();
  enMarcha(p);
  p.r.pasar(16 * 60 * 1000);   // el reloj se agota
  p.m.tick();
  assert.deepEqual(p.avisos.musica, [true]);
});

test('al terminar el descanso se avisa de que se corta la musica', () => {
  const p = partido();
  act(p.m, { action: 'phase', op: 'break' });
  p.r.pasar(4 * 60 * 1000);
  p.m.tick();
  assert.deepEqual(p.avisos.musica, [true, false]);
});

test('con un penalti (reloj parado) tambien hay musica', () => {
  const p = partido();
  enMarcha(p);
  act(p.m, { action: 'penalty', team: 'home' });
  assert.deepEqual(p.avisos.musica, [true]);
});

test('al cargar un partido ya parado se avisa de la musica', () => {
  const p = partido();
  act(p.m, { action: 'phase', op: 'break' });
  const guardado = JSON.parse(JSON.stringify(p.m.state));
  const p2 = partido();
  p2.m.load(guardado);
  assert.deepEqual(p2.avisos.musica, [true]);
});
