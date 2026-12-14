# Tira de LED festiva mientras suena la musica

## Que quiere

- Cuando el reloj se para (fin de tiempo, descanso, descanso largo, pausa del
  arbitro o fin del partido) arranca la musica y la tira de LED se enciende con
  un arcoiris animado.
- Cuando arranca el tiempo, la musica se corta y la tira se apaga.

## Donde se decide

La regla "suena musica" existe hoy en el navegador
(`public/js/scoreboard.js:407`):

```
stopped = phase === 'break' || phase === 'finished' || (phase === 'live' && !running)
```

La tira de LED la maneja el servidor (`lib/led.js` lanza el script de Python),
asi que la regla se replica en `lib/match.js` y el servidor avisa a la tira
cuando cambia. La tira no depende de que el proyector este abierto ni de que
el navegador acepte el audio automatico: manda el reloj, que es la fuente de
verdad.

## Regla

Misma que la del navegador, documentada en los dos sitios para que no se
desincronicen. Con un penalti el reloj tambien se para, asi que hay fiesta
(coherente con la musica).

## Cambios

### `lib/match.js`

- Helper `musicTime()` con la regla de arriba.
- Hook `onMusic(on)`, inyectado al crear el partido: solo se dispara al
  **cambiar** de estado (no en cada tic).
- Se llama desde `applyAction()` (pausar/reanudar, salto a descanso, fin de
  partido, reset...), desde `tick()` (fin de tiempo y fin de descanso) y desde
  `load()` (al arrancar el servidor con el partido ya parado).

### `lib/led.js`

- `createLed` acepta `fiestaScript` (por defecto `python_led/fiesta.py`).
- API nueva: `festa(on)`. `goal(team)` y `stop()` se mantienen.
- Solo un proceso puede usar `/dev/spidev0.0`, asi que hay un unico modo
  activo. Prioridad: **gol > fiesta**.
  - La fiesta se para en el acto cuando la musica se corta.
  - El efecto de gol (unos 5 s) termina solo y no se corta: si la musica sigue
    sonando, la fiesta vuelve al terminar el efecto.
  - Si el reloj se para mientras corre el efecto de gol, la fiesta espera a que
    termine.

### `python_led/fiesta.py`

- Nuevo script: arcoiris animado sobre los 23 LED (tambien el 11, que en el
  efecto de gol es el separador).
- Se queda vivo hasta que lo maten (SIGINT/SIGKILL) y limpia la tira al
  morir, reutilizando `Ws2812SpiStrip` de `gol_marcador.py`.

### `server.js`

- `onMusic: (on) => led.festa(on)`.
- `ARTZIKIGOL_LED_FIESTA_SCRIPT` (por defecto `python_led/fiesta.py`), para
  poder apuntar a otro script (los tests).

### Tests

- `test/led.test.js`: la fiesta lanza su script, se para al cortarse la
  musica, un gol mata la fiesta, y la fiesta vuelve cuando termina el gol.
- `test/match.test.js`: el hook se dispara al parar y al arrancar, y no se
  repite si el estado no cambia.
- `test/server.led.test.js`: pausar el reloj desde el panel lanza el script de
  la fiesta (con un script de mentira, como el del gol).

### README

- La seccion "Tira de LED" cuenta el comportamiento festivo y la variable de
  entorno nueva.

## Fuera de alcance

- No se toca la musica ni el navegador.
- No cambian los estados ni los botones del panel de control.

## Decisiones tomadas (a corregir si hace falta)

- Los LED se encienden **a la vez que el silbato**, no 1,2 s despues (que es
  cuando arranca la musica).
- El efecto de gol no se corta al arrancar el tiempo: dura 5 s y la musica se
  corta en el acto, pero la celebracion del gol se deja terminar.
- Con el partido en espera (fase `pre`) los LED estan apagados: no hay musica.
