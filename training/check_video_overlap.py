
from pathlib import Path
from collections import defaultdict

ROOT = Path("datasets/littering_raw")

SPLITS = {
    "train": ROOT / "train/images",
    "valid": ROOT / "valid/images",
    "test": ROOT / "test/images",
}

def source_video(filename):
    name = filename.name

    # Remove Roboflow augmentation/hash suffix.
    if "_jpg.rf." in name:
        return name.split("_jpg.rf.")[0]

    if ".rf." in name:
        return name.split(".rf.")[0]

    return Path(name).stem

groups = {}

for split, folder in SPLITS.items():
    videos = defaultdict(int)

    for image in folder.iterdir():
        if image.is_file():
            videos[source_video(image)] += 1

    groups[split] = videos

    print(f"\n{split.upper()}")
    print("Images:", sum(videos.values()))
    print("Source groups:", len(videos))

for a, b in [
    ("train", "valid"),
    ("train", "test"),
    ("valid", "test"),
]:
    common = set(groups[a]) & set(groups[b])

    print(f"\n{a} vs {b}")
    print("Overlapping source groups:", len(common))

    if common:
        print("Examples:", list(sorted(common))[:10])
