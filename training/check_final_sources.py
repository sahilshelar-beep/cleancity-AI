
from pathlib import Path
from collections import Counter

sources = {
    "CleanCity Train": Path("datasets/cleancity-merged/labels/train"),
    "CleanCity Val": Path("datasets/cleancity-merged/labels/val"),
    "SILVR Train": Path("datasets/littering_raw/train/labels"),
    "SILVR Val": Path("datasets/littering_raw/valid/labels"),
    "SILVR Test": Path("datasets/littering_raw/test/labels"),
}

for name, folder in sources.items():
    counts = Counter()
    files = 0
    empty = 0
    invalid = 0

    for f in folder.glob("*.txt"):
        files += 1
        lines = [x.strip() for x in f.read_text().splitlines() if x.strip()]

        if not lines:
            empty += 1

        for line in lines:
            parts = line.split()

            if len(parts) != 5:
                invalid += 1
                continue

            try:
                counts[int(parts[0])] += 1
            except ValueError:
                invalid += 1

    print(f"\n{name}")
    print("Label files:", files)
    print("Empty labels:", empty)
    print("Bounding boxes:", sum(counts.values()))
    print("Class distribution:", dict(sorted(counts.items())))
    print("Invalid lines:", invalid)
