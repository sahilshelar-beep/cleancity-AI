
from pathlib import Path
from collections import defaultdict
import re

ROOT = Path("datasets/littering_raw")

SPLITS = {
    "train": ROOT / "train/images",
    "valid": ROOT / "valid/images",
    "test": ROOT / "test/images",
}

def normalize(filename):
    name = Path(filename).stem

    # Remove Roboflow hash
    name = re.sub(r"\.rf\.[a-f0-9]+$", "", name)

    return name

groups = {}

for split, folder in SPLITS.items():

    frames = defaultdict(int)

    for image in folder.iterdir():
        if image.is_file():
            key = normalize(image.name)
            frames[key] += 1

    groups[split] = frames

    print(f"\n{split.upper()}")
    print("Images:", sum(frames.values()))
    print("Unique source-frame names:", len(frames))
    print("Repeated frame copies:", sum(
        count - 1 for count in frames.values()
    ))

for a, b in [
    ("train", "valid"),
    ("train", "test"),
    ("valid", "test"),
]:

    common = set(groups[a]) & set(groups[b])

    print(f"\n{a} vs {b}")
    print("Shared source-frame names:", len(common))

    for name in sorted(common)[:10]:
        print(" ", name)
