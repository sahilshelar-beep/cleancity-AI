"""CleanCity local AI worker. Requires a waste-trained YOLO model for real waste classes."""
import os, time, threading, hashlib, base64
from datetime import datetime, timezone
import cv2, requests
from fastapi import FastAPI, HTTPException, Header
from pydantic import BaseModel
from ultralytics import YOLO

API_BASE = os.getenv('CLEANCITY_API_URL', 'http://127.0.0.1:5000').rstrip('/')
TOKEN = os.getenv('AI_SERVICE_TOKEN', '')
MODEL_PATH = os.getenv('CLEANCITY_MODEL_PATH', 'models/cleancity-waste.pt')
CONFIDENCE = float(os.getenv('AI_CONFIDENCE_THRESHOLD', '0.65'))
FRAME_INTERVAL = float(os.getenv('AI_FRAME_INTERVAL_SECONDS', '2.0'))
CAMERA_REFRESH = int(os.getenv('AI_CAMERA_REFRESH_SECONDS', '30'))
CLASS_MAP = {'garbage': 'garbage_detected', 'litter': 'garbage_detected', 'trash': 'garbage_detected', 'overflowing_bin': 'bin_overflow', 'bin_overflow': 'bin_overflow', 'waste_pile': 'waste_accumulation', 'throwing': 'suspected_throwing'}
app = FastAPI(title='CleanCity AI Detection Service', version='1.0.0')
model = None
worker_thread = None
stop_event = threading.Event()

class InferenceRequest(BaseModel):
    camera_id: int
    image_base64: str
    detected_at: str | None = None

def auth(token: str | None):
    if not TOKEN or token != f'Bearer {TOKEN}': raise HTTPException(401, 'Invalid AI service token')

def load_model():
    global model
    if model is None:
        if not os.path.isfile(MODEL_PATH): raise RuntimeError(f'Model file not found: {MODEL_PATH}. Add a waste-trained model; see README.')
        model = YOLO(MODEL_PATH)
    return model

def analyze(frame):
    result = load_model()(frame, conf=CONFIDENCE, verbose=False)[0]
    detections=[]
    names = result.names
    for box in result.boxes:
        cls_id=int(box.cls[0]); label=str(names[cls_id]).lower().replace(' ','_')
        event_type=CLASS_MAP.get(label)
        if event_type:
            detections.append({'class': label, 'incident_type': event_type, 'confidence': float(box.conf[0])})
    return detections

def send_event(camera, frame, detection):
    ok, encoded=cv2.imencode('.jpg', frame, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
    if not ok: return
    image_b64=base64.b64encode(encoded.tobytes()).decode('ascii')
    bucket=int(time.time() // 90)
    fingerprint=hashlib.sha256(f"{camera['id']}:{detection['incident_type']}:{bucket}".encode()).hexdigest()[:48]
    payload={'camera_id': camera['id'], 'incident_type': detection['incident_type'],
      'description': f"AI detected {detection['class']} (requires operator verification)",
      'confidence': detection['confidence'], 'snapshot_base64': image_b64, 'model_name': 'YOLO', 'model_version': 'configured-weights',
      'detected_at': datetime.now(timezone.utc).isoformat(), 'fingerprint': fingerprint}
    requests.post(f'{API_BASE}/api/internal/ai/events', json=payload,
      headers={'Authorization':f'Bearer {TOKEN}'}, timeout=12).raise_for_status()

def camera_loop(camera):
    cap=cv2.VideoCapture(camera['stream_url'])
    if not cap.isOpened(): print(f"[AI] Cannot open camera {camera['id']}: stream unavailable"); return
    last=0
    try:
        while not stop_event.is_set():
            ok, frame=cap.read()
            if not ok: time.sleep(2); continue
            now=time.time()
            if now-last >= FRAME_INTERVAL:
                last=now
                try:
                    for detection in analyze(frame): send_event(camera, frame, detection)
                except Exception as exc: print(f"[AI] Camera {camera['id']} inference error: {exc}")
    finally: cap.release()

def worker():
    active={}
    while not stop_event.is_set():
        try:
            response=requests.get(f'{API_BASE}/api/internal/ai/cameras', headers={'Authorization':f'Bearer {TOKEN}'}, timeout=10)
            response.raise_for_status(); cameras=response.json()
            # Start one daemon capture thread for each newly registered stream.
            for camera in cameras:
                key=str(camera['id'])
                if key not in active or not active[key].is_alive():
                    thread=threading.Thread(target=camera_loop,args=(camera,),daemon=True); thread.start(); active[key]=thread
        except Exception as exc: print(f'[AI] Camera registry unavailable: {exc}')
        stop_event.wait(CAMERA_REFRESH)

@app.on_event('startup')
def startup():
    global worker_thread
    if TOKEN and os.getenv('AI_WORKER_ENABLED','true').lower() == 'true':
        worker_thread=threading.Thread(target=worker,daemon=True); worker_thread.start()

@app.on_event('shutdown')
def shutdown(): stop_event.set()

@app.get('/health')
def health(): return {'status':'ok','model_configured':os.path.isfile(MODEL_PATH),'model_path':MODEL_PATH,'worker_enabled':bool(TOKEN)}

@app.post('/infer')
def infer(payload: InferenceRequest, authorization: str | None = Header(default=None)):
    auth(authorization)
    try:
        raw=base64.b64decode(payload.image_base64); import numpy as np
        frame=cv2.imdecode(np.frombuffer(raw,dtype=np.uint8),cv2.IMREAD_COLOR)
        if frame is None: raise ValueError('Invalid image')
        return {'camera_id':payload.camera_id,'detections':analyze(frame)}
    except Exception as exc: raise HTTPException(500,str(exc))
