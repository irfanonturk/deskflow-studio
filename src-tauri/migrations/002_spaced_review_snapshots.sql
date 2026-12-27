ALTER TABLE spaced_repetition_reviews
ADD COLUMN snapshot_id TEXT REFERENCES question_snapshots(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_spaced_reviews_snapshot_id ON spaced_repetition_reviews(snapshot_id);
CREATE INDEX IF NOT EXISTS idx_spaced_reviews_completed_at ON spaced_repetition_reviews(completed_at);
