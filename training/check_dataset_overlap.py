
from pathlib import Path
from collections import defaultdict
import hashlib

ROOT = Path("datasets")

DATASETS = {
    "cleancity-merged": ROOT / "cleancity-merged",
    "taco-waste": ROOT / "taco-waste",
}

def get_hashes(folder):
    results = defaultdict(list)

    if not folder.exists():
        return results

    for file in folder.iterdir():
        if file.is_file():
            digest = hashlib.sha256(file.read_bytes()).hexdigest()
            results[digest].append(file.name)

    return results

for split in ["train", "val"]:
    print(f"\n===== {split.upper()} =====")

    a = get_hashes(DATASETS["cleancity-merged"] / "images" / split)
    b = get_hashes(DATASETS["taco-waste"] / "images" / split)

    common = set(a) & set(b)

    print("CleanCity images:", sum(map(len, a.values())))
    print("TACO images:", sum(map(len, b.values())))
    print("Identical image contents:", len(common))

