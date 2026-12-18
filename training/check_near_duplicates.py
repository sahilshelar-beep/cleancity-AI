from pathlib import Path
import cv2
import numpy as np

root = Path("datasets/cleancity-final")
THRESH = 25  # max differing bits out of 256

rows, bits = [], []
for s in ("train", "val", "test"):
    for p in sorted((root / "images" / s).glob("silvr_*")):
        im = cv2.imread(str(p), cv2.IMREAD_GRAYSCALE)
        if im is None:
            continue
        d = cv2.resize(im, (17, 16), interpolation=cv2.INTER_AREA).astype(np.int16)
        bits.append((d[:, 1:] > d[:, :-1]).flatten().astype(np.int32))
        rows.append((s, p.name))

B = np.array(bits)
ham = B @ (1 - B).T + (1 - B) @ B.T
split = np.array([r[0] for r in rows])

for a, b in (("train", "val"), ("train", "test"), ("val", "test")):
    ia, ib = np.where(split == a)[0], np.where(split == b)[0]
    sub = ham[np.ix_(ia, ib)]
    close = (sub <= THRESH)
    print(f"{a} vs {b}: {int(close.any(axis=0).sum())} of {len(ib)} {b} images "
          f"have a near-duplicate in {a}")
    for j in np.where(close.any(axis=0))[0][:3]:
        i = ia[int(np.argmin(sub[:, j]))]
        print("   ", rows[ib[j]][1], "~", rows[i][1])