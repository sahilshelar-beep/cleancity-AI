"""Train the detector and install it as ai-service/models/<install-as>.pt

Usage (GPU strongly recommended):
    python training/train.py --data datasets/cleancity-merged/data.yaml
    python training/train.py --data datasets/cleancity-final/data.yaml --install-as cleancity-waste-person --name cleancity-final --device 0

To continue improving an existing model with your own labelled frames:
    python training/train.py --data datasets/own/data.yaml --model models/cleancity-waste.pt --epochs 60 --lr0 0.002
"""
import argparse
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

import yaml
from ultralytics import YOLO

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"


def summarize(m, names):
    per_class = {}
    try:
        for i, cls_idx in enumerate(m.box.ap_class_index):
            per_class[names[int(cls_idx)]] = {
                "map50": round(float(m.box.ap50[i]), 4),
                "map50_95": round(float(m.box.ap[i]), 4),
            }
    except Exception:
        pass
    return {
        "precision": round(float(m.box.mp), 4),
        "recall": round(float(m.box.mr), 4),
        "map50": round(float(m.box.map50), 4),
        "map50_95": round(float(m.box.map), 4),
        "per_class": per_class,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", required=True, help="path to data.yaml")
    parser.add_argument("--model", default="yolo11s.pt", help="starting weights (downloads automatically)")
    parser.add_argument("--epochs", type=int, default=100)
    parser.add_argument("--imgsz", type=int, default=960, help="larger helps small litter; 640 is faster")
    parser.add_argument("--batch", type=int, default=-1, help="-1 picks the largest batch that fits in GPU memory")
    parser.add_argument("--device", default=None, help="0 for the first GPU, cpu for CPU")
    parser.add_argument("--patience", type=int, default=25, help="stop early if validation stops improving")
    parser.add_argument("--lr0", type=float, default=0.01)
    parser.add_argument("--name", default="cleancity-waste", help="run folder name under models/runs")
    parser.add_argument("--install-as", default="cleancity-waste", help="installed weights name (no extension)")
    parser.add_argument("--workers", type=int, default=2, help="dataloader processes; lower if you run out of RAM")
    args = parser.parse_args()

    model = YOLO(args.model)
    model.train(
        data=args.data, epochs=args.epochs, imgsz=args.imgsz, batch=args.batch, device=args.device,
        patience=args.patience, lr0=args.lr0, project=str(MODELS_DIR / "runs"), name=args.name,
        exist_ok=False, plots=True,workers=args.workers,
    )

    best = Path(model.trainer.save_dir) / "weights" / "best.pt"
    best_model = YOLO(str(best))
    names = best_model.names
    val_metrics = summarize(best_model.val(data=args.data, split="val", imgsz=args.imgsz), names)

    test_metrics = None
    cfg = yaml.safe_load(Path(args.data).read_text(encoding="utf-8"))
    if cfg.get("test"):
        test_metrics = summarize(best_model.val(data=args.data, split="test", imgsz=args.imgsz), names)

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    target = MODELS_DIR / f"{args.install_as}.pt"
    if target.exists():  # keep the previous model instead of silently overwriting it
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        shutil.copy2(target, MODELS_DIR / f"{args.install_as}.{stamp}.bak.pt")
    shutil.copy2(best, target)

    info = {
        "file": target.name,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "base_model": args.model,
        "data": str(args.data),
        "imgsz": args.imgsz,
        "classes": names,
        "metrics": val_metrics,          # validation split (same keys as before)
        "test_metrics": test_metrics,    # None if the dataset has no test split
    }
    (MODELS_DIR / f"{args.install_as}.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    print(f"\nInstalled {target}\nval:  {json.dumps(val_metrics, indent=2)}")
    if test_metrics:
        print(f"test: {json.dumps(test_metrics, indent=2)}")


if __name__ == "__main__":
    main()