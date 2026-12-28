-- Why a camera is on the hidden list (018, 020): `asked`, taken off at someone's request;
-- `wrong`, the team deleted it, false or a duplicate. Read by the team alone, never served
-- to anyone else, and nothing of who asked is kept, neither here nor in the journal. The
-- reason stands here because the journal is erased after 12 months (023) and the list is not.
-- In doubt, `asked`: such a camera comes back only once a question was answered; the opposite
-- error would put back in one click what someone had asked to take off. The code always
-- writes the reason; the default is for whatever does not know it (an API of before).
ALTER TABLE hidden_cameras
    ADD COLUMN why text NOT NULL DEFAULT 'asked'
        CONSTRAINT hidden_cameras_why CHECK (why IN ('wrong', 'asked'));

-- `wrong`: only « supprimer la caméra » of the team page (since 2026-12-27), which alone says
-- `suivi` in its journal line — the last word there on this camera, and not undone since.
UPDATE hidden_cameras h SET why = 'wrong'
FROM admin_log l
WHERE l.seq = (SELECT max(n.seq) FROM admin_log n
               WHERE n.action IN ('hide', 'unhide') AND n.target = h.camera_id)
  AND l.action = 'hide' AND l.detail->>'suivi' = 'true'
  AND NOT EXISTS (SELECT FROM admin_log r
                  WHERE r.action = 'reverse' AND r.detail->'of' @> to_jsonb(l.seq));

-- The journal gains « the reason changed ».
ALTER TABLE admin_log DROP CONSTRAINT admin_log_action;
ALTER TABLE admin_log ADD CONSTRAINT admin_log_action CHECK (action IN (
    'decide', 'undo', 'on_site', 'role', 'disable', 'enable', 'cut', 'reset', 'delete',
    'export_account', 'export_csv', 'suspend', 'hide', 'unhide', 'setting', 'signin_refused',
    'registre_accept', 'registre_refuse', 'publish', 'refuse', 'revert', 'restore',
    'sweep', 'settle', 'merge', 'name', 'limit', 'dismiss', 'threshold', 'reverse',
    'removal', 'key_add', 'key_remove', 'keys_forget', 'why'));

-- The API's role changes the reason of a camera of the list, and nothing else of it.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        GRANT UPDATE (why) ON hidden_cameras TO preview_api;
    END IF;
END $$;
