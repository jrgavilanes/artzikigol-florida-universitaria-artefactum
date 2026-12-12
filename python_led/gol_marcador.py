import sys
import time
import spidev

LED_COUNT = 23
SPI_BUS = 0
SPI_DEVICE = 0
SPI_SPEED_HZ = 2400000  # 3 bits SPI por bit WS2812B @ 2.4 MHz ≈ 800 kHz

HALF_1 = list(range(0, 11))    # 11 LEDs: 0..10
HALF_2 = list(range(12, 23))   # 11 LEDs: 12..22 (LED 11 como separador central)

# Tabla precalculada de 8 bits -> 24 bits (3 bytes SPI) para WS2812B
_BIT3_MAP = {0: 0b100, 1: 0b110}
_BYTE_TO_SPI = []
for _val in range(256):
    _bits24 = 0
    for _shift in range(7, -1, -1):
        _b = (_val >> _shift) & 1
        _bits24 = (_bits24 << 3) | _BIT3_MAP[_b]
    _BYTE_TO_SPI.append([
        (_bits24 >> 16) & 0xFF,
        (_bits24 >> 8) & 0xFF,
        _bits24 & 0xFF,
    ])


class Ws2812SpiStrip:
    def __init__(self, count: int, brightness: float = 0.7) -> None:
        self.count = count
        self.brightness = max(0.0, min(1.0, brightness))
        self.pixels = [(0, 0, 0)] * count
        self.spi = spidev.SpiDev()
        self.spi.open(SPI_BUS, SPI_DEVICE)
        self.spi.max_speed_hz = SPI_SPEED_HZ
        self.spi.mode = 0

    def set_pixel(self, idx: int, rgb: tuple[int, int, int]) -> None:
        if 0 <= idx < self.count:
            self.pixels[idx] = rgb

    def clear(self) -> None:
        self.pixels = [(0, 0, 0)] * self.count

    def show(self) -> None:
        payload: list[int] = []
        for r, g, b in self.pixels:
            # WS2812B espera orden GRB
            grb = (
                int(g * self.brightness) & 0xFF,
                int(r * self.brightness) & 0xFF,
                int(b * self.brightness) & 0xFF,
            )
            for ch in grb:
                payload.extend(_BYTE_TO_SPI[ch])

        # Pulso de reset (>50 us en bajo) al final de la trama
        payload.extend([0x00] * 40)
        self.spi.xfer2(payload)

    def close(self) -> None:
        self.clear()
        self.show()
        self.spi.close()


def scale_rgb(rgb: tuple[int, int, int], factor: float) -> tuple[int, int, int]:
    f = max(0.0, min(1.0, factor))
    return (int(rgb[0] * f), int(rgb[1] * f), int(rgb[2] * f))


def kitt_goal_effect(
    strip: Ws2812SpiStrip,
    indices: list[int],
    base_rgb: tuple[int, int, int],
    sweeps: int = 4,
    step_delay: float = 0.03,
) -> None:
    n = len(indices)
    path = list(range(n)) + list(range(n - 2, 0, -1))
    trail = [0.0] * n

    for _ in range(sweeps):
        for pos in path:
            for i in range(n):
                trail[i] *= 0.52
            trail[pos] = 1.0

            strip.clear()
            for i, led_idx in enumerate(indices):
                if trail[i] > 0.02:
                    strip.set_pixel(led_idx, scale_rgb(base_rgb, trail[i]))
            strip.show()
            time.sleep(step_delay)

    for _ in range(3):
        for led_idx in indices:
            strip.set_pixel(led_idx, base_rgb)
        strip.show()
        time.sleep(0.12)

        strip.clear()
        strip.show()
        time.sleep(0.08)

    for led_idx in indices:
        strip.set_pixel(led_idx, base_rgb)
    strip.show()
    time.sleep(2.0)
    strip.clear()
    strip.show()


def main() -> None:
    if len(sys.argv) != 2 or sys.argv[1] not in ("1", "2"):
        print("Uso: python3 gol_marcador.py <1|2>")
        sys.exit(1)

    team = int(sys.argv[1])
    indices = HALF_1 if team == 1 else HALF_2
    color_rgb = (255, 12, 0) if team == 1 else (0, 120, 255)

    strip = Ws2812SpiStrip(LED_COUNT, brightness=0.7)
    try:
        kitt_goal_effect(strip, indices, base_rgb=color_rgb)
    except KeyboardInterrupt:
        pass
    finally:
        strip.close()


if __name__ == "__main__":
    main()
