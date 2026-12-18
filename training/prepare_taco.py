
"""Convert the TACO litter dataset (COCO format) into a single-class YOLO dataset.

Expected input:
    TACO-master/
        data/
            annotations.json
            batch_1/
            batch_2/
            ...
        detector/

Usage:
    python training/prepare_taco.py --taco-dir datasets/TACO-master --out datasets/taco-waste
"""

import argparse
import json
import random
from collections import defaultdict
from pathlib import Path

from PIL import Image, ImageOps


def pick_orientation(img, json_size):
    """Handle EXIF rotation and match image dimensions with COCO annotations."""
    if img.size == json_size:
        return img.copy()

    rotated = ImageOps.exif_transpose(img)

    if rotated.size == json_size:
        return rotated.copy()

    return None


def main():
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter
    )

    parser.add_argument("--taco-dir", required=True, type=Path)
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("datasets/taco-waste")
    )
    parser.add_argument("--val-fraction", type=float, default=0.15)
    parser.add_argument("--min-box", type=int, default=8)
    parser.add_argument("--seed", type=int, default=42)

    args = parser.parse_args()

    taco_dir = args.taco_dir.resolve()
    output_dir = args.out.resolve()

    # Locate annotations.json
    possible_annotations = [
        taco_dir / "annotations.json",
        taco_dir / "data" / "annotations.json",
    ]

    annotation_file = next(
        (p for p in possible_annotations if p.is_file()),
        None
    )

    if annotation_file is None:
        raise FileNotFoundError(
            f"annotations.json not found inside {taco_dir}"
        )

    # TACO image paths are relative to the annotation directory.
    image_root = annotation_file.parent

    print(f"Loading annotations: {annotation_file}")
    print(f"Image root: {image_root}")

    with annotation_file.open("r", encoding="utf-8") as f:
        coco = json.load(f)

    boxes = defaultdict(list)

    for ann in coco["annotations"]:
        boxes[ann["image_id"]].append(ann)

    images = [
        im for im in coco["images"]
        if im["id"] in boxes
    ]

    if not images:
        raise ValueError("No annotated images found in TACO dataset.")

    random.Random(args.seed).shuffle(images)

    n_val = max(1, round(len(images) * args.val_fraction))

    splits = {
        "val": images[:n_val],
        "train": images[n_val:]
    }

    stats = {
        "written": 0,
        "missing": 0,
        "size_mismatch": 0,
        "no_boxes": 0,
        "boxes": 0
    }

    for split, items in splits.items():

        image_out = output_dir / "images" / split
        label_out = output_dir / "labels" / split

        image_out.mkdir(parents=True, exist_ok=True)
        label_out.mkdir(parents=True, exist_ok=True)

        print(f"\nProcessing {split}: {len(items)} images")

        for im in items:

            # Resolve image path relative to annotations.json
            src = image_root / im["file_name"]

            if not src.is_file():
                stats["missing"] += 1
                continue

            try:
                with Image.open(src) as raw:

                    img = pick_orientation(
                        raw,
                        (im["width"], im["height"])
                    )

                    if img is None:
                        stats["size_mismatch"] += 1
                        continue

                    img = img.convert("RGB")
                    w, h = img.size

                    lines = []

                    for ann in boxes[im["id"]]:

                        x, y, bw, bh = ann["bbox"]

                        x0 = max(0, x)
                        y0 = max(0, y)
                        x1 = min(w, x + bw)
                        y1 = min(h, y + bh)

                        if (
                            x1 - x0 < args.min_box
                            or y1 - y0 < args.min_box
                        ):
                            continue

                        # Single class: waste = 0
                        xc = (x0 + x1) / 2 / w
                        yc = (y0 + y1) / 2 / h
                        nw = (x1 - x0) / w
                        nh = (y1 - y0) / h

                        lines.append(
                            f"0 {xc:.6f} {yc:.6f} {nw:.6f} {nh:.6f}"
                        )

                    if not lines:
                        stats["no_boxes"] += 1
                        continue

                    stem = (
                        im["file_name"]
                        .replace("\\", "/")
                        .replace("/", "_")
                        .rsplit(".", 1)[0]
                    )

                    img.save(
                        image_out / f"{stem}.jpg",
                        quality=95
                    )

                    (label_out / f"{stem}.txt").write_text(
                        "\n".join(lines) + "\n",
                        encoding="utf-8"
                    )

                    stats["written"] += 1
                    stats["boxes"] += len(lines)

            except Exception as e:
                print(f"Warning: Failed to process {src}: {e}")
                stats["missing"] += 1

    # Create YOLO dataset configuration
    data_yaml = output_dir / "data.yaml"

    data_yaml.write_text(
        f"path: {output_dir.as_posix()}\n"
        "train: images/train\n"
        "val: images/val\n"
        "names:\n"
        "  0: waste\n",
        encoding="utf-8"
    )

    print("\n========== TACO CONVERSION COMPLETE ==========")
    print(f"Statistics: {stats}")
    print(f"Dataset config: {data_yaml}")

    if stats["missing"]:
        print(
            "\nWARNING: Some images could not be processed. "
            "Check image paths and TACO download completeness."
        )


if __name__ == "__main__":
    main()
