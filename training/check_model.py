"""Quick test of cleancity-waste.pt on an image or video, saving an annotated copy.

Usage:
    python training/check_model.py --source street.jpg
    python training/check_model.py --source clip.mp4 --conf 0.35
"""
import argparse
from pathlib import Path

from ultralytics import YOLO

DEFAULT_MODEL = Path(__file__).resolve().parents[1] / "models" / "cleancity-waste.pt"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", required=True)
    parser.add_argument("--model", type=Path, default=DEFAULT_MODEL)
    parser.add_argument("--conf", type=float, default=0.30)
    parser.add_argument("--imgsz", type=int, default=960)
    args = parser.parse_args()

    if not args.model.exists():
        raise SystemExit(f"Model not found: {args.model}\nTrain it first with training/train.py")

    model = YOLO(str(args.model))
    total = 0
    for result in model.predict(args.source, conf=args.conf, imgsz=args.imgsz, save=True, stream=True, verbose=False):
        count = len(result.boxes)
        total += count
        if count:
            scores = ", ".join(f"{float(c):.2f}" for c in result.boxes.conf)
            print(f"{Path(result.path).name}: {count} detection(s), confidence {scores}")
    print(f"\n{total} detection(s) in total. Annotated output saved under runs/detect/.")


if __name__ == "__main__":
    main()
