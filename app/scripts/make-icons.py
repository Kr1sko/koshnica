"""Рисува иконата на Инфлаченко (кошница с % в нея) във всички нужни размери.

    python -I app/scripts/make-icons.py

Пише в app/assets/images/: icon.png, android-icon-foreground/background/monochrome.png, splash-icon.png, favicon.png.
Рисува се в 4 пъти по-голям размер и се смалява — за гладки ръбове.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "assets" / "images"
S = 4  # свръхразделителна способност
N = 1024 * S

GREEN_TOP = (20, 163, 127)
GREEN_BOTTOM = (11, 110, 90)
WHITE = (255, 255, 255, 255)
CORAL = (255, 107, 90, 255)


def gradient(size: int) -> Image.Image:
    g = Image.new("RGBA", (1, size))
    for y in range(size):
        t = y / (size - 1)
        g.putpixel((0, y), tuple(round(a + (b - a) * t) for a, b in zip(GREEN_TOP, GREEN_BOTTOM)) + (255,))
    return g.resize((size, size))


def font(px: int):
    for f in ("C:/Windows/Fonts/arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(f, px)
        except OSError:
            pass
    return ImageFont.load_default()


# Къде е процентът: "inside" — голям, в кошницата; "above" — в кръгче над дръжката.
VARIANT = "inside"


def basket(scale: float, color=WHITE, tag=True, hole=(0, 0, 0, 0), variant: str | None = None) -> Image.Image:
    """Кошницата в рамка 1024×1024, смалена около центъра с `scale`."""
    im = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    def P(x, y):  # координати в 1024-рамка -> пиксели, със смаляване около центъра
        return ((512 + (x - 512) * scale) * S, (512 + (y - 512) * scale) * S)

    def W(w):
        return w * scale * S

    # Дръжка
    x0, y0 = P(330, 250)
    x1, y1 = P(694, 640)
    d.arc((x0, y0, x1, y1), 180, 360, fill=color, width=round(W(58)))
    # Ръб
    a, b = P(205, 455)
    c, e = P(819, 535)
    d.rounded_rectangle((a, b, c, e), radius=W(40), fill=color)
    # Тяло (трапец)
    d.polygon([P(250, 560), P(774, 560), P(700, 820), P(324, 820)], fill=color)
    d.rounded_rectangle((*P(324, 760), *P(700, 830)), radius=W(36), fill=color)
    variant = variant or VARIANT
    if variant == "inside":
        # Процентът е изрязан в тялото на кошницата (корал, ако има етикет; иначе дупка).
        d.text(P(512, 694), "%", font=font(round(W(250))), fill=CORAL if tag else hole, anchor="mm")
        return im
    # Прорези на плетката
    for x in (390, 512, 634):
        top, bot = 600, 775
        lean = (x - 512) * 0.12
        d.line([P(x, top), P(x - lean, bot)], fill=hole, width=round(W(34)))
        r = W(17)
        for (px, py) in (P(x, top), P(x - lean, bot)):
            d.ellipse((px - r, py - r, px + r, py + r), fill=hole)
    if tag:
        cx, cy = P(512, 215) if variant == "above" else P(760, 300)
        r = W(118) if variant == "above" else W(128)
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=CORAL)
        d.text((cx, cy + W(4)), "%", font=font(round(W(150))), fill=WHITE, anchor="mm")
    return im


def finish(im: Image.Image, size: int) -> Image.Image:
    return im.resize((size, size), Image.LANCZOS)


def on_green(scale: float, rounded: bool = False) -> Image.Image:
    bg = gradient(N)
    fg = basket(scale, hole=(0, 0, 0, 0))
    # Прорезите се рисуват „прозрачни“ върху бялото — показваме зеленото под тях.
    mask = fg.split()[3]
    bg.paste(fg, (0, 0), mask)
    if rounded:
        m = Image.new("L", (N, N), 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, N - 1, N - 1), radius=N * 0.22, fill=255)
        out = Image.new("RGBA", (N, N), (0, 0, 0, 0))
        out.paste(bg, (0, 0), m)
        return out
    return bg


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    finish(on_green(0.92).convert("RGB"), 1024).save(OUT / "icon.png")
    # Android: предният план трябва да е в безопасната зона (~66% в центъра).
    finish(basket(0.68), 1024).save(OUT / "android-icon-foreground.png")
    finish(gradient(N), 1024).save(OUT / "android-icon-background.png")
    # Монохромна (Android 13+ „тематични“ икони): силует, процентът е дупка.
    finish(basket(0.68, tag=False), 1024).save(OUT / "android-icon-monochrome.png")
    finish(on_green(0.92, rounded=True), 1024).save(OUT / "splash-icon.png")
    finish(on_green(0.92, rounded=True), 48).save(OUT / "favicon.png")
    # Уеб версията (iPhone: „Добави към началния екран“; Android: инсталиране от браузъра).
    pub = OUT.parent.parent / "public"
    pub.mkdir(exist_ok=True)
    full = on_green(0.92).convert("RGB")
    finish(full, 180).save(pub / "apple-touch-icon.png")
    finish(full, 192).save(pub / "icon-192.png")
    finish(full, 512).save(pub / "icon-512.png")
    print("Готово:", ", ".join(p.name for p in sorted(OUT.glob("*.png"))), "+ public/apple-touch-icon.png, icon-192/512.png")


if __name__ == "__main__":
    main()
