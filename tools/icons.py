"""Generate the app icons with the stdlib only (no Pillow): a calorie ring."""
import zlib, struct, math

BG = (15, 17, 21)       # --bg
RING = (74, 222, 128)   # --acc
TRACK = (32, 36, 45)    # --card2

def png(path, size, safe=0.62):
    """safe = fraction of the canvas the artwork may use (maskable safe zone)."""
    cx = cy = size / 2
    R = size * safe * 0.42          # ring radius
    W = size * safe * 0.135         # ring thickness
    rows = bytearray()
    for y in range(size):
        rows.append(0)              # PNG filter: none
        for x in range(size):
            dx, dy = x + .5 - cx, y + .5 - cy
            d = math.hypot(dx, dy)
            # signed distance to the ring band -> 1px antialiasing
            band = abs(d - R) - W / 2
            cov = min(max(0.5 - band, 0.0), 1.0)
            # progress arc: 78 % of the circle, starting at 12 o'clock clockwise
            ang = (math.degrees(math.atan2(dx, -dy)) + 360) % 360
            col = RING if ang <= 0.78 * 360 else TRACK
            px = tuple(round(BG[i] + (col[i] - BG[i]) * cov) for i in range(3))
            rows += bytes(px)

    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff))

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)   # 8-bit truecolour
    out = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
           + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b""))
    open(path, "wb").write(out)
    print(path, len(out), "bytes")

png("icons/icon-192.png", 192)
png("icons/icon-512.png", 512)
png("icons/maskable-512.png", 512, safe=0.52)
