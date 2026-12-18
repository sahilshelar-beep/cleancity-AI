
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
    stem = Path(filename).stem

    # Remove Roboflow export hash
    stem = re.sub(r"\.rf\.[a-fA-F0-9]+$", "", stem)

    return stem


def identify_source(stem):
    # Pattern A: EZGIF frames
    ezgif = re.match(
        r"^([a-fA-F0-9]{8})-ezgif-frame-(\d+)_jpg$",
        stem,
        re.IGNORECASE
    )

    if ezgif:
        source_id = ezgif.group(1).lower()
        frame_id = ezgif.group(2)

        return (
            f"ezgif:{source_id}",
            f"ezgif:{source_id}:frame:{frame_id}",
            "EZGIF"
        )

    # Pattern B: video frames
    video = re.match(
        r"^(video_.+?)_(\d+)_jpg$",
        stem,
        re.IGNORECASE
    )

    if video:
        video_id = video.group(1).lower()
        frame_id = video.group(2)

        return (
            f"video:{video_id}",
            f"video:{video_id}:frame:{frame_id}",
            "VIDEO"
        )

    return (
        f"unknown:{stem}",
        f"unknown:{stem}",
        "UNKNOWN"
    )


source_groups = {}
frame_groups = {}
pattern_counts = defaultdict(int)

for split, folder in SPLITS.items():

    videos = defaultdict(set)
    frames = defaultdict(int)
    total = 0

    if not folder.exists():
        raise FileNotFoundError(folder)

    for image in folder.iterdir():

        if not image.is_file():
            continue

        total += 1

        stem = normalize(image.name)

        video_key, frame_key, pattern = identify_source(stem)

        videos[video_key].add(frame_key)
        frames[frame_key] += 1

        pattern_counts[pattern] += 1

    source_groups[split] = set(videos.keys())
    frame_groups[split] = set(frames.keys())

    print(f"\n{split.upper()}")
    print("Images:", total)
    print("Unique source videos/groups:", len(videos))
    print("Unique source frames:", len(frames))
    print("Repeated frame copies:", total - len(frames))

    print("Top source groups:")

    for key, group_frames in sorted(
        videos.items(),
        key=lambda item: len(item[1]),
        reverse=True
    )[:10]:
        print(f"  {key}: {len(group_frames)} frames")


print("\n========== FILENAME PATTERNS ==========")

for pattern, count in sorted(pattern_counts.items()):
    print(f"{pattern}: {count}")


print("\n========== SOURCE-FRAME OVERLAP ==========")

splits = ["train", "valid", "test"]

for i in range(len(splits)):
    for j in range(i + 1, len(splits)):

        a, b = splits[i], splits[j]
        shared = frame_groups[a] & frame_groups[b]

        print(f"\n{a} vs {b}")
        print("Shared source frames:", len(shared))

        for key in sorted(shared)[:10]:
            print(" ", key)


print("\n========== SOURCE-VIDEO OVERLAP ==========")

for i in range(len(splits)):
    for j in range(i + 1, len(splits)):

        a, b = splits[i], splits[j]
        shared = source_groups[a] & source_groups[b]

        print(f"\n{a} vs {b}")
        print("Shared source videos/groups:", len(shared))

        for key in sorted(shared)[:20]:
            print(" ", key)


print("\n========== UNKNOWN FILES ==========")
print("Unknown filename count:", pattern_counts["UNKNOWN"])
