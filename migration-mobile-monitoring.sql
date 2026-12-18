-- Use this migration only if you already created the original Phase 1 database.
ALTER TABLE cameras
  ADD COLUMN IF NOT EXISTS source_type VARCHAR(20) NOT NULL DEFAULT 'wifi_cctv';
ALTER TABLE cameras
  ADD COLUMN IF NOT EXISTS device_identifier VARCHAR(150);
ALTER TABLE cameras
  ADD COLUMN IF NOT EXISTS last_seen TIMESTAMPTZ;

ALTER TABLE incidents
  ADD COLUMN IF NOT EXISTS source_type VARCHAR(20) NOT NULL DEFAULT 'wifi_cctv';
ALTER TABLE incidents
  ADD COLUMN IF NOT EXISTS snapshot_path TEXT;

-- Add validation constraints safely (skip if they already exist).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cameras_source_type_check') THEN
    ALTER TABLE cameras ADD CONSTRAINT cameras_source_type_check
      CHECK (source_type IN ('wifi_cctv', 'mobile'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'incidents_source_type_check') THEN
    ALTER TABLE incidents ADD CONSTRAINT incidents_source_type_check
      CHECK (source_type IN ('wifi_cctv', 'mobile'));
  END IF;
END $$;
