# AI service: waste detection model

This folder holds everything needed to produce **`models/cleancity-waste.pt`**, the YOLO model
the AI service (Phase 3) will load. No trained model is shipped: it has to be trained on images,
and public datasets alone will not match your cameras.

## 1. Get images

| Source | What it is | Notes |
|---|---|---|
| **TACO** (tacodataset.org, github.com/pedropro/TACO) | About 1,500 street-level photos of litter, 60 categories, COCO format | Good first dataset. Annotations are CC BY 4.0; the photos come from Flickr, so check their individual licences. Use its download script to fetch the images. |
| **UAVVaste** (github.com/PUTvision/UAVVaste) | About 770 drone photos, one class | Aerial view, so only useful if you will use drones. |
| **Roboflow Universe** (universe.roboflow.com) | Many community "garbage / waste / litter" detection sets | Search, then export as **YOLOv8** format. **Check each dataset's licence** before commercial or municipal use. |
| **Your own cameras** | Frames from your CCTV and phones | **The most important source.** Aim for 500 to 2,000 labelled frames, including many with no waste. |

I could not verify from my environment that these links are still live, so open each one first.

Public sets are mostly close-up photos taken by people. Your CCTV sees waste small, far away,
at night and in rain, so a model trained only on public data will miss things and raise false
alarms. Expect to fine-tune on your own frames.

## 2. Set up (Windows PowerShell)

```powershell
cd ai-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-train.txt
```

For a GPU, install the CUDA build of PyTorch first (see pytorch.org), then the line above.
Training on CPU works but is very slow.

## 3. Prepare the data

```powershell
# TACO (COCO format) -> single class "waste"
python training/prepare_taco.py --taco-dir C:\data\TACO\data --out datasets/taco-waste

# Roboflow YOLOv8 exports (and the TACO output) -> one merged dataset
python training/merge_yolo.py --sources datasets\roboflow-a datasets\taco-waste --out datasets/cleancity-merged

# Frames from your own camera clips, to label in CVAT / Label Studio / Roboflow
python training/extract_frames.py --video clip.mp4 --out datasets/own-frames --every 2
```

All classes are merged into one class, `waste`. Start there: it is the easiest to get working.
Later you can split it into `garbage_pile`, `litter` and so on.

## 4. Train

```powershell
python training/train.py --data datasets/cleancity-merged/data.yaml --device 0
```

This trains, validates, and installs `models/cleancity-waste.pt` plus `cleancity-waste.json`
(classes and precision, recall, mAP). An existing model is backed up, not overwritten.

## 5. Check it

```powershell
python training/check_model.py --source street.jpg
python training/check_model.py --source clip.mp4 --conf 0.35
```

Judge it on **your own footage**, not only the validation score: count missed waste and false
alarms per hour on a clip the model never saw.

## Notes

- **Licence:** the `ultralytics` package and YOLO weights are AGPL-3.0. Using them in a
  municipal product may need an Ultralytics enterprise licence, or an alternative detector.
  Check this before you deploy.
- **Throwing actions:** this model finds waste. Detecting a *person throwing* needs a
  person detector (stock COCO YOLO already has one) plus tracking, which is planned for Phase 4.
- **Privacy:** do not label or store faces, and keep training frames access-controlled.
