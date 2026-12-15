# Builds the PWA icons (api/src/pwa/icon-*.png): the LoL Watch gem, green on the ink background.
# No dependency: PNG written by hand. Run: python scripts/gen-pwa-icons.py
import os, struct, zlib

BG, GEM_TOP, GEM_BOTTOM = (12, 11, 18), (79, 212, 150), (37, 169, 108)
# Gem polygon of the app logo (0,0 22,4 22,22 0,18), centred, in a 22x22 box.
POLY = [(0, 0), (22, 4), (22, 22), (0, 18)]

def inside(x, y, poly):
    c = False
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c

def icon(size, pad):
    box = size - 2 * pad
    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            hits = 0
            for sx in (0.25, 0.75):          # 4 samples per pixel: smooth edges
                for sy in (0.25, 0.75):
                    gx = (px + sx - pad) / box * 22
                    gy = (py + sy - pad) / box * 22
                    hits += inside(gx, gy, POLY)
            t = min(max((py - pad) / box, 0), 1)
            gem = tuple(round(GEM_TOP[i] + (GEM_BOTTOM[i] - GEM_TOP[i]) * t) for i in range(3))
            a = hits / 4
            row += bytes(round(BG[i] + (gem[i] - BG[i]) * a) for i in range(3))
        rows.append(bytes(row))
    raw = zlib.compress(b''.join(rows), 9)
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', raw) + chunk(b'IEND', b'')

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'api', 'src', 'pwa')
os.makedirs(out, exist_ok=True)
for size in (180, 192, 512):
    # Maskable: the gem stays inside the safe zone (80 % circle) on Android.
    with open(os.path.join(out, f'icon-{size}.png'), 'wb') as f:
        f.write(icon(size, round(size * 0.26)))
print('ok')
