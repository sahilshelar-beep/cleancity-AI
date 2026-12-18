import random
from pathlib import Path
import cv2

root = Path("datasets/cleancity-final")
out = Path("datasets/_preview")
out.mkdir(exist_ok=True)
names = {0: "waste", 1: "person"}

imgs = list((root / "images" / "train").glob("silvr_*"))
random.seed(1)
for p in random.sample(imgs, min(8, len(imgs))):
    im = cv2.imread(str(p))
    h, w = im.shape[:2]
    for line in (root / "labels" / "train" / f"{p.stem}.txt").read_text().splitlines():
        c, cx, cy, bw, bh = line.split()
        cx, cy, bw, bh = float(cx), float(cy), float(bw), float(bh)
        x1, y1 = int((cx - bw / 2) * w), int((cy - bh / 2) * h)
        x2, y2 = int((cx + bw / 2) * w), int((cy + bh / 2) * h)
        cv2.rectangle(im, (x1, y1), (x2, y2), (0, 255, 0), 3)
        cv2.putText(im, names[int(c)], (x1, max(y1 - 8, 20)), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
    cv2.imwrite(str(out / p.name), im)
print("Wrote", out)
