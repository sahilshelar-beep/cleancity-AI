"""Build datasets/cleancity-final (0 waste, 1 person) without touching the originals.

- waste images/labels come from datasets/cleancity-merged (already class 0), keeping its train/val split
- person images come from datasets/littering_raw (SILVR): all 6 action classes -> person
- SILVR is re-split BY SOURCE VIDEO so no video appears in more than one split
- Roboflow duplicate copies of a frame are reduced to one (unless --keep-augmented)

Usage:
    python training/prepare_cleancity_final.py --dry-run
    python training/prepare_cleancity_final.py
"""
import cv2
import numpy as np
import argparse
import json
import random
import re
import shutil
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
RF_HASH = re.compile(r"\.rf\.[a-fA-F0-9]+$")
EZGIF = re.compile(r"^([a-fA-F0-9]{8})-ezgif-frame-(\d+)_jpg$", re.IGNORECASE)
VIDEO = re.compile(r"^(video_.+?)_(\d+)_jpg$", re.IGNORECASE)
RAW_SPLITS = ("train", "valid", "test")


def identify(stem: str):
    """Return (source_group, frame_key) from a filename stem (same rules as check_source_groups.py)."""
    stem = RF_HASH.sub("", stem)
    m = EZGIF.match(stem)
    if m:
        g = f"ezgif:{m.group(1).lower()}"
        return g, f"{g}:{m.group(2)}"
    m = VIDEO.match(stem)
    if m:
        g = f"video:{m.group(1).lower()}"
        return g, f"{g}:{m.group(2)}"
    return f"unknown:{stem}", f"unknown:{stem}"


def clean_lines(text: str, force_class=None):
    """Validate YOLO box lines. Raises ValueError on anything malformed."""
    out = []
    for raw in text.splitlines():
        p = raw.split()
        if not p:
            continue
        if len(p) != 5:
            raise ValueError("not a 5-field box line")
        cls = int(p[0])
        cx, cy, w, h = (float(v) for v in p[1:])
        if not (0 <= cx <= 1 and 0 <= cy <= 1 and 0 < w <= 1 and 0 < h <= 1):
            raise ValueError("box outside 0..1")
        out.append(f"{cls if force_class is None else force_class} {cx:.6f} {cy:.6f} {w:.6f} {h:.6f}")
    return out

def dhash_bits(path):
    im = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
    if im is None:
        return None
    d = cv2.resize(im, (17, 16), interpolation=cv2.INTER_AREA).astype(np.int16)
    return (d[:, 1:] > d[:, :-1]).flatten().astype(np.int32)


def cluster_items(items, thresh):
    """Merge items from the same source group OR with near-identical images into one group."""
    n = len(items)
    parent = list(range(n))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    first = {}
    for i, it in enumerate(items):
        it["source"] = it["group"]
        if it["group"] in first:
            union(first[it["group"]], i)
        else:
            first[it["group"]] = i

    bits = [dhash_bits(it["img"]) for it in items]
    ok = [i for i, b in enumerate(bits) if b is not None]
    B = np.array([bits[i] for i in ok])
    ham = B @ (1 - B).T + (1 - B) @ B.T
    ii, jj = np.where(np.triu(ham <= thresh, k=1))
    for a, b in zip(ii, jj):
        union(ok[a], ok[b])

    for i, it in enumerate(items):
        it["group"] = f"cluster:{find(i)}"
    sizes = defaultdict(int)
    for it in items:
        sizes[it["group"]] += 1
    print(f"Clustering: {n} images -> {len(sizes)} clusters, largest = {max(sizes.values())} images")
    if max(sizes.values()) > 0.2 * n:
        print("  WARNING: one cluster holds >20% of the images; the split ratios will be off. Lower --cluster-thresh.")
        
def assign_splits(group_sizes: dict, fracs: dict, seed: int):
    rng = random.Random(seed)
    keys = sorted(group_sizes)
    rng.shuffle(keys)
    keys.sort(key=lambda k: -group_sizes[k])  # stable: big groups first, ties shuffled
    total = sum(group_sizes.values())
    target = {s: total * f for s, f in fracs.items()}
    current = {s: 0 for s in fracs}
    assignment = {}
    for k in keys:
        split = max(fracs, key=lambda s: (target[s] - current[s]) / max(target[s], 1))
        assignment[k] = split
        current[split] += group_sizes[k]
    return assignment


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--silvr", type=Path, default=Path("datasets/littering_raw"))
    ap.add_argument("--waste", type=Path, default=Path("datasets/cleancity-merged"))
    ap.add_argument("--out", type=Path, default=Path("datasets/cleancity-final"))
    ap.add_argument("--waste-id", type=int, default=0)
    ap.add_argument("--person-id", type=int, default=1)
    ap.add_argument("--val-frac", type=float, default=0.15)
    ap.add_argument("--test-frac", type=float, default=0.10)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--keep-augmented", action="store_true", help="keep Roboflow duplicate copies of a frame")
    ap.add_argument("--keep-empty", action="store_true", help="keep SILVR frames with no boxes")
    ap.add_argument("--cluster-thresh", type=int, default=30, help="max differing dHash bits (of 256) to link two images")
    ap.add_argument("--dry-run", action="store_true", help="print the plan, write nothing")
    args = ap.parse_args()

    if args.waste_id == args.person_id:
        raise SystemExit("--waste-id and --person-id must differ")
    if not args.dry_run and args.out.exists() and any(args.out.iterdir()):
        raise SystemExit(f"{args.out} already exists and is not empty. Move or delete it first.")

    # ---------- 1. collect SILVR ----------
    skipped = defaultdict(list)
    items = []
    for split in RAW_SPLITS:
        img_dir, lbl_dir = args.silvr / split / "images", args.silvr / split / "labels"
        if not img_dir.is_dir() or not lbl_dir.is_dir():
            raise SystemExit(f"Missing {img_dir} or {lbl_dir}")
        for img in sorted(img_dir.iterdir()):
            if img.suffix.lower() not in IMAGE_EXTS:
                continue
            lbl = lbl_dir / f"{img.stem}.txt"
            if not lbl.exists():
                skipped["missing_label"].append(img.name)
                continue
            try:
                lines = clean_lines(lbl.read_text(encoding="utf-8"), force_class=args.person_id)
            except ValueError as e:
                skipped["bad_label"].append(f"{img.name}: {e}")
                continue
            if not lines and not args.keep_empty:
                skipped["empty_label"].append(img.name)
                continue
            group, frame = identify(img.stem)
            items.append({"img": img, "lines": lines, "group": group, "frame": frame, "raw_split": split})

    n_collected = len(items)
    if not args.keep_augmented:
        seen, unique = set(), []
        for it in items:
            if it["frame"] in seen:
                continue
            seen.add(it["frame"])
            unique.append(it)
        items = unique
    n_dupes = n_collected - len(items)
    cluster_items(items, args.cluster_thresh)

    # ---------- 2. video-grouped split ----------
    group_sizes = defaultdict(int)
    for it in items:
        group_sizes[it["group"]] += 1
    fracs = {"train": 1 - args.val_frac - args.test_frac, "val": args.val_frac, "test": args.test_frac}
    assignment = assign_splits(group_sizes, fracs, args.seed)

    plan = defaultdict(int)
    plan_groups = defaultdict(set)
    for it in items:
        s = assignment[it["group"]]
        it["split"] = s
        plan[s] += 1
        plan_groups[s].add(it["group"])

    unknown = sum(1 for it in items if it["group"].startswith("unknown:"))
    print(f"SILVR: {n_collected} usable images, {n_dupes} duplicate frame copies dropped, {len(items)} kept")
    for s in ("train", "val", "test"):
        print(f"  {s}: {plan[s]} images from {len(plan_groups[s])} source groups")
        if not plan[s]:
            print(f"  WARNING: no SILVR images in {s}")
    for reason, names in skipped.items():
        print(f"  skipped ({reason}): {len(names)}  e.g. {names[:3]}")
    if unknown:
        print(f"  WARNING: {unknown} images have unrecognised filenames; each is treated as its own group, "
              "so they could still leak if they come from the same video.")

    if args.dry_run:
        print("Dry run only, nothing written.")
        return

    # ---------- 3. write SILVR ----------
    for s in ("train", "val", "test"):
        (args.out / "images" / s).mkdir(parents=True, exist_ok=True)
        (args.out / "labels" / s).mkdir(parents=True, exist_ok=True)

    for it in items:
        name = f"silvr_{it['img'].stem}"
        dst_img = args.out / "images" / it["split"] / f"{name}{it['img'].suffix.lower()}"
        dst_lbl = args.out / "labels" / it["split"] / f"{name}.txt"
        if dst_img.exists():
            raise SystemExit(f"Name collision: {dst_img}")
        shutil.copy2(it["img"], dst_img)
        dst_lbl.write_text("\n".join(it["lines"]) + "\n", encoding="utf-8")

    # ---------- 4. write waste (keeps merged train/val) ----------
    waste_counts = {"train": 0, "val": 0}
    for s in ("train", "val"):
        img_dir, lbl_dir = args.waste / "images" / s, args.waste / "labels" / s
        if not img_dir.is_dir() or not lbl_dir.is_dir():
            raise SystemExit(f"Missing {img_dir} or {lbl_dir}")
        for img in sorted(img_dir.iterdir()):
            if img.suffix.lower() not in IMAGE_EXTS:
                continue
            lbl = lbl_dir / f"{img.stem}.txt"
            if not lbl.exists():
                skipped["waste_missing_label"].append(img.name)
                continue
            try:
                lines = clean_lines(lbl.read_text(encoding="utf-8"), force_class=args.waste_id)
            except ValueError as e:
                skipped["waste_bad_label"].append(f"{img.name}: {e}")
                continue
            if not lines:
                continue
            name = f"waste_{img.stem}"
            shutil.copy2(img, args.out / "images" / s / f"{name}{img.suffix.lower()}")
            (args.out / "labels" / s / f"{name}.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
            waste_counts[s] += 1

    # ---------- 5. data.yaml ----------
    names = {args.waste_id: "waste", args.person_id: "person"}
    names_yaml = "\n".join(f"  {k}: {v}" for k, v in sorted(names.items()))
    (args.out / "data.yaml").write_text(
        f"path: {args.out.resolve().as_posix()}\ntrain: images/train\nval: images/val\ntest: images/test\n"
        f"nc: {len(names)}\nnames:\n{names_yaml}\n",
        encoding="utf-8",
    )

    # ---------- 6. verify the output ----------
    problems = []
    class_counts = defaultdict(int)
    out_groups = defaultdict(set)
    for s in ("train", "val", "test"):
        imgs = {p.stem for p in (args.out / "images" / s).iterdir()}
        lbls = {p.stem for p in (args.out / "labels" / s).iterdir()}
        if imgs != lbls:
            problems.append(f"{s}: {len(imgs - lbls)} images without label, {len(lbls - imgs)} labels without image")
        for lbl in (args.out / "labels" / s).glob("*.txt"):
            for line in lbl.read_text(encoding="utf-8").splitlines():
                cls = int(line.split()[0])
                class_counts[cls] += 1
                if cls not in names:
                    problems.append(f"{lbl.name}: class {cls} not in data.yaml")
            if lbl.stem.startswith("silvr_"):
                out_groups[s].add(identify(lbl.stem[len("silvr_"):])[0])
    for a, b in (("train", "val"), ("train", "test"), ("val", "test")):
        shared = out_groups[a] & out_groups[b]
        if shared:
            problems.append(f"source videos shared between {a} and {b}: {sorted(shared)[:5]}")

    manifest = {
        "created": datetime.now(timezone.utc).isoformat(),
        "seed": args.seed,
        "names": {str(k): v for k, v in names.items()},
        "silvr_images": dict(plan),
        "waste_images": waste_counts,
        "boxes_per_class": {names[k]: v for k, v in class_counts.items() if k in names},
        "skipped": {k: len(v) for k, v in skipped.items()},
        "problems": problems,
    }
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(json.dumps(manifest, indent=2))
    if problems:
        raise SystemExit("VERIFICATION FAILED, see 'problems' above")
    print(f"\nOK: {args.out}")


if __name__ == "__main__":
    main()