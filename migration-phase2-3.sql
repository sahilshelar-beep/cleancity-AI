-- CleanCity combined Phase 2 + Phase 3: AI detection, assignments, notifications and cleanup verification.
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS priority VARCHAR(20) NOT NULL DEFAULT 'medium';
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS event_fingerprint VARCHAR(180);
CREATE INDEX IF NOT EXISTS idx_incidents_event_fingerprint ON incidents(event_fingerprint, detected_at DESC);
CREATE TABLE IF NOT EXISTS incident_assignments (
  id BIGSERIAL PRIMARY KEY, incident_id BIGINT NOT NULL UNIQUE REFERENCES incidents(id) ON DELETE CASCADE,
  ward_id BIGINT NOT NULL REFERENCES wards(id) ON DELETE RESTRICT, assigned_to BIGINT REFERENCES users(id) ON DELETE SET NULL,
  assignment_status VARCHAR(30) NOT NULL DEFAULT 'assigned' CHECK (assignment_status IN ('assigned','accepted','in_progress','completed')),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), completed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS cleanup_records (
  id BIGSERIAL PRIMARY KEY, incident_id BIGINT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  notes TEXT, before_photo TEXT, after_photo TEXT, verified_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS ai_detection_events (
  id BIGSERIAL PRIMARY KEY, camera_id BIGINT REFERENCES cameras(id) ON DELETE SET NULL,
  model_name VARCHAR(120), model_version VARCHAR(80), detection_class VARCHAR(100), confidence NUMERIC(5,4),
  incident_id BIGINT REFERENCES incidents(id) ON DELETE SET NULL, event_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_incident_assignments_ward ON incident_assignments(ward_id, assignment_status);
