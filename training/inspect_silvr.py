
from pathlib import Path

label_dir = Path("datasets/littering_raw/train/labels")
image_dir = Path("datasets/littering_raw/train/images")

# Find first non-empty annotation
label_file = next(
    (f for f in label_dir.glob("*.txt") if f.stat().st_size > 0),
    None
)

if label_file is None:
    print("No non-empty labels found!")
    raise SystemExit

print("LABEL FILE:", label_file)
print("\nANNOTATIONS:")
print(label_file.read_text(encoding="utf-8"))

# Find corresponding image
image_file = next(
    (image_dir / f"{label_file.stem}{ext}"
     for ext in [".jpg", ".jpeg", ".png", ".webp"]
     if (image_dir / f"{label_file.stem}{ext}").exists()),
    None
)

print("\nIMAGE FILE:", image_file)

if image_file:
    print("Image size:", image_file.stat().st_size, "bytes")
else:
    print("Corresponding image not found!")
