-- What a rollback set aside (answers_aside.sql), said again by an API that knows it: run by every
-- deploy after the migrations, as the tables' owner, in one transaction. Nothing without a rollback.
DO $$
DECLARE n bigint;
BEGIN
    IF to_regclass('answers_aside') IS NULL THEN RETURN; END IF;
    ALTER TABLE contributions DISABLE TRIGGER contributions_guard;
    UPDATE contributions c SET answer = a.answer FROM answers_aside a
    WHERE a.uuid = c.uuid AND c.answer = 'unknown';
    GET DIAGNOSTICS n = ROW_COUNT;
    ALTER TABLE contributions ENABLE TRIGGER contributions_guard;
    DROP TABLE answers_aside;
    RAISE NOTICE 'answers put back: %', n;
END $$;
