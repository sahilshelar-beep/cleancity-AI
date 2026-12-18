-- CleanCity Phase 0 + Phase 1: camera stream metadata and playback.
ALTER TABLE cameras ADD COLUMN IF NOT EXISTS stream_protocol VARCHAR(10);
ALTER TABLE cameras ADD COLUMN IF NOT EXISTS media_path VARCHAR(160);
ALTER TABLE cameras ADD COLUMN IF NOT EXISTS playback_url TEXT;
CREATE INDEX IF NOT EXISTS idx_cameras_stream_status ON cameras(stream_status);
ALTER TABLE cameras ADD COLUMN IF NOT EXISTS webrtc_url TEXT;
