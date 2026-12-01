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
- **¡PENALTI!** por equipo: avisa al marcador y marca al equipo favorecido.
  Una segunda pulsación lo cancela; se resuelve solo al marcar el gol.
- Reloj: arrancar / pausar, reiniciar, ±1 minuto, salto a descanso.
- Tiempos: anterior / siguiente / salto a un tiempo concreto.
- Nombres de equipo (desde *Ajustes* o tocando el nombre en la tarjeta) y
  colores (10 predefinidos).
- Ajustes: nombre del evento, nº de tiempos, minutos por tiempo, descanso y
  descanso largo.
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
largo o final del partido) y se corta en cuanto arranca el siguiente tiempo o
se reinicia el partido.

Si el archivo está, suena. Si no, el marcador **no se rompe**: suena el
silbato y aparece un aviso en pantalla diciendo qué archivo falta.

> *Freed from Desire* (Moloko) tiene derechos de autor, así que el archivo
> **no está en el repo** (está en `.gitignore`): ponlo tú en `public/audio/`.
> Ver `public/audio/README.md`.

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
```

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
public/index.html  pantalla de marcador
public/control.html panel de control
public/css/        estilos
public/js/         lógica de cada pantalla
data/state.json    estado persistente (se autogenera)
```

---

## Atajos (marcador)

| Tecla | Acción |
|---|---|
| `F` | pantalla completa |
