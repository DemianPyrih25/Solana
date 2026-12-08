"""
Renders the settled share-card fields (design.pen 16b "OG won card", OJD4w / dark F3YZR) to
public/art/og/touch-<hit>-<dir>-<theme>.jpg. A numpy port of design.pen's shaders/before-touch.glsl
at the mockup's frozen frame (u_freeze 6.3 -> 0.3 s after the touch), generalised so the price path
can touch either line:

  hit  = target | floor     which level the bet settled at (halo + ripple on that line)
  dir  = up | down          up: target is the top line (sage on top); down: target is the bottom line

Lines sit at the mockup's levels (y 283.5 and 541.8 of 630). Run: python scripts/render-og-touch.py
"""
import os
import numpy as np
from PIL import Image

W, H = 1200, 630
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "art", "og")

THEMES = {
    "light": dict(light="#E9E7E2", shade="#CBC8C0", ink="#161615", up="#4E7A5D", down="#B5654A", grain=0.07),
    "dark": dict(light="#1B1B19", shade="#101010", ink="#EDECE8", up="#8DB89A", down="#E0937A", grain=0.05),
}
TOP, BOT = 0.55, 0.14  # uv levels (from the bottom), as u_target / u_floor in the mockup
TOUCH_X, RIPPLE, FREEZE = 0.8, 1.1, 6.3


def rgb(h):
    return np.array([int(h[i : i + 2], 16) / 255.0 for i in (1, 3, 5)])


def fract(x):
    return x - np.floor(x)


def hash2(x, y):
    x = fract(x * 123.34)
    y = fract(y * 456.21)
    d = x * (x + 45.32) + y * (y + 45.32)
    x = x + d
    y = y + d
    return fract(x * y)


def vnoise(x, y):
    ix, iy = np.floor(x), np.floor(y)
    fx, fy = x - ix, y - iy
    ux, uy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a, b = hash2(ix, iy), hash2(ix + 1, iy)
    c, d = hash2(ix, iy + 1), hash2(ix + 1, iy + 1)
    return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy


def fbm(x, y):
    v, a = 0.0, 0.5
    for _ in range(5):
        v = v + a * vnoise(x, y)
        x, y = x * 2.03 + 17.1, y * 2.03 + 9.2
        a *= 0.5
    return v


def seed_of(k, s):
    return float(hash2(np.float64(k * 7.13 + 1.7), np.float64(s * 3.31 + 0.4)))


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def path(u_x, xs, xt, tgt, cyc):
    u = np.clip((u_x - xs) / (xt - xs), 0.0, 1.0)
    # Start between the lines (as the mockup), a little closer to the line it heads for.
    y0 = 0.40 + 0.10 * seed_of(cyc, 1.0) if tgt > 0.3 else 0.36 + 0.08 * seed_of(cyc, 1.0)
    ease = 1 - (1 - u) ** 1.45
    ph = 6.2831 * seed_of(cyc, 2.0)
    w = (
        0.05 * np.sin(u * 6.5 + ph)
        + 0.028 * np.sin(u * 13.0 - ph * 1.7)
        + 0.05 * (vnoise(u * 10.0 + cyc * 13.0, np.full_like(u, 2.3)) - 0.5)
        + 0.016 * (vnoise(u * 38.0 + cyc * 5.0, np.full_like(u, 8.1)) - 0.5)
    )
    dip = (0.03 + 0.05 * seed_of(cyc, 3.0)) * np.exp(-(((u - 0.3 - 0.15 * seed_of(cyc, 4.0)) / 0.13) ** 2))
    sign = 1.0 if tgt > y0 else -1.0  # the dip always runs against the final move
    return mix(y0, tgt, ease) + (w - sign * dip) * (1 - u) ** 1.6


def render(theme, hit, direction):
    T = THEMES[theme]
    light, shade, ink, up, down = (rgb(T[k]) for k in ("light", "shade", "ink", "up", "down"))
    top_col, bot_col = (up, down) if direction == "up" else (down, up)
    touch_top = (hit == "target") == (direction == "up")
    hit_lvl, other_lvl = (TOP, BOT) if touch_top else (BOT, TOP)
    hit_col, other_col = (top_col, bot_col) if touch_top else (bot_col, top_col)

    px = np.arange(W) + 0.5
    py = (np.arange(H)[::-1] + 0.5)  # gl_FragCoord.y runs up
    PX, PY = np.meshgrid(px, py)
    ux, uy = PX / W, PY / H
    t = FREEZE
    cyc, tc, slowT = 0.0, t, 0.0
    qx = ux * W / H
    n = fbm(qx * 1.4 + slowT * 0.012, uy * 1.4 - slowT * 0.008)
    g = np.clip(0.5 * uy + 0.22 * (1 - ux) + 0.45 * n - 0.08, 0, 1)[..., None]
    c = mix(shade, light, g)
    v = np.sqrt((ux - 0.5) ** 2 + ((uy - 0.5) * 1.3) ** 2)
    c = c * (1 - 0.09 * smooth(0.3, 0.95, v))[..., None]
    c = mix(c, top_col, (0.07 * smooth(TOP, 1.0, uy))[..., None])
    c = mix(c, bot_col, (0.07 * (1 - smooth(0.0, BOT, uy)))[..., None])

    xs = 0.06
    # GPU float hashing differs from numpy; pin the mockup's touch point (x 955).
    xt = 955.0 / W
    rt = tc - 6.0
    touched, hold = 1.0, float(smooth(0.0, 0.5, rt))
    fade_out, fade_in = 1 - float(smooth(9.3, 9.95, tc)), float(smooth(0.0, 0.6, tc))
    tpx, tpy = xt * W, hit_lvl * H

    other_a = mix(1.0, 0.30, float(smooth(0.0, 1.4, rt)) * fade_out)
    pulse = np.exp(-max(rt, 0) * 1.6) * touched
    travel = np.exp(-np.abs(np.abs(PX - tpx) - max(rt, 0) * 170.0) / 26.0) * touched * (1 - float(smooth(0.4, 2.4, rt)))
    dT, dF = np.abs(PY - hit_lvl * H), np.abs(PY - other_lvl * H)
    lit = mix(hit_col, light, 0.28)
    haloT = 0.10 + 0.10 * pulse + 0.03 * hold * fade_out + 0.12 * travel
    c = mix(c, hit_col, (haloT * np.exp(-dT / (18.0 + 10.0 * pulse)))[..., None])
    c = mix(c, other_col, (0.10 * other_a * np.exp(-dF / 18.0))[..., None])
    tcol = mix(hit_col, lit, np.clip(0.7 * pulse + 0.9 * travel, 0, 1)[..., None])
    tw = 1.5 + 0.7 * pulse + 0.6 * travel
    c = mix(c, tcol, (0.95 * (1 - smooth(0.6, tw, dT)))[..., None])
    c = mix(c, other_col, (0.95 * other_a * (1 - smooth(0.6, 1.5, dF)))[..., None])

    ex, ey = (PX - tpx) / 2.4, PY - tpy
    e = np.sqrt(ex * ex + ey * ey)
    bloom = (0.10 * pulse + 0.045 * hold * fade_out) * np.exp(-e / 70.0) * touched
    c = mix(c, hit_col, bloom[..., None] if np.ndim(bloom) else bloom)
    rings = np.zeros_like(e)
    for k in range(4):
        rk = rt - 0.38 * k
        if rk > 0:
            r = 6.0 + 96.0 * (1 - np.exp(-1.1 * rk))
            life = (1 - float(smooth(0.2, 2.3, rk))) * (1 - 0.2 * k)
            band = np.exp(-np.abs(e - r) / (3.0 + 2.5 * rk))
            crisp = 1 - smooth(0.4, 1.2, np.abs(e - r))
            stip = (hash2(PX * 0.73 + k * 11.0 + cyc, PY * 0.73 + k * 11.0 + cyc) < 0.35 + 0.45 * band).astype(float)
            rings += life * (0.55 * band * stip + 0.35 * crisp)
    rings *= RIPPLE * (0.75 + 0.5 * fbm(PX / H * 6.0 + cyc, PY / H * 6.0 + cyc))
    c = mix(c, hit_col, np.clip(0.32 * rings, 0, 0.6)[..., None])

    k01 = float(np.clip(tc / 6.0, 0, 1))
    head = min(mix(xs + 0.015, xt, float(smooth(0.0, 1.0, k01)) * 0.92 + 0.08 * k01), xt)
    col_u = px / W
    y = path(col_u, xs, xt, hit_lvl, cyc)
    exs = 1.0 / W
    dy = (path(col_u + exs, xs, xt, hit_lvl, cyc) - path(col_u - exs, xs, xt, hit_lvl, cyc)) / (2 * exs)
    s = dy * H / W
    Y, S = y[None, :], s[None, :]
    d = np.abs(PY - Y * H) / np.sqrt(1 + S * S)
    vis = smooth(xs, xs + 0.14, ux) * (1 - smooth(head - 0.0015, head + 0.0015, ux)) * fade_out * fade_in
    # The mockup shades under a rising path; mirror it so a falling path shades above.
    side = (uy <= Y) if hit_lvl > 0.3 else (uy >= Y)
    below = side * np.exp(-np.abs(Y - uy) * 7.0)
    c = mix(c, ink, (0.05 * below * vis)[..., None])
    c = mix(c, ink, (0.88 * (1 - smooth(0.7, 1.6, d)) * vis)[..., None])

    hpx = head * W
    hpy = float(path(np.array([head]), xs, xt, hit_lvl, cyc)[0]) * H
    dd = np.sqrt((PX - hpx) ** 2 + (PY - hpy) ** 2)
    dot_a = fade_out * fade_in
    dcol = mix(ink, hit_col, float(smooth(0.0, 0.6, rt)))
    # "Now" guide: dashed from the dot down to the bottom edge, as in the mockup.
    nl = (np.abs(PX - hpx) <= 0.5) * (fract(PY / 6.0) >= 0.5) * (PY <= hpy)
    c = mix(c, ink, (0.14 * nl * dot_a * (1 - 0.5 * hold))[..., None])
    ring_r = 9.0 + 2.0 * np.sin(slowT * 0.9) + 4.0 * pulse
    c = mix(c, dcol, (0.22 * (1 - smooth(0.5, 1.3, np.abs(dd - ring_r))) * dot_a)[..., None])
    c = mix(c, dcol, ((1 - smooth(3.4 + 0.6 * pulse, 4.4 + 0.6 * pulse, dd)) * dot_a)[..., None])

    gr = T["grain"]
    c = c + ((hash2(PX, PY) - 0.5) * gr + (hash2(PX * 0.5 + 3.7, PY * 0.5 + 3.7) - 0.5) * gr * 0.4)[..., None]
    img = Image.fromarray((np.clip(c, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB")
    return img, (hpx, H - hpy)


if __name__ == "__main__":
    for theme in THEMES:
        for hit in ("target", "floor"):
            for direction in ("up", "down"):
                img, dot = render(theme, hit, direction)
                name = f"touch-{hit}-{direction}-{theme}.jpg"
                img.save(os.path.join(OUT, name), quality=93, subsampling=0, optimize=True)
                print(name, "touch dot at", tuple(round(v, 1) for v in dot))
