"""Pull frames from your own CCTV / phone clips so you can label them.

Photos from your real cameras are what make the model work in your streets.
Aim for 500-2000 frames covering day, night, rain, different cameras and
different kinds of waste, plus plenty of frames with NO waste.

Usage:
    python training/extract_frames.py --video clip.mp4 --out datasets/own-frames --every 2
    python training/extract_frames.py --video rtsp://user:pass@10.0.0.5/live --out datasets/own-frames --every 5 --max-frames 300
"""
import argparse
import time
from pathlib import Path

import cv2


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--video", required=True, help="video file path or RTSP/HTTP URL")
    parser.add_argument("--out", type=Path, default=Path("datasets/own-frames"))
    parser.add_argument("--every", type=float, default=2.0, help="seconds between saved frames")
    parser.add_argument("--max-frames", type=int, default=500)
    parser.add_argument("--min-sharpness", type=float, default=60.0, help="skip frames blurrier than this")
    parser.add_argument("--prefix", default="frame")
    args = parser.parse_args()

    capture = cv2.VideoCapture(args.video)
    if not capture.isOpened():
        raise SystemExit(f"Could not open {args.video}")
    args.out.mkdir(parents=True, exist_ok=True)

    fps = capture.get(cv2.CAP_PROP_FPS) or 25.0
    step = max(1, int(round(fps * args.every)))
    stamp = time.strftime("%Y%m%d-%H%M%S")
    saved = index = 0
    while saved < args.max_frames:
        ok, frame = capture.read()
        if not ok:
            break
        index += 1
        if index % step:
            continue
        sharpness = cv2.Laplacian(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var()
        if sharpness < args.min_sharpness:
            continue
        cv2.imwrite(str(args.out / f"{args.prefix}-{stamp}-{saved:05d}.jpg"), frame, [cv2.IMWRITE_JPEG_QUALITY, 92])
        saved += 1
    capture.release()
    print(f"Saved {saved} frames to {args.out}")


if __name__ == "__main__":
    main()
