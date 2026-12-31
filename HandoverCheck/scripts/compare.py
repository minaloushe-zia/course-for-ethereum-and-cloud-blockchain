"""Local paired-view triage. This model has only synthetic training data."""
import json
import math
import random
import sys

from PIL import Image, ImageOps

def features(points):
    xs,ys=zip(*points)
    w,h=max(xs)-min(xs)+1,max(ys)-min(ys)+1
    return (min(w,h)/max(w,h),len(points)/(w*h),min(1,len(points)/max(w,h)/10))

def examples():
    rng=random.Random(42)
    for _ in range(40):
        length=rng.randint(30,145)
        rise=rng.uniform(-.45,.45)
        width=rng.randint(1,5)
        yield features([(i,int(i*rise)+j) for i in range(length) for j in range(width)]),1
        yield features([(i,j) for i in range(24) for j in range(rng.randint(12,30))]),0
        yield features([(rng.randrange(120),rng.randrange(80)) for i in range(90)]),0

def manual(reason):
    return {"code": "manual", "label": "Manual review needed", "reason": reason}


def compare(paths):
    frames = []
    for path in paths:
        with Image.open(path) as original:
            if (original.format not in ("JPEG", "PNG") or original.width * original.height > 24_000_000
                    or min(original.size) < 200):
                return manual("Use a clear PNG or JPEG at least 200 pixels on its shortest side.")
            frame = ImageOps.exif_transpose(original).convert("L")
            frame.thumbnail((960, 960))
            frames.append(frame)

    before, after = frames
    if before.size != after.size:
        return manual("Frame dimensions differ. Retake from the same angle.")
    for image in frames:
        low, high = image.getextrema()
        if high - low < 32:
            return manual("The photo has low contrast. Check lighting and focus.")
        histogram = image.histogram()
        saturated = sum(histogram[:5]) + sum(histogram[251:])
        if saturated > image.width * image.height * 0.35:
            return manual("Large dark or bright regions obscure the comparison.")

    delta = [b - a for a, b in zip(before.tobytes(), after.tobytes())]
    offset = sum(delta) / len(delta)
    hits = [(i % before.width, i // before.width) for i, value in enumerate(delta) if abs(value - offset) > 40]
    if len(hits) > len(delta) * .05 or abs(offset) > 40:
        return manual("Lighting or camera alignment changed. Retake from the same angle.")
    if len(hits) < 15:
        return {"code": "no_change", "label": "No clear change detected",
                "reason": "The paired views showed few localized changes. Inspect them before signing."}

    vector = features(hits)
    neighbors = sorted((math.dist(vector, sample), label) for sample, label in examples())[:5]
    possible_scratch = sum(label for _, label in neighbors) >= 4 and neighbors[0][0] < .35
    xs, ys = zip(*hits)
    horizontal = ("left", "center", "right")[int(sum(xs) / len(xs) * 3 / before.width)]
    vertical = ("upper", "middle", "lower")[int(sum(ys) / len(ys) * 3 / before.height)]
    return {
        "code": "possible_scratch" if possible_scratch else "manual",
        "label": "Possible new scratch" if possible_scratch else "Unclassified change",
        "reason": "An inspector must confirm the finding and severity.",
        "region": f"{vertical} {horizontal}",
        "changedPercent": round(100 * len(hits) / len(delta), 2),
    }


if __name__ == "__main__":
    try:
        print(json.dumps(compare(sys.argv[1:])))
    except (OSError, ValueError, Image.DecompressionBombError):
        print(json.dumps(manual("Image decoding failed.")))
