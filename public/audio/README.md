# 🎵 Música del marcador

El marcador reproduce aquí la música que suena mientras el reloj está parado:
descanso entre tiempos, descanso largo o final del partido. Se corta en
cuanto empieza el tiempo siguiente o se reinicia el partido.

## Qué archivo poner

```
public/audio/freed-from-desire.mp3
```

Ese es el nombre que busca el navegador. Si prefieres otro nombre, o formato,
cámbialo en `public/js/audio.js`:

```js
const MUSIC_FILE = '/assets/audio/freed-from-desire.mp3';
```

Formatos que suenan bien: `.mp3`, `.ogg`, `.wav`, `.m4a`, `.flac`.

## Nota sobre los derechos

La música de *Freed from Desire* (Moloko) tiene derechos de autor, así que **no
está incluida en el repositorio** (además está en `.gitignore`, para que un
`git add .` no la suba). Consigue el archivo por tu cuenta (compra, banda
sonora oficial o un servicio de música que permita uso público) y cópialo
aquí.

Si el archivo no está, el marcador **no se rompe**: suena el silbato del
arbitro y aparece un aviso en pantalla indicando qué archivo falta.

## Silbato y bocina

El silbato del árbitro y la bocina de gol **no necesitan ningún archivo**: se
sintetizan con la Web Audio API en `public/js/audio.js`.
