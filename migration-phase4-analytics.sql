-- CleanCity Phase 4: analytics query indexes. Safe to run more than once.
CREATE INDEX IF NOT EXISTS idx_incidents_detected_status ON incidents(detected_at DESC, status);
CREATE INDEX IF NOT EXISTS idx_incidents_type_detected ON incidents(incident_type, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_cleanup_records_incident_completed ON cleanup_records(incident_id, completed_at DESC);
CREATE INDEX IF NOT EXISTS idx_assignments_ward_incident ON incident_assignments(ward_id, incident_id);
