
from pathlib import Path
from PIL import Image, ImageDraw
import math

ROOT = Path("datasets/littering_raw")
OUTPUT = Path("training/silvr_class_samples.jpg")

CLASS_NAMES = {
    0: "Illegal Dumping",
    1: "Dropping",
    2: "Dumping",
    3: "Putting-down",
    4: "Throwing",
    5: "Tossing",
}

EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"]

samples = []

for class_id, class_name in CLASS_NAMES.items():

    found = False

    for split in ["train", "valid", "test"]:

        label_dir = ROOT / split / "labels"
        image_dir = ROOT / split / "images"

        for label_file in label_dir.glob("*.txt"):

            lines = label_file.read_text(
                encoding="utf-8"
            ).splitlines()

            for line in lines:
                parts = line.split()

                if not parts or int(parts[0]) != class_id:
                    continue

                image_file = next(
                    (
                        image_dir / (label_file.stem + ext)
                        for ext in EXTENSIONS
                        if (image_dir / (label_file.stem + ext)).exists()
                    ),
                    None,
                )

                if image_file is None:
                    continue

                image = Image.open(image_file).convert("RGB")
                draw = ImageDraw.Draw(image)

                _, xc, yc, bw, bh = map(float, parts)

                w, h = image.size

                x1 = (xc - bw / 2) * w
                y1 = (yc - bh / 2) * h
                x2 = (xc + bw / 2) * w
                y2 = (yc + bh / 2) * h

                draw.rectangle(
                    [x1, y1, x2, y2],
                    outline="red",
                    width=4,
                )

                image.thumbnail((480, 360))

                samples.append(
                    (class_id, class_name, split, image.copy())
                )

                found = True
                break

            if found:
                break

        if found:
            break

    if not found:
        print(f"No sample found for class {class_id}")

cols = 2
rows = math.ceil(len(samples) / cols)

sheet = Image.new("RGB", (cols * 500, rows * 420), "white")
draw = ImageDraw.Draw(sheet)

for i, (class_id, name, split, image) in enumerate(samples):

    x = (i % cols) * 500
    y = (i // cols) * 420

    sheet.paste(image, (x + 10, y + 45))

    draw.text(
        (x + 10, y + 10),
        f"Class {class_id}: {name} ({split})",
        fill="black",
    )

OUTPUT.parent.mkdir(parents=True, exist_ok=True)
sheet.save(OUTPUT)

print("Samples:", len(samples))
print("Saved:", OUTPUT.resolve())
