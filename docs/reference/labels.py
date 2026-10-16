"""
Single-source label generator: each label is described once as a list of
primitives in *printer dots* (12 dots/mm = 300 dpi), then emitted as
  - native ZPL  (^A0 scalable fonts, ^GB boxes, ^BC Code 128, ^BQ QR — no ^GF bitmaps)
  - a vector PDF of the same geometry (reportlab) for preview / proofing
Every coordinate in the PDF is dots * 72/300 pt, so the preview is a 1:1 map of the printer grid.
"""
import os, sys
import barcode, qrcode
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

PT = 72.0 / 300.0            # points per dot
FONT = "DejaVuSansCondensed-Bold"
pdfmetrics.registerFont(TTFont(FONT, "/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf"))

# ---------- primitives ----------
def text(x, y, h, s, w=None, align="L", width=None, rev=False):
    return dict(t="text", x=x, y=y, h=h, w=w or h, s=s, align=align, width=width, rev=rev)
def box(x, y, w, h, th, r=0, rev=False):      # outline (th) or solid fill (th >= min(w,h)); rev => ^FR (white on black)
    return dict(t="box", x=x, y=y, w=w, h=h, th=th, r=r, rev=rev)
def rect(x, y, w, h, r=0):          # solid black
    return box(x, y, w, h, min(w, h), r)
def code128(x, y, height, module, data):
    return dict(t="c128", x=x, y=y, height=height, module=module, data=data)
def qr(x, y, mag, data):
    return dict(t="qr", x=x, y=y, mag=mag, data=data)

# ---------- ZPL emitter ----------
def to_zpl(items, pw, ll):
    out = [f"^XA", f"^CI28", f"^PW{pw}", f"^LL{ll}", f"^LH0,0", f"^PON", f"^MNY", f"^MMT"]
    for it in items:
        k = it["t"]
        if k == "box":
            fr = "^FR" if it.get("rev") else ""
            out.append(f"^FO{it['x']},{it['y']}{fr}^GB{it['w']},{it['h']},{it['th']},B,{it['r']}^FS")
        elif k == "text":
            fr = "^FR" if it["rev"] else ""
            if it["align"] == "L" and not it["width"]:
                out.append(f"^FO{it['x']},{it['y']}{fr}^A0N,{it['h']},{it['w']}^FD{it['s']}^FS")
            else:
                wd = it["width"]
                out.append(f"^FO{it['x']},{it['y']}{fr}^A0N,{it['h']},{it['w']}^FB{wd},1,0,{it['align']},0^FD{it['s']}^FS")
        elif k == "c128":
            out.append(f"^FO{it['x']},{it['y']}^BY{it['module']},3,{it['height']}^BCN,{it['height']},N,N,N,A^FD{it['data']}^FS")
        elif k == "qr":
            out.append(f"^FO{it['x']},{it['y']}^BQN,2,{it['mag']},Q^FDQA,{it['data']}^FS")
    out.append("^PQ1")
    out.append("^XZ")
    return "\n".join(out) + "\n"

# ---------- vector PDF emitter ----------
def c128_bits(data):
    cls = barcode.get_barcode_class("code128")
    return cls(data).build()[0]           # string of '1'/'0', one char per module, no quiet zone

def qr_matrix(data):
    q = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_Q, box_size=1, border=0)
    q.add_data(data); q.make(fit=True)
    return q.get_matrix()

def to_pdf(items, pw, ll, path):
    c = canvas.Canvas(path, pagesize=(pw * PT, ll * PT))
    c.setTitle(os.path.basename(path))
    def Y(y, h=0):                  # ZPL top-left origin -> PDF bottom-left
        return (ll - y - h) * PT
    for it in items:
        k = it["t"]
        if k == "box":
            x, y, w, h, th, r = it["x"], it["y"], it["w"], it["h"], it["th"], it["r"]
            rad = r / 8.0 * min(w, h) / 2.0     # ZPL rounding 0-8 => fraction of half the short side
            g = 1 if it.get("rev") else 0
            c.setFillGray(g); c.setStrokeGray(g)
            if th >= min(w, h):
                c.roundRect(x * PT, Y(y, h), w * PT, h * PT, rad * PT, stroke=0, fill=1)
            else:
                c.setLineWidth(th * PT)
                c.roundRect((x + th / 2) * PT, Y(y + th / 2, h - th), (w - th) * PT, (h - th) * PT,
                            max(rad - th / 2, 0) * PT, stroke=1, fill=0)
        elif k == "text":
            x, y, h, w, s = it["x"], it["y"], it["h"], it["w"], it["s"]
            size = h * PT
            c.setFont(FONT, size)
            tw = pdfmetrics.stringWidth(s, FONT, size) * (w / h)
            if it["align"] == "R" and it["width"]:
                px = (x + it["width"]) * PT - tw
            elif it["align"] == "C" and it["width"]:
                px = (x + it["width"] / 2) * PT - tw / 2
            else:
                px = x * PT
            c.setFillGray(1 if it["rev"] else 0)
            c.saveState()
            c.translate(px, Y(y, h) + 0.20 * size)        # baseline ~ 80% down the cell
            c.scale(w / h, 1.0)
            c.drawString(0, 0, s)
            c.restoreState()
        elif k == "c128":
            bits = c128_bits(it["data"]); m = it["module"]
            c.setFillGray(0)
            x0 = it["x"]
            i = 0
            while i < len(bits):
                if bits[i] == "1":
                    j = i
                    while j < len(bits) and bits[j] == "1": j += 1
                    c.rect((x0 + i * m) * PT, Y(it["y"], it["height"]), (j - i) * m * PT, it["height"] * PT, stroke=0, fill=1)
                    i = j
                else:
                    i += 1
        elif k == "qr":
            M = qr_matrix(it["data"]); mag = it["mag"]
            c.setFillGray(0)
            for r, row in enumerate(M):
                cstart = None
                for col, v in enumerate(list(row) + [False]):
                    if v and cstart is None: cstart = col
                    if not v and cstart is not None:
                        c.rect((it["x"] + cstart * mag) * PT, Y(it["y"] + r * mag, mag),
                               (col - cstart) * mag * PT, mag * PT, stroke=0, fill=1)
                        cstart = None
    c.showPage(); c.save()

# =====================================================================
# LABEL 1 — 4 x 6 in storage label  (1200 x 1800 dots, portrait)
# =====================================================================
def storage_label():
    L = []
    M = 48                      # margin
    W = 1200 - 2 * M            # 1104
    # header band
    L.append(rect(M, M, W, 300, 3))
    L.append(text(M + 40, M + 36, 44, "WORKSHOP  ·  COMPONENT STORE", rev=True))
    L.append(text(M + 40, M + 100, 150, "B3·12", w=130, rev=True))
    L.append(text(M + 40, M + 270 - 10, 36, "BAY B   SHELF 3   BIN 12", rev=True))
    # right-hand location cells inside band
    for i, (lab, val) in enumerate([("BAY", "B"), ("SHELF", "3"), ("BIN", "12")]):
        cx = M + W - 40 - (3 - i) * 200 + 30
        L.append(box(cx, M + 92, 170, 180, 5, 2, rev=True))
        L.append(text(cx, M + 108, 30, lab, align="C", width=170, rev=True))
        L.append(text(cx, M + 142, 112, val, w=100, align="C", width=170, rev=True))
    # CONTENTS header
    y = M + 300 + 60
    L.append(text(M, y, 40, "CONTENTS"))
    L.append(text(M, y, 40, "QTY", align="R", width=W))
    L.append(rect(M, y + 56, W, 6))
    y += 90
    rows = [
        ("Resistors 0603 1% E24, reel strips", "24"),
        ("Capacitors 0603 X7R 100 nF 50 V", "500"),
        ("Capacitors 1206 X5R 10 µF 25 V", "200"),
        ("Ferrite beads 0805 600R @ 100 MHz", "100"),
        ("Schottky diodes SOD-123 1N5819HW", "80"),
        ("LDO regulators SOT-223 AMS1117-3.3", "40"),
        ("MOSFETs SOT-23 AO3400 / AO3401", "60"),
        ("Tactile switches 6 × 6 × 4.3 mm", "120"),
        ("JST-PH 2.0 mm headers, 2-6 pin", "90"),
    ]
    for name, qty in rows:
        L.append(text(M, y, 44, name, w=42))
        L.append(text(M, y, 44, qty, align="R", width=W))
        L.append(rect(M, y + 66, W, 2))
        y += 92
    # footer: QR left, Code 128 + meta right
    fy = 1800 - M - 380
    L.append(rect(M, fy - 30, W, 6))
    qdata = "https://inv.example/bin/B3-12"
    L.append(qr(M, fy + 10, 10, qdata))           # 10 dots/module ≈ 0.85 mm
    bx = M + 420
    L.append(text(bx, fy + 10, 36, "BIN ID"))
    L.append(code128(bx, fy + 60, 170, 4, "B3-12-0427"))
    L.append(text(bx, fy + 250, 44, "B3-12-0427", w=40))
    L.append(text(bx, fy + 320, 32, "PACKED 2026-10-16   ·   RK   ·   REV A"))
    L.append(text(M, 1800 - M - 40, 28, "SCAN · INVENTORY"))
    return L

# =====================================================================
# LABEL 2 — 3 x 3 in box label with contents  (900 x 900 dots)
# =====================================================================
def box_label():
    L = []
    M = 36
    W = 900 - 2 * M             # 828
    L.append(box(M, M, W, W, 6, 2))                       # outer frame, rounded
    L.append(rect(M, M, W, 176))                          # header band
    L.append(text(M + 36, M + 26, 32, "ELECTRONICS  ·  BOX", rev=True))
    L.append(text(M + 36, M + 26, 32, "LOC B3·12", align="R", width=W - 72, rev=True))
    L.append(text(M + 36, M + 66, 96, "E-0427", w=88, rev=True))
    # contents
    y = M + 176 + 30
    L.append(text(M + 36, y, 30, "CONTENTS"))
    L.append(text(M + 36, y, 30, "QTY", align="R", width=W - 72))
    L.append(rect(M + 36, y + 42, W - 72, 4))
    y += 64
    rows = [
        ("Raspberry Pi Pico W", "6"),
        ("ESP32-S3 DevKitC-1", "4"),
        ("USB-C breakout boards", "10"),
        ("18650 holders, 2-cell", "8"),
        ("Dupont jumper sets", "3"),
    ]
    for name, qty in rows:
        L.append(text(M + 36, y, 34, name, w=32))
        L.append(text(M + 36, y, 34, qty, align="R", width=W - 72))
        L.append(rect(M + 36, y + 50, W - 72, 2))
        y += 64
    # footer: Code 128 left, QR right
    fy = y + 24
    L.append(rect(M + 36, fy, W - 72, 4))
    L.append(code128(M + 36, fy + 26, 90, 4, "E-0427"))
    L.append(text(M + 36, fy + 128, 28, "E-0427  ·  2026-10-16  ·  RK"))
    L.append(qr(M + W - 36 - 145, fy + 24, 5, "https://inv.example/box/E-0427"))
    return L

if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for name, fn, pw, ll in [("storage_4x6", storage_label, 1200, 1800), ("box_3x3", box_label, 900, 900)]:
        items = fn()
        open(os.path.join(out, name + ".zpl"), "w", encoding="utf-8").write(to_zpl(items, pw, ll))
        to_pdf(items, pw, ll, os.path.join(out, name + ".pdf"))
        print("wrote", name)
