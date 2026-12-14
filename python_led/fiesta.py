"""
artzikigol - la fiesta de la tira de LED (WS2812B por SPI)
------------------------------------------------------------------
Mientras suena la musica (el reloj parado) la tira se ilumina con un
arcoiris que la recorre sin parar. El script se queda vivo hasta que lo
matan (SIGINT) y entonces deja la tira apagada.

    python3 python_led/fiesta.py
"""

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
