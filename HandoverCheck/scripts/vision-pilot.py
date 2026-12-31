"""Run 12 synthetic photo fixtures and print their outcomes as CSV."""
import csv
import sys
from tempfile import TemporaryDirectory
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance

from compare import compare

baseline = Path(__file__).resolve().parents[1] / "public/baseline.png"
with Image.open(baseline) as source:
    base = source.convert("RGB")
width, height = base.size
cases = []

def add(name, label, image):
    cases.append((name, label, image))

add("identical", "no_change", base.copy())
add("brightness_plus", "no_change", ImageEnhance.Brightness(base).enhance(1.03))
add("brightness_minus", "no_change", ImageEnhance.Brightness(base).enhance(.96))
add("slight_color_shift", "no_change", ImageEnhance.Color(base).enhance(.83))

for index, (xp, yp, length, rise, shade, stroke) in enumerate([
    (.40, .48, .16, -.03, 65, 3),
    (.41, .52, .12, .03, 56, 3),
    (.29, .59, .13, -.01, 75, 4),
    (.47, .48, .10, -.025, 188, 1),
], 1):
    trial = base.copy()
    points = [
        ((xp + fraction * length) * width, (yp + fraction * rise + bow) * height)
        for fraction, bow in ((0, 0), (.22, .001), (.55, -.001), (.8, .001), (1, 0))
    ]
    ImageDraw.Draw(trial).line(points, fill=(shade, shade, shade), width=stroke)
    add(f"scratch_{index}", "possible_scratch", trial)

add("near_white_glare", "manual", Image.blend(base, Image.new("RGB", base.size, "white"), .89))
add("flat_underexposure", "manual", ImageEnhance.Brightness(base).enhance(.075))
add("different_crop", "manual", base.crop((80, 0, width, height)))
shifted = Image.new("RGB", base.size, (225, 225, 225))
shifted.paste(base, (round(width * .24), 0))
add("shifted_view", "manual", shifted)

with TemporaryDirectory(prefix="handover-vision-pilot-") as folder:
    results = csv.writer(sys.stdout, lineterminator="\n")
    results.writerow(("fixture", "expected", "observed", "detail"))
    for name, expected, photo in cases:
        filename = Path(folder) / f"{name}.png"
        photo.save(filename)
        outcome = compare([baseline, filename])
        results.writerow((name, expected, outcome["code"], outcome.get("reason", "")))
