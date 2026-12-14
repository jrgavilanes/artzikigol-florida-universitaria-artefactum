# ⚽ ARTZIKIGOL

Marcador web para **Artzikirol** con dos pantallas:

| Pantalla | Ruta | Para qué |
|---|---|---|
| 🖥️ **Marcador** | `/` | Proyector / TV del local. Sólo se mira. |
| 📱 **Control** | `/control` | Móvil del árbitro. Todo el control desde ahí. |

El marcador se actualiza **solo** en tiempo real (SSE): no hay que recargar nada.

---

## Arrancar

```bash
cd artzikigol
node server.js
```

Sin dependencias, sin `npm install`. Solo Node 18+.

Al arrancar imprime:

```
  ⚽  ARTZIKIGOL

     Marcador : http://localhost:3000/
     Control  : http://192.168.1.112:3000/control
```

### Enchufar el móvil

1. Móvil y ordenador en la **misma wifi**.
2. Abre en el móvil la dirección `http://<IP-del-ordenador>:3000/control`.
3. En el marcador, pulsa `F` o el botón ↗ para ponerlo a **pantalla completa**.

> Si el móvil no entra, casi siempre es que el firewall del sistema bloquea el
> puerto. En macOS: *Ajustes del Sistema → Red → Firewall → opciones → permitir
> las conexiones entrantes de node*.

---

## Qué hace cada pantalla

### Marcador (`/`)

- Marcador gigante con los colores de cada equipo.
- **Bot de cada equipo** generado a partir de su nombre
  ([DiceBear](https://www.dicebear.com/), estilo `bottts`): si cambias el nombre
  del equipo, el bot cambia. Sin internet se muestran sus iniciales.
- Reloj grande, número de tiempo y barra de progreso de los tiempos.
- Aviso **¡GOL!** a pantalla completa con el color del equipo que marca.
- Al marcar gol, **el que marca celebra** (salto, brillo y confeti) y **el que
  encaja se entristece** (se desploma, se apaga y le llueve).
- Aviso **¡PENALTI!** en ámbar y cartel junto al equipo favorecido.
- **Sonido**: bocina de estadio al marcar gol y silbato + música mientras el
  reloj está parado (ver *Sonido* más abajo).
- Panel de **FIN DEL PARTIDO** con el resultado.
- URL del control siempre visible en el pie.

### Control (`/control`)

- Botón **GOL** grande por equipo (+1) y botón **−** para deshacer.
- **¡PENALTI!** por equipo: avisa al marcador, **para el reloj** y marca al
  equipo favorecido. Una segunda pulsación lo cancela; se resuelve solo al
  marcar el gol.
- Reloj: arrancar / pausar, reiniciar, ±1 minuto, salto a descanso.
- Tiempos: anterior / siguiente / salto a un tiempo concreto.
- Nombres de equipo (desde *Ajustes* o tocando el nombre en la tarjeta) y
  colores (10 predefinidos).
- Ajustes: nombre del evento, nº de tiempos, minutos por tiempo, descanso y
  descanso largo.
- **Solo se puede pulsar lo que sirve**: en cada situación el móvil deja
  vivos únicamente los botones válidos (ver *Estados especiales*).
- **⛶ Pantalla completa**: quita la barra de direcciones del navegador y
  **fija el móvil en vertical** (no gira). En el PC se puede probar con
  DevTools → modo dispositivo.
- **🌙 / ☀️ Tema**: alterna modo oscuro y **modo día** (claro). La preferencia
  se guarda en el móvil, así que la próxima vez abre en el tema elegido.
- **Bot de cada equipo** y celebración al marcar: el bot de tu equipo salta y
  el del otro se entristece, también en el móvil del árbitro.

> En iPhone la web no puede quitar la barra de direcciones: usa
> *Compartir → Añadir a pantalla de inicio* y ábrela desde el icono (queda como
> app a pantalla completa).

> Las dos pantallas funcionan **sin internet**: las fuentes se cargan sin
> bloquear la página y, si no hay cobertura, los bots salen con sus iniciales.

---

## Sonido

El marcador (`/`) tiene sonido. Se activa con el botón **🔊** de la barra
superior. Los navegadores exigen un toque antes de dejar sonar audio: por eso
**cualquier clic o toque en la página** (el botón 🔊, el de pantalla completa,
el del confeti…) desbloquea el sonido, aunque el marcador esté en un proyector
y nadie lo toque.

| Momento | Qué suena |
|---|---|
| Gol | Bocina de estadio (sintetizada) |
| Fin de un tiempo (o pausa del reloj) | Silbato del árbitro (sintetizado) y luego la música |
| Empieza un tiempo nuevo / un partido nuevo | La música se corta |

Bocina y silbato se generan con la Web Audio API: **no necesitan ningún
archivo**.

### La música

Se busca en `public/audio/`:

```
public/audio/freed-from-desire.mp3
```

Suena en bucle mientras el reloj está parado (descanso entre tiempos, descanso
largo, final del partido o **cualquier pausa del árbitro**) y se corta en
cuanto arranca el siguiente tiempo o se reinicia el partido.

Si el archivo está, suena. Si no, el marcador **no se rompe**: suena el
silbato y aparece un aviso en pantalla diciendo qué archivo falta.

> *Freed from Desire* (Moloko) tiene derechos de autor, así que el archivo
> **no está en el repo** (está en `.gitignore`): ponlo tú en `public/audio/`.
> Ver `public/audio/README.md`.

---

## Tira de LED (Raspberry Pi 5)

Al marcar un gol, el servidor lanza `python_led/gol_marcador.py` con el número
de equipo: **1** para el local y **2** para el visitante. La tira se enciende
con el color del script (rojo / azul) y su mitad correspondiente.

Cuando el reloj se para (fin de tiempo, descanso, pausa del árbitro o final del
partido) la música arranca y la tira se enciende con un **arcoíris animado**.
En cuanto arranca el tiempo, la música se corta y la tira se apaga.

La tira es de 23 WS2812B sobre **SPI**: los LED 0-10 son el equipo 1, el 11 es
el separador central y los 12-22 son el equipo 2.

### Montar en la Raspberry Pi

```bash
# 1. activar SPI (Raspberry Pi OS Bookworm)
sudo raspi-config            # Interface Options -> SPI -> Yes -> reboot

# 2. permisos sobre /dev/spidev0.0
sudo usermod -aG spi $USER   # cerrar la sesion y volver a entrar

# 3. el modulo de python
pip install spidev

# 4. arrancar el marcador
node server.js
```

> En la Pi hace falta el grupo `spi` (paso 2). Si el script se queja de
> `Permission denied` al abrir `/dev/spidev0.0`, es eso.

### Configuración

| Variable | Por defecto | Para qué |
|---|---|---|
| `ARTZIKIGOL_LED` | `1` | `0` apaga la tira (útil en un portátil) |
| `ARTZIKIGOL_LED_PYTHON` | `python3` | intérprete (p.ej. `/usr/bin/python3`) |
| `ARTZIKIGOL_LED_SCRIPT` | `python_led/gol_marcador.py` | ruta del script del gol |
| `ARTZIKIGOL_LED_FIESTA_SCRIPT` | `python_led/fiesta.py` | ruta del script de la fiesta |

### Si la tira no está

No pasa nada: si falta `python3`, falta `spidev` o el script falla, el marcador
**sigue funcionando igual** y el error se avisa **una sola vez** por consola:

```
[artzikigol] no se pudo lanzar la tira LED: spawn python3 ENOENT
```

Dos goles seguidos no se pisan: el efecto en marcha se para y arranca el
nuevo, porque dos scripts a la vez pelearían por `/dev/spidev0.0`.

---

## Estados especiales

El panel de control ofrece **únicamente las acciones válidas** en cada
momento, para que un toque accidental no rompa el partido. Los botones que no
sirven se muestran apagados y, además, **el servidor los rechaza** (es la
fuente de verdad: el bloqueo no depende solo del móvil).

| Estado | Cuándo | Qué queda pulsable |
|---|---|---|
| **Normal** | reloj en marcha, o partido en espera | todo |
| **PARADO** | el árbitro pausa el reloj (con el partido en marcha) | **Arrancar** |
| **¡PENALTI!** | hay aviso de penalti | **GOL** (de cualquier equipo), **Arrancar** y cancelar el aviso |
| **FIN DEL PARTIDO** | el partido ha terminado | **Iniciar partido** |

### 1. Juego parado (el árbitro pausa el reloj)

- Sale un **PARADO** en grande, a pantalla completa, en el móvil.
- **Solo** queda pulsable el botón **Arrancar**.
- Quedan bloqueados: `GOL` (+1 y −), `¡PENALTI!`, `Reiniciar reloj`,
  `− 1 min`, `+ 1 min`, `Descanso`, `◀ Anterior`, `Tiempo N`,
  `Siguiente ▶`, `Jugar`, `Finalizar`, `Reiniciar partido` y
  `Restablecer todo`.
- Al pulsar **Arrancar** desaparece el cartel y el reloj sigue desde donde
  estaba (no se reinicia ni pierde tiempo).
- Con **⚙ Ajustes y nombres** el cartel se pliega en una pastilla: el panel
  queda accesible para tocar los ajustes o los nombres (siguen editables:
  solo se bloquea lo que rompe el partido).

### 2. Penalti

- Al pulsar `¡PENALTI!` **el reloj se para solo**: el tiempo se detiene.
- **Solo** quedan pulsables **GOL** (del equipo que sea) y **Arrancar** el
  tiempo de nuevo. El botón `¡PENALTI!` del equipo con el aviso sigue
  pulsable para **cancelarlo**; el del otro equipo, no (no se puede cambiar
  de equipo mientras hay aviso).
- Quedan bloqueados: `−` (deshacer gol), `Reiniciar reloj`, `±1 min`,
  `Descanso`, cambio de tiempos, `Finalizar`, `Reiniciar partido` y
  `Restablecer todo`.
- Al marcar el gol, el aviso de penalti desaparece y **el reloj se reanuda
  solo**.
- Mientras el reloj está parado por el penalti, el aviso **no caduca** (el
  árbitro necesita tiempo para el lance). Si el árbitro vuelve a arrancar el
  reloj, el aviso recupera su caducidad de 30 s.

### 3. Fin de partido

- Solo queda pulsable un botón grande **Iniciar partido**.
- No se pueden marcar más goles, ni tocar el reloj, ni cambiar de tiempo, ni
  abrir los ajustes.
- **Iniciar partido** deja el marcador a 0-0, el tiempo 1 y la fase *en
  espera*, dejando el móvil listo para el siguiente partido.

### En el marcador del proyector

El cartel **PARADO** sale también a pantalla completa en `/` cuando el reloj
está detenido con el partido en marcha (el estado de arriba pasa a *PARADO*).
Con un penalti en curso manda el aviso de penalti.

### Antes de empezar (fase *en espera*)

El panel **no** se bloquea: antes de arrancar, el árbitro puede rectificar el
reloj (`Reiniciar reloj`, `±1 min`), los nombres, los colores y los ajustes.

---

## Reglas por defecto

AJUSTADO AL REGLAMENTO DEL ARTZIKIROL (fútbol sala + balonmano + rugby):

| | |
|---|---|
| Tiempos | 4 |
| Duración | 15 min por tiempo |
| Descanso | 3 min |
| Equipos | 2 (nombre y color libres) |

Todo configurable desde *Ajustes* en el panel de control.

---

## API

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/state` | Estado completo en JSON |
| `GET` | `/api/stream` | Server-Sent Events con el estado (se actualiza solo) |
| `POST` | `/api/action` | Aplica una acción y devuelve el estado |
| `GET` | `/api/info` | IP local y puerto (para el QR/URL del control) |

### Acciones (`POST /api/action`)

```jsonc
{ "action": "goal",      "team": "home" }              // +1 gol
{ "action": "undo",      "team": "away" }              // deshace el último gol de ese equipo
{ "action": "setScore",  "team": "home", "score": 3 }
{ "action": "penalty",   "team": "home" }              // aviso de penalti (toggle)
{ "action": "teams",     "homeName": "A", "awayName": "B",
                         "homeColor": "#38bdf8", "awayColor": "#fb7185",
                         "title": "ARTZIKIGOL", "subtitle": "Final" }
{ "action": "clock",     "op": "start|pause|toggle|reset|set", "value": 600 }
{ "action": "period",    "op": "next|prev|set", "value": 2 }
{ "action": "phase",     "op": "break|live|finish|pre" }
{ "action": "settings",  "periods": 4, "periodLength": 900, "breakLength": 180 }
{ "action": "swap" }
{ "action": "reset" }       // borra goles, mantiene nombres
{ "action": "resetAll" }    // vuelve a los valores por defecto
{ "action": "start" }       // «Iniciar partido» (solo con el partido terminado)
```

Las acciones que no aplican al estado actual se **rechazan** con
`400 { "ok": false, "error": "…" }` (ver *Estados especiales*).

---

## Cómo funciona

- **El servidor es la fuente de verdad.** El reloj se calcula en el servidor
  (`reloj = base - (ahora - arranque)`), así que el marcador y el control nunca
  se desincronizan aunque el móvil se duerma o recargue.
- **El estado se guarda** en `data/state.json` (sobrevive a reinicios).
- **SSE** para empujar los cambios: `GET /api/stream`.
- Frontend sin framework: HTML + CSS + JS plano en `public/`.

```
server.js          servidor HTTP + SSE + reloj (Node puro)
lib/match.js       la lógica del partido (sin I/O: se puede probar en caliente)
lib/led.js         la tira de LED (lanza el script de python)
public/index.html  pantalla de marcador
public/control.html panel de control
public/css/        estilos
public/js/         lógica de cada pantalla
python_led/        script de python para la tira WS2812B por SPI
data/state.json    estado persistente (se autogenera)
```

---

## Atajos (marcador)

| Tecla | Acción |
|---|---|
| `F` | pantalla completa |
