# Tira de LED festiva mientras suena la musica - Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cuando el reloj se para (y la musica arranca) la tira de LED se enciende con un arcoiris animado; cuando arranca el tiempo, la musica se corta y la tira se apaga.

**Architecture:** La regla "suena musica" (reloj parado) se replica en el servidor: `lib/match.js` la calcula y avisa con un hook `onMusic(on)` cada vez que cambia. `server.js` traduce ese hook a `led.festa(on)`. `lib/led.js` pasa a tener un unico modo activo (gol > fiesta) porque solo un proceso puede usar `/dev/spidev0.0`. El efecto visual es un script de Python nuevo, `python_led/fiesta.py`, que se queda vivo hasta que lo matan.

**Tech Stack:** Node 18+ (sin dependencias), `node --test`, Python 3 + `spidev` (WS2812B por SPI).

**Spec:** `docs/superpowers/specs/2026-12-14-fiesta-led-design.md`

## Global Constraints

- Regla de musica (identica a `public/js/scoreboard.js:407`):
  `stopped = phase === 'break' || phase === 'finished' || (phase === 'live' && !running)`.
  La fase `pre` (partido en espera) **no** tiene musica.
- El LED sigue al **reloj**, no al audio real: si el navegador no puede sonar (sin
  gesto previo) los LED se encienden igual.
- Un solo proceso de Python a la vez: la prioridad es **gol > fiesta**.
- La fiesta se apaga **en el acto** cuando la musica se corta; el efecto de gol
  (5 s) **no** se corta y la fiesta vuelve al terminar.
- Si el script de la fiesta falla (no hay SPI, falta `spidev`), se avisa **una
  sola vez** y **no** se relanza en bucle.
- Sin dependencias nuevas. Node >= 18. Python 3.
- **No se hace `git commit`**: commitea el usuario (regla del repo).
- Comentarios y codigo en el estilo del repo: castellano, `;` al final de las
  lineas, `const`/`let`, sin librerias externas.

## Review Focus

- El navegador bloquea la musica (autoplay) -> los LED se encienden igual
  (el LED depende del reloj, no del audio). Test en Task 1.
- Un penalti para el reloj -> hay musica -> hay fiesta. Test en Task 1.
- La Pi no tiene SPI o falta `spidev` -> aviso una vez, sin bucle de relanzados.
  Test en Task 2.
- Un gol marcado durante el descanso -> la fiesta y el gol nunca se pisan
  (nunca dos procesos en `/dev/spidev0.0`). Test en Task 2.
- El servidor arranca con el partido ya parado -> la fiesta se enciende sola.
  Test en Task 1 y Task 4.
- El partido termina (`finished`) -> la musica sigue y la fiesta sigue. Test en
  Task 1.
- La fase `pre` (antes de empezar) -> sin musica y sin LEDs. Test en Task 1.

---

### Task 1: `lib/match.js` - el hook `onMusic`

**Files:**
- Modify: `lib/match.js` (dentro de `createMatch`: helper, hook y las llamadas)
- Test: `test/match.test.js`

**Interfaces:**
- Consumes: nada (arranca desde cero).
- Produces: `createMatch({ ..., onMusic })` donde `onMusic` es
  `(playing: boolean) => void`, se llama **solo** cuando el estado de la musica
  cambia. `createMatch` devuelve el mismo objeto de antes (no cambia la API
  publica).

- [ ] **Step 1: Anadir el hook a las ayudas del test**

En `test/match.test.js`, el helper `partido()` (linea ~30) recoge los avisos.
Anadir `musica: []` al objeto `avisos` y el hook:

```js
const avisos = { saved: 0, sent: 0, goles: [], musica: [] };
const m = createMatch({
  now: r.now,
  onSave: () => { avisos.saved += 1; },
  onBroadcast: () => { avisos.sent += 1; },
  onGoal: (team) => { avisos.goles.push(team); },
  onMusic: (playing) => { avisos.musica.push(playing); }
});
```

- [ ] **Step 2: Escribir los tests que fallan**

Anadir al final de `test/match.test.js`:

```js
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
```

- [ ] **Step 3: Ejecutar los tests y verlos fallar**

Run: `node --test test/match.test.js`
Expected: FAIL en los tests nuevos (`p.avisos.musica` es `undefined` o vacio: el
hook `onMusic` todavia no existe).

- [ ] **Step 4: Implementar el hook en `lib/match.js`**

En `createMatch` (junto a los demas hooks, ~linea 75) anadir:

```js
const onMusic = typeof options.onMusic === 'function' ? options.onMusic : () => {};
```

Anadir junto a `isLongBreak()` (~linea 97) el helper y el sincronizador:

```js
/**
 * Suena musica mientras el reloj esta parado (fin de tiempo, descanso,
 * pausa del arbitro o fin del partido). Es la misma regla que usa el
 * marcador en el navegador (public/js/scoreboard.js): el LED sigue al
 * reloj, no al audio real.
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
```

Declarar `let musicOn = false;` junto a `let state = defaultState();`.

Llamar a `syncMusic()`:
- en `applyAction()`, justo despues del `switch` y antes de `onSave()`;
- en `tick()`, dentro de la rama `if (remaining() <= 0)` (tras cambiar la
  fase), antes de `onSave()`/`onBroadcast()`;
- en `load()`, al final (tras forzar `running = false`).

En `load()` la musica se decide con el estado recien cargado: si el partido se
guarda en un descanso, la fiesta se enciende al arrancar el servidor.

- [ ] **Step 5: Ejecutar los tests y verlos pasar**

Run: `node --test test/match.test.js`
Expected: PASS (todos, los antiguos y los nuevos).

---

### Task 2: `lib/led.js` - el modo fiesta

**Files:**
- Modify: `lib/led.js`
- Test: `test/led.test.js`

**Interfaces:**
- Consumes: nada de otras tareas.
- Produces:
  - `createLed({ ..., fiestaScript })` con `fiestaScript` =
    `python_led/fiesta.py` por defecto (ruta absoluta como `DEFAULT_SCRIPT`).
  - `led.festa(on: boolean)`: enciende (`true`) o apaga (`false`) el ambiente
    festivo. No hace nada si la tira esta desactivada (`enabled: false`).
  - `led.goal(team)` y `led.stop()` siguen igual.

- [ ] **Step 1: Anadir el script de fiesta a las ayudas del test**

En `test/led.test.js`, el helper `tira()` (linea ~49) pasa las opciones al
`createLed`. Anadir:

```js
fiestaScript: '/opt/artzikigol/python_led/fiesta.py',
```

- [ ] **Step 2: Escribir los tests que fallan**

Anadir al final de `test/led.test.js`:

```js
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

test('con la tira desactivada no se lanza la fiesta', () => {
  const t = tira({ enabled: false });
  t.led.festa(true);
  t.led.festa(false);

  assert.equal(t.calls.length, 0);
});
```

- [ ] **Step 3: Ejecutar los tests y verlos fallar**

Run: `node --test test/led.test.js`
Expected: FAIL (`t.led.festa is not a function`).

- [ ] **Step 4: Implementar el modo fiesta en `lib/led.js`**

Cambios en `createLed`:

1. Nueva constante junto a `DEFAULT_SCRIPT`:

```js
const DEFAULT_FIESTA_SCRIPT = path.join(__dirname, '..', 'python_led', 'fiesta.py');
```

y exportarla en `module.exports`.

2. Nueva opcion: `const fiestaScript = options.fiestaScript || DEFAULT_FIESTA_SCRIPT;`

3. Estado nuevo (junto a `current` / `pending`):

```js
let currentMode = null;  // 'goal' | 'fiesta': que esta corriendo
let fiesta = false;      // el ambiente festivo esta pedido
let fiestaFallida = false; // el script fallo: no se reintenta en bucle
```

4. `start(arg)` pasa a `start(mode, arg)`: `mode` es `'goal'` o `'fiesta'`.
   Los argumentos del spawn son `[script, arg]` para el gol y `[fiestaScript]`
   para la fiesta. Guardar `currentMode = mode` al lanzar.

5. La funcion `finish` (dentro de `start`) termina llamando a `next()` en vez de
   arrancar lo pendiente a mano. `next()` decide lo que toca ahora:

```js
// que toca ahora: un gol pendiente, la fiesta, o nada
function next() {
  if (pending) {
    const arg = pending;
    pending = null;
    start('goal', arg);
    return;
  }
  if (fiesta && !fiestaFallida) start('fiesta');
}
```

6. `goal(team)` deja de arrancar el proceso a mano: pone el equipo en `pending`
   y, si hay algo corriendo, lo mata (SIGINT + escalon a SIGKILL). Si no hay
   nada corriendo, llama a `next()`.

7. Nueva funcion publica:

```js
/**
 * Enciende (o apaga) el ambiente festivo: la tira se ilumina mientras
 * suena la musica y se apaga en cuanto se corta.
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
  if (!current) next();
  // si corre el efecto de gol, la fiesta espera a que termine
}
```

8. `killCurrent()` (nuevo): manda SIGINT al proceso vivo y arma el escalon a
   SIGKILL, **sin** poner `current = null` todavia (el proceso sigue vivo hasta
   que sale: asi nunca hay dos procesos peleando por `/dev/spidev0.0`).

9. En `finish`, cuando el proceso muere con codigo distinto de 0 y era la
   fiesta, poner `fiestaFallida = true` (asi `next()` no la relanza). Cuando
   muere con codigo 0 o por una senal (parada educada), `next()` decide.

10. `stop()` (parada del servidor): ademas de lo que ya hace, poner
    `fiesta = false` y `pending = null`, para que no se relance nada.

11. Devolver `{ goal, stop, festa }`.

- [ ] **Step 5: Ejecutar los tests y verlos pasar**

Run: `node --test test/led.test.js`
Expected: PASS (todos, los antiguos y los nuevos).

---

### Task 3: `python_led/fiesta.py` - el arcoiris

**Files:**
- Create: `python_led/fiesta.py`

**Interfaces:**
- Consumes: `Ws2812SpiStrip` y `LED_COUNT` de `python_led/gol_marcador.py`
  (se importan; `gol_marcador.py` no ejecuta nada al importarse porque tiene
  su `if __name__ == "__main__"`).
- Produces: un script que se queda vivo hasta que lo maten y limpia la tira
  al morir. Se lanza igual que el del gol: `python3 python_led/fiesta.py` (sin
  argumentos).

- [ ] **Step 1: Escribir el script**

```python
import colorsys
import time

from gol_marcador import LED_COUNT, Ws2812SpiStrip

STEP_DELAY = 0.04   # segundos entre fotogramas
HUE_STEP = 0.02     # quanto gira el arcoiris en cada fotograma


def rainbow_effect(strip, count, hue_offset=0.0):
    """Un arcoiris que recorre la tira sin parar."""
    while True:
        for idx in range(count):
            hue = ((idx / count) + hue_offset) % 1.0
            r, g, b = colorsys.hsv_to_rgb(hue, 1.0, 1.0)
            strip.set_pixel(idx, (int(r * 255), int(g * 255), int(b * 255)))
        strip.show()
        hue_offset = (hue_offset + HUE_STEP) % 1.0
        time.sleep(STEP_DELAY)


def main() -> None:
    strip = Ws2812SpiStrip(LED_COUNT, brightness=0.7)
    try:
        rainbow_effect(strip, LED_COUNT)
    except KeyboardInterrupt:
        pass
    finally:
        # al morir (SIGINT) la tira se queda apagada
        strip.close()


if __name__ == "__main__":
    main()
```

Los 23 LED entran en el arcoiris (tambien el 11, que en el efecto de gol es el
separador central).

- [ ] **Step 2: Comprobar que el script es valido**

Run: `python3 -m py_compile python_led/fiesta.py`
Expected: sin salida y codigo 0.

- [ ] **Step 3: Comprobar que el import funciona (sin SPI)**

En la Raspberry Pi `spidev` existe; aqui no. Comprobar solo la sintaxis del
import con un modulo falso:

Run: `python3 -c "import sys, types; m = types.ModuleType('spidev'); m.SpiDev = object; sys.modules['spidev'] = m; sys.path.insert(0, 'python_led'); import fiesta; print(fiesta.LED_COUNT)"`
Expected: `23`.

---

### Task 4: `server.js` - cablear el hook y el script de la fiesta

**Files:**
- Modify: `server.js`
- Modify: `test/fake_led.js`
- Test: `test/server.led.test.js`

**Interfaces:**
- Consumes: `createMatch({ onMusic })` (Task 1) y
  `createLed({ fiestaScript })` + `led.festa(on)` (Task 2).
- Produces: variable de entorno `ARTZIKIGOL_LED_FIESTA_SCRIPT` (por defecto
  `python_led/fiesta.py`).

- [ ] **Step 1: Escribir el test de integracion que falla**

En `test/server.led.test.js`, anadir al principio (antes de los `require`):

```js
process.env.ARTZIKIGOL_LED_FIESTA_SCRIPT = path.join(__dirname, 'fake_led.js');
```

Anadir una ayuda que espera una linea concreta (el fichero lo comparten los
tests del archivo):

```js
/** Espera a que el fichero tenga una linea concreta. */
async function esperarLinea(texto, ms = 4000) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    if (leidas().includes(texto)) return leidas();
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`la tira no escribio "${texto}" (llego a: ${leidas().join(',') || 'nada'})`);
}
```

Y anadir el test:

```js
test('parar el reloj enciende la tira y arrancarla la apaga', async (t) => {
  await start();
  t.after(async () => {
    await stop();
    fs.rmSync(DIR, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${server.address().port}`;

  // el test anterior borra el directorio temporal: hay que rehacerlo
  fs.mkdirSync(DIR, { recursive: true });

  // el reloj en marcha: no hay musica
  await fetch(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'clock', op: 'start' })
  });

  // el arbitro para el reloj: arranca la musica (y la fiesta)
  await fetch(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'clock', op: 'pause' })
  });

  const lineas = await esperarLinea('fiesta');
  assert.ok(lineas.includes('fiesta'), 'la tira se enciende con la musica');

  // el arbitro arranca el tiempo: la musica (y la fiesta) se cortan
  await fetch(`${base}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'clock', op: 'start' })
  });

  await esperarLinea('fiesta-off');
});
```

- [ ] **Step 2: Ejecutar el test y verlo fallar**

Run: `node --test test/server.led.test.js`
Expected: FAIL (el servidor no lanza ningun script de fiesta).

- [ ] **Step 3: Enseñar al script de mentira a hacer de fiesta**

En `test/fake_led.js`, cambiar la escritura para que sin equipo escriba
`fiesta`, y que en ese caso se quede vivo hasta que lo maten:

```js
const etiqueta = process.argv[2] || 'fiesta';

fs.appendFileSync(salida, `${etiqueta}\n`);

if (etiqueta === 'fiesta') {
  // la fiesta no se acaba sola: se queda hasta que la maten
  process.on('SIGINT', () => {
    fs.appendFileSync(salida, 'fiesta-off\n');
    process.exit(0);
  });
} else {
  setTimeout(() => process.exit(0), ms);
}
```

- [ ] **Step 4: Cablear el servidor**

En `server.js`, junto a las demas variables de la tira (~linea 40):

```js
const LED_FIESTA_SCRIPT = process.env.ARTZIKIGOL_LED_FIESTA_SCRIPT || path.join(ROOT, 'python_led', 'fiesta.py');
```

En el `createLed` (~linea 42) anadir `fiestaScript: LED_FIESTA_SCRIPT,`.

En el `createMatch` (~linea 52) anadir el hook:

```js
onMusic: (playing) => led.festa(playing)
```

- [ ] **Step 5: Ejecutar el test y verlo pasar**

Run: `node --test test/server.led.test.js`
Expected: PASS (los dos tests del archivo).

---

### Task 5: README

**Files:**
- Modify: `README.md` (seccion "Tira de LED (Raspberry Pi 5)")

**Interfaces:**
- Consumes: nada.
- Produces: nada.

- [ ] **Step 1: Documentar el comportamiento y la variable nueva**

En la seccion "Tira de LED", despues del parrafo que explica el efecto de gol,
anadir:

```markdown
Cuando el reloj se para (fin de tiempo, descanso, pausa del arbitro o final del
partido) la musica arranca y la tira se enciende con un **arcoiris animado**.
En cuanto arranca el tiempo, la musica se corta y la tira se apaga.
```

Y en la tabla de variables de entorno, anadir una fila:

```markdown
| `ARTZIKIGOL_LED_FIESTA_SCRIPT` | `python_led/fiesta.py` | ruta del script de la fiesta |
```

- [ ] **Step 2: Ejecutar toda la suite**

Run: `npm test`
Expected: PASS (todos los tests).

- [ ] **Step 3: Revisar el diff**

Run: `git diff`
Expected: solo los ficheros del plan (sin `data/state.json` ni secretos).
