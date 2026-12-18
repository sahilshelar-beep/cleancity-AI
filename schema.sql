CREATE TABLE IF NOT EXISTS wards (
  id BIGSERIAL PRIMARY KEY,
  ward_name VARCHAR(120) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(180) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(30) NOT NULL CHECK (role IN ('admin', 'operator', 'viewer')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cameras (
  id BIGSERIAL PRIMARY KEY,
  camera_name VARCHAR(160) NOT NULL,
  camera_code VARCHAR(80) NOT NULL UNIQUE,
  ward_id BIGINT REFERENCES wards(id) ON DELETE SET NULL,
  area_description TEXT,
  latitude NUMERIC(10,7),
  longitude NUMERIC(10,7),
  stream_url TEXT,
  source_type VARCHAR(20) NOT NULL DEFAULT 'wifi_cctv'
    CHECK (source_type IN ('wifi_cctv', 'mobile')),
  device_identifier VARCHAR(150),
  stream_status VARCHAR(30) NOT NULL DEFAULT 'offline',
  last_seen TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS incidents (
  id BIGSERIAL PRIMARY KEY,
  camera_id BIGINT REFERENCES cameras(id) ON DELETE SET NULL,
  incident_type VARCHAR(80) NOT NULL DEFAULT 'manual_test',
  description TEXT,
  latitude NUMERIC(10,7),
  longitude NUMERIC(10,7),
  confidence NUMERIC(5,4),
  source_type VARCHAR(20) NOT NULL DEFAULT 'wifi_cctv'
    CHECK (source_type IN ('wifi_cctv', 'mobile')),
  snapshot_path TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewing', 'verified', 'false_alarm', 'resolved')),
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS incident_media (
  id BIGSERIAL PRIMARY KEY,
  incident_id BIGINT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  media_type VARCHAR(20) NOT NULL CHECK (media_type IN ('image', 'video')),
  storage_path TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS alerts (
  id BIGSERIAL PRIMARY KEY,
  incident_id BIGINT REFERENCES incidents(id) ON DELETE SET NULL,
  message TEXT NOT NULL,
  channel VARCHAR(30) NOT NULL DEFAULT 'mobile_speaker',
  playback_status VARCHAR(30) NOT NULL DEFAULT 'not_played',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_incidents_detected_at ON incidents(detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_cameras_source_type ON cameras(source_type);

INSERT INTO wards (ward_name)
VALUES ('Ward 1'), ('Ward 2'), ('Ward 3')
ON CONFLICT (ward_name) DO NOTHING;

-- Phase 0 + Phase 1 streaming fields (safe to run on existing databases).
ALTER TABLE cameras ADD COLUMN IF NOT EXISTS stream_protocol VARCHAR(10);
ALTER TABLE cameras ADD COLUMN IF NOT EXISTS media_path VARCHAR(160);
ALTER TABLE cameras ADD COLUMN IF NOT EXISTS playback_url TEXT;
CREATE INDEX IF NOT EXISTS idx_cameras_stream_status ON cameras(stream_status);
ALTER TABLE cameras ADD COLUMN IF NOT EXISTS webrtc_url TEXT;
