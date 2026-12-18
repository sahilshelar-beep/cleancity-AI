"""Merge several YOLO-format datasets (e.g. Roboflow "YOLOv8" exports) into one single-class dataset.

Every class in every source is mapped to class 0 ("waste"). Polygon labels (segmentation
exports) are converted to bounding boxes.

Usage:
    python training/merge_yolo.py --sources datasets/roboflow-a datasets/roboflow-b datasets/taco-waste \\
        --out datasets/cleancity-merged
Each source needs train/ and valid/ (or val/) folders, each with images/ and labels/,
OR the images/<split> + labels/<split> layout that prepare_taco.py writes.
"""
import argparse
import shutil
from pathlib import Path

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
SPLIT_ALIASES = {"train": "train", "valid": "val", "val": "val", "validation": "val"}


def find_pairs(source: Path):
    """Yield (split, images_dir, labels_dir) for both common layouts."""
    for name, split in SPLIT_ALIASES.items():
        a_img, a_lbl = source / name / "images", source / name / "labels"   # Roboflow layout
        b_img, b_lbl = source / "images" / name, source / "labels" / name   # Ultralytics layout
        if a_img.is_dir() and a_lbl.is_dir():
            yield split, a_img, a_lbl
        elif b_img.is_dir() and b_lbl.is_dir():
            yield split, b_img, b_lbl


def to_box_line(line: str):
    parts = line.split()
    if len(parts) < 5:
        return None
    values = [float(v) for v in parts[1:]]
    if len(values) == 4:
        cx, cy, w, h = values
    else:  # polygon: x1 y1 x2 y2 ...
        xs, ys = values[0::2], values[1::2]
        x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
        cx, cy, w, h = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0
    if w <= 0 or h <= 0:
        return None
    return f"0 {cx:.6f} {cy:.6f} {w:.6f} {h:.6f}"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sources", nargs="+", required=True, type=Path)
    parser.add_argument("--out", type=Path, default=Path("datasets/cleancity-merged"))
    parser.add_argument("--class-name", default="waste")
    args = parser.parse_args()

    total = {"train": 0, "val": 0}
    for index, source in enumerate(args.sources):
        for split, images_dir, labels_dir in find_pairs(source):
            out_img = args.out / "images" / split
            out_lbl = args.out / "labels" / split
            out_img.mkdir(parents=True, exist_ok=True)
            out_lbl.mkdir(parents=True, exist_ok=True)
            for image in images_dir.iterdir():
                if image.suffix.lower() not in IMAGE_EXTS:
                    continue
                label = labels_dir / f"{image.stem}.txt"
                if not label.exists():
                    continue
                lines = [l for l in (to_box_line(x) for x in label.read_text().splitlines() if x.strip()) if l]
                if not lines:
                    continue
                name = f"s{index}_{image.stem}"
                shutil.copy2(image, out_img / f"{name}{image.suffix.lower()}")
                (out_lbl / f"{name}.txt").write_text("\n".join(lines) + "\n")
                total[split] += 1

    (args.out / "data.yaml").write_text(
        f"path: {args.out.resolve().as_posix()}\ntrain: images/train\nval: images/val\nnames:\n  0: {args.class_name}\n",
        encoding="utf-8",
    )
    print(f"Merged {total['train']} train and {total['val']} val images into {args.out}")


if __name__ == "__main__":
    main()
