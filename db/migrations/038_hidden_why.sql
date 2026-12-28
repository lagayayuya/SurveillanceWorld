-- Why a camera is on the hidden list (018, 020): `wrong`, the team deleted it, false or a
-- duplicate; `asked`, taken off at someone's request. Read by the team alone, never served
-- to anyone else, and nothing of who asked is kept, neither here nor in the journal. The
-- reason stands here because the journal is erased after 12 months (023) and the list is not.
ALTER TABLE hidden_cameras
    ADD COLUMN why text NOT NULL DEFAULT 'wrong'
        CONSTRAINT hidden_cameras_why CHECK (why IN ('wrong', 'asked'));

-- The list was made for the cameras someone asked to take off: by hand on the server, or by
-- an administrator (/api/review/hidden). Only « supprimer la caméra » (since 2026-12-27) says
-- `suivi` in its journal line: every other camera of the list was asked for.
UPDATE hidden_cameras h SET why = 'asked'
WHERE NOT coalesce((SELECT (l.detail->>'suivi')::boolean FROM admin_log l
                    WHERE l.action = 'hide' AND l.target = h.camera_id
                    ORDER BY l.seq DESC LIMIT 1), false);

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
