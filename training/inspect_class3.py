
from pathlib import Path
from PIL import Image, ImageDraw
import math

ROOT = Path("datasets/littering_raw")
OUTPUT = Path("training/class3_samples.jpg")

labels = ROOT / "train/labels"
images = ROOT / "train/images"

samples = []

for label in labels.glob("*.txt"):
    lines = label.read_text().splitlines()

    for line in lines:
        parts = line.split()

        if len(parts) != 5 or int(parts[0]) != 3:
            continue

        image_path = next(
            (images / (label.stem + ext)
             for ext in [".jpg", ".jpeg", ".png"]
             if (images / (label.stem + ext)).exists()),
            None
        )

        if image_path is None:
            continue

        img = Image.open(image_path).convert("RGB")
        draw = ImageDraw.Draw(img)

        _, xc, yc, bw, bh = map(float, parts)
        w, h = img.size

        x1 = (xc - bw / 2) * w
        y1 = (yc - bh / 2) * h
        x2 = (xc + bw / 2) * w
        y2 = (yc + bh / 2) * h

        draw.rectangle(
            [x1, y1, x2, y2],
            outline="red",
            width=4
        )

        img.thumbnail((400, 260))
        samples.append(img.copy())

        if len(samples) == 10:
            break

    if len(samples) == 10:
        break

cols = 2
rows = math.ceil(len(samples) / cols)

sheet = Image.new("RGB", (cols * 420, rows * 300), "white")
draw = ImageDraw.Draw(sheet)

for i, img in enumerate(samples):
    x = (i % cols) * 420
    y = (i // cols) * 300

    sheet.paste(img, (x + 10, y + 30))
    draw.text((x + 10, y + 8), f"Class 3 - Sample {i+1}", fill="black")

sheet.save(OUTPUT)
print("Saved:", OUTPUT.resolve())

