
from pathlib import Path
import shutil
from concurrent.futures import ThreadPoolExecutor

SOURCE = Path("datasets/littering_raw")
DEST = Path("datasets/littering_person")

SPLITS = {
    "train": "train",
    "valid": "val",
    "test": "test",
}

def process_image(args):
    image_path, label_dir, out_images, out_labels = args

    label_path = label_dir / f"{image_path.stem}.txt"

    if not label_path.exists():
        raise FileNotFoundError(f"Missing label: {label_path}")

    lines = label_path.read_text(encoding="utf-8").splitlines()
    converted = []

    for line in lines:
        line = line.strip()
        if not line:
            continue

        parts = line.split()

        if len(parts) != 5:
            raise ValueError(f"Invalid annotation: {label_path}")

        old_class = int(parts[0])

        if old_class not in range(6):
            raise ValueError(f"Unexpected class {old_class}")

        converted.append("3 " + " ".join(parts[1:]))

    shutil.copy2(image_path, out_images / image_path.name)

    (out_labels / label_path.name).write_text(
        "\n".join(converted) + ("\n" if converted else ""),
        encoding="utf-8"
    )

    return len(converted)


for source_split, dest_split in SPLITS.items():

    image_dir = SOURCE / source_split / "images"
    label_dir = SOURCE / source_split / "labels"

    out_images = DEST / "images" / dest_split
    out_labels = DEST / "labels" / dest_split

    if not image_dir.exists() or not label_dir.exists():
        raise FileNotFoundError(source_split)

    out_images.mkdir(parents=True, exist_ok=True)
    out_labels.mkdir(parents=True, exist_ok=True)

    images = [p for p in image_dir.iterdir() if p.is_file()]

    tasks = [
        (p, label_dir, out_images, out_labels)
        for p in images
    ]

    total_boxes = 0

    with ThreadPoolExecutor(max_workers=8) as executor:
        for i, count in enumerate(executor.map(process_image, tasks), 1):
            total_boxes += count

            if i % 100 == 0 or i == len(images):
                print(
                    f"{dest_split}: {i}/{len(images)} images processed",
                    flush=True
                )

    print(
        f"{source_split} -> {dest_split}: "
        f"{len(images)} images, {total_boxes} boxes",
        flush=True
    )

print("Conversion completed!")
