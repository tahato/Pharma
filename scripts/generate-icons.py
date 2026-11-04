"""Redraws the Pharmacie app icon set into assets/images (needs: pip install pillow).

    python scripts/generate-icons.py

Concept: a tilted two-tone capsule on the brand colour #0E7C9B. Everything is
drawn at 4x and downscaled for clean edges. Files written:
  icon.png                    1024, full colour (main icon)
  android-icon-foreground.png transparent, inside the Android 66% safe zone
  android-icon-background.png solid brand colour
  android-icon-monochrome.png single colour silhouette (Android 13+ themed icons)
  splash-icon.png             transparent, shown over the brand colour (app.json)
  favicon.png                 96 px
After changing the icon, rebuild the native app to see it.
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "assets", "images")
os.makedirs(OUT, exist_ok=True)

PRIMARY = (14, 124, 155)        # #0E7C9B
PRIMARY_DARK = (9, 95, 120)     # #095F78
TINT = (176, 224, 238)          # light blue half of the capsule
WHITE = (255, 255, 255)

SIZE = 1024
SS = 4                          # supersampling factor
CAPSULE_LEN = 600               # overall length, inside the Android 66% safe circle
CAPSULE_THICK = 270
ANGLE = -45                     # white half top-left, light half bottom-right
CROSS = False                   # option A without the plus sign


def capsule_mark(color_left=WHITE, color_right=TINT, cross=PRIMARY, mono=False):
    """Returns an RGBA 1024x1024 image: the capsule on a transparent background.
    The cross is drawn upright AFTER the capsule is rotated, so it stays a plus."""
    s = SIZE * SS
    cx = cy = s // 2
    length, thick = CAPSULE_LEN * SS, CAPSULE_THICK * SS

    # capsule, horizontal, then rotated
    box = (cx - length // 2, cy - thick // 2, cx + length // 2, cy + thick // 2)
    shape = Image.new("L", (s, s), 0)
    ImageDraw.Draw(shape).rounded_rectangle(box, radius=thick // 2, fill=255)
    if mono:
        # thin seam between the halves (rotates with the capsule)
        ImageDraw.Draw(shape).rectangle((cx - 5 * SS, box[1], cx + 5 * SS, box[3]), fill=0)

    layer = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rectangle((box[0], box[1], cx, box[3]), fill=color_left + (255,))
    d.rectangle((cx, box[1], box[2], box[3]), fill=color_right + (255,))
    layer.putalpha(shape)
    layer = layer.rotate(ANGLE, resample=Image.BICUBIC, center=(cx, cy))

    # centre of the left half after the rotation
    dx = -length / 4 + 14 * SS
    rad = math.radians(ANGLE)
    px = cx + dx * math.cos(rad)
    py = cy - dx * math.sin(rad)
    arm, bar = 170 * SS, 50 * SS
    horiz = (px - arm / 2, py - bar / 2, px + arm / 2, py + bar / 2)
    vert = (px - bar / 2, py - arm / 2, px + bar / 2, py + arm / 2)

    if not CROSS:
        pass
    elif mono:
        cut = Image.new("L", (s, s), 0)
        cd = ImageDraw.Draw(cut)
        cd.rounded_rectangle(horiz, radius=bar // 4, fill=255)
        cd.rounded_rectangle(vert, radius=bar // 4, fill=255)
        alpha = ImageChops.subtract(layer.split()[3], cut)
        layer.putalpha(alpha)
    else:
        ld = ImageDraw.Draw(layer)
        ld.rounded_rectangle(horiz, radius=bar // 4, fill=cross + (255,))
        ld.rounded_rectangle(vert, radius=bar // 4, fill=cross + (255,))

    return layer.resize((SIZE, SIZE), Image.LANCZOS)


def solid(color, size=SIZE):
    return Image.new("RGBA", (size, size), color + (255,))


def save(img, name, size=None):
    if size:
        img = img.resize((size, size), Image.LANCZOS)
    img.save(os.path.join(OUT, name))


# ---------------------------------------------------------------- asset files
mark = capsule_mark()
mono = capsule_mark(color_left=WHITE, color_right=WHITE, mono=True)

icon = solid(PRIMARY)
icon.alpha_composite(mark)
save(icon.convert("RGB"), "icon.png")                         # 1024, full bleed
save(mark, "android-icon-foreground.png")                      # transparent, adaptive
save(solid(PRIMARY), "android-icon-background.png")
save(mono, "android-icon-monochrome.png")                      # themed icons (Android 13+)
save(mark, "splash-icon.png")                                  # drawn over the primary colour
save(icon.convert("RGB"), "favicon.png", size=96)
