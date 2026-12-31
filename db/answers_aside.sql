-- Back to an API that does not know « LAPI » (its rules have no such shape: 500 on the camera, its
-- commune and the living layer around it): those answers are noted and said « je ne sais pas »
-- meanwhile. deploy/rollback.sh runs it, as the tables' owner, in one transaction; the next deploy
-- puts them back (answers_back.sql). The guard is off for that long: it lets no published, undone
-- or withdrawn row change.
CREATE TABLE IF NOT EXISTS answers_aside (
    uuid uuid PRIMARY KEY REFERENCES contributions ON DELETE CASCADE,
    answer text NOT NULL
);
INSERT INTO answers_aside SELECT uuid, answer FROM contributions
WHERE kind = 'shape' AND answer = 'lapi' ON CONFLICT DO NOTHING;
ALTER TABLE contributions DISABLE TRIGGER contributions_guard;
UPDATE contributions c SET answer = 'unknown' FROM answers_aside a
WHERE a.uuid = c.uuid AND c.answer = a.answer;
ALTER TABLE contributions ENABLE TRIGGER contributions_guard;
SELECT 'answers set aside: ' || count(*) FROM answers_aside;
