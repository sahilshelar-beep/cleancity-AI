
from pathlib import Path
import re
from collections import defaultdict

ROOT = Path("datasets/littering_raw")

SPLITS = {
    "train": ROOT / "train/images",
    "valid": ROOT / "valid/images",
    "test": ROOT / "test/images",
}

groups = {}

for split, folder in SPLITS.items():
    videos = defaultdict(list)

    for image in folder.iterdir():
        if not image.is_file():
            continue

        name = image.name

        # Candidate grouping:
        # video_10_10 -> video_10
        match = re.match(r"^(video_\d+)_\d+_jpg\.rf\.", name)

        if match:
            video_id = match.group(1)
        else:
            video_id = "UNMATCHED:" + name

        videos[video_id].append(name)

    groups[split] = videos

    print(f"\n{split.upper()}")
    print("Source videos:", len(videos))
    print("Example groups:")

    for video, frames in list(sorted(videos.items()))[:10]:
        print(video, "->", len(frames), "frames")

for a, b in [
    ("train", "valid"),
    ("train", "test"),
    ("valid", "test"),
]:
    common = set(groups[a]) & set(groups[b])

    print(f"\n{a} vs {b}")
    print("Overlapping video IDs:", len(common))
    print("Examples:", list(sorted(common))[:15])

