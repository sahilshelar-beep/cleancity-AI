import shutil
from pathlib import Path
import cv2

SRC = Path("datasets/cleancity-final")
DST = Path("datasets/cleancity-small")
MAX_SIDE = 1024
EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}

if DST.exists() and any(DST.iterdir()):
    raise SystemExit(f"{DST} already exists and is not empty")

for split in ("train", "val", "test"):
    (DST / "images" / split).mkdir(parents=True, exist_ok=True)
    (DST / "labels" / split).mkdir(parents=True, exist_ok=True)
    files = [p for p in (SRC / "images" / split).iterdir() if p.suffix.lower() in EXTS]
    for n, p in enumerate(files, 1):
        lbl = SRC / "labels" / split / f"{p.stem}.txt"
        if not lbl.exists():
            raise SystemExit(f"Missing label for {p.name}")
        im = cv2.imread(str(p))
        if im is None:
            print("unreadable, skipped:", p.name)
            continue
        h, w = im.shape[:2]
        s = MAX_SIDE / max(h, w)
        if s < 1:
            im = cv2.resize(im, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
        cv2.imwrite(str(DST / "images" / split / f"{p.stem}.jpg"), im, [cv2.IMWRITE_JPEG_QUALITY, 92])
        shutil.copy2(lbl, DST / "labels" / split / lbl.name)
        if n % 500 == 0:
            print(split, n, "/", len(files), flush=True)

(DST / "data.yaml").write_text(
    f"path: {DST.resolve().as_posix()}\ntrain: images/train\nval: images/val\ntest: images/test\n"
    "nc: 2\nnames:\n  0: waste\n  1: person\n", encoding="utf-8")
print("Done:", DST)
