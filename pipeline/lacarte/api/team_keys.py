"""The team's access keys (migration 032): passkeys, asked after the password at /revue's entry
and in the password's place before a grave gesture, for an account that has at least one. An
account without a key enters and confirms exactly as before.

The checks are py_webauthn's (webauthn 3.1.0, BSD-3-Clause: verify_registration_response,
verify_authentication_response), read with the W3C's « Web Authentication Level 3 », sections
7.1 and 7.2. What this module decides around them:
  - the origin is ALLOWED_ORIGIN (the environment's) and the rpId its host: another site's
    answer, a subdomain's included, is refused. A site served by an address has no keys (an
    rpId is a domain);
  - the person verified (fingerprint, face or the device's code) is required both times, no
    attestation asked: what the device is, is not our business and is not kept (no AAGUID, no
    transports);
  - a challenge is drawn here, lives CHALLENGE_S seconds in memory, serves once whatever comes of
    it, for one purpose, one account and one browser: the session's, or before there is one a
    cookie of its own (STEP) given with the right password;
  - the signature counter: a synchronised passkey always says 0, and 0 after 0 passes; any other
    must grow, else the key may have been copied and the answer is refused (section 7.2, the
    choice it leaves to the site);
  - a key is an administrator's, as « réglages » where it is seen and removed: a role taken away
    forgets the account's keys;
  - adding, removing: a fresh proof first (the key's, or the password's while there is none), and
    the account's other sessions end: they were opened by what no longer suffices, or by the
    key of a device that may be lost.
A key lost with no other left: `python -m lacarte.api.accounts forget-keys` on the server.
"""

import ipaddress
import re
import secrets
import threading
import time
import uuid
from collections import OrderedDict
from collections.abc import Callable
from datetime import date
from types import ModuleType
from typing import Annotated
from urllib.parse import urlsplit

import webauthn
from fastapi import Depends, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from webauthn.helpers import exceptions, options_to_json_dict, parse_client_data_json
from webauthn.helpers import structs as w3

from lacarte.api import auth

CHALLENGE_S = 300  # the least the specification recommends when the person is verified
MAX_KEYS = 10  # per account
NAME_MAX = 40
ENTRIES_SHOWN = 8
ENTRIES_KEPT = "12 months"  # as the journal (rules/stats.yaml)
ACTIONS = ("key_add", "key_remove", "keys_forget")  # the journal's (migration 032)
ENTER, REAUTH, ADD, DELETE = "enter", "reauth", "add", "delete"


# What a malformed answer raises, here or in the library.
BAD = (ValueError, TypeError, KeyError, AttributeError, exceptions.WebAuthnException)


class Refused(Exception):
    """The answer of a key that is not one of the account's, or does not check."""

    account_id: str | None = None


class Expired(Exception):
    """No such challenge any more: too late, used already, or another browser's."""


class Served(Expired):
    """Answered already, by this browser: its answer was lost, or sent twice."""


class Challenges:
    """The challenges drawn and not answered yet, in memory (one API process, as auth.Marks):
    challenge -> (purpose, binding, account, until). `binding`: the digest of the session's
    token or of the entry's cookie. At most `size`, the oldest forgotten first."""

    def __init__(self, size: int = 1000, clock: Callable[[], float] = time.monotonic) -> None:
        self.size, self.clock = size, clock
        self.entries: OrderedDict[bytes, tuple[str, bytes, str, float]] = OrderedDict()
        self.served: OrderedDict[bytes, tuple[str, bytes, str, float]] = OrderedDict()
        self.lock = threading.Lock()

    def draw(self, purpose: str, binding: bytes, account_id: str) -> bytes:
        challenge = secrets.token_bytes(32)
        with self.lock:
            now = self.clock()
            for kept in (self.entries, self.served):
                for c in [c for c, e in kept.items() if e[3] <= now]:
                    del kept[c]
            self.entries[challenge] = (purpose, binding, account_id, now + CHALLENGE_S)
            while len(self.entries) > self.size:
                self.entries.popitem(last=False)
        return challenge

    def take(self, challenge: bytes, purpose: str, binding: bytes) -> str:
        """The account it was drawn for; the challenge is gone, whatever follows. Raises Served
        when it was taken before by the same browser for the same thing, Expired otherwise."""
        with self.lock:
            now, asked = self.clock(), (purpose, binding)
            entry = self.entries.pop(challenge, None)
            if entry is None:
                before = self.served.get(challenge)
                if before is not None and before[3] > now and before[:2] == asked:
                    raise Served
                raise Expired
            self.served[challenge] = entry
            while len(self.served) > self.size:
                self.served.popitem(last=False)
            if entry[3] <= now or entry[:2] != asked:
                raise Expired
            return entry[2]

    def bound(self, binding: bytes, account_id: str) -> bool:
        """Whether this browser already waits for the account's key (another tab)."""
        with self.lock:
            now = self.clock()
            return any(b == binding and a == account_id and until > now
                       for _, b, a, until in self.entries.values())  # fmt: skip

    def clear(self) -> None:
        with self.lock:
            self.entries.clear()
            self.served.clear()


challenges = Challenges()


# --- the site, as WebAuthn names it --------------------------------------------------------------


def rp_id(origin: str) -> str | None:
    """The host of the site's origin; None where no key can work: no origin, an address, or a
    page that is not a secure context (http elsewhere than on localhost)."""
    parts = urlsplit(origin or "")
    host = parts.hostname
    if not host or (parts.scheme != "https" and host != "localhost"):
        return None
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return host
    return None


# --- the keys of an account ----------------------------------------------------------------------


def has_keys(conn, account_id: str) -> bool:
    return conn.execute(
        "SELECT EXISTS (SELECT FROM account_keys WHERE account_id = %s)", (account_id,)
    ).fetchone()[0]


def forget(conn, account_id: str) -> int:
    """Every key of the account forgotten; how many."""
    return conn.execute("DELETE FROM account_keys WHERE account_id = %s", (account_id,)).rowcount


def ids(conn, account_id: str) -> list[w3.PublicKeyCredentialDescriptor]:
    return [w3.PublicKeyCredentialDescriptor(id=bytes(c)) for (c,) in conn.execute(
        "SELECT credential_id FROM account_keys WHERE account_id = %s ORDER BY seq",
        (account_id,))]  # fmt: skip


def ask(conn, rp: str, account_id: str, purpose: str, binding: bytes) -> dict:
    """The options of navigator.credentials.get() for the account's own keys."""
    return options_to_json_dict(webauthn.generate_authentication_options(
        rp_id=rp,
        challenge=challenges.draw(purpose, binding, account_id),
        timeout=CHALLENGE_S * 1000,
        allow_credentials=ids(conn, account_id),
        user_verification=w3.UserVerificationRequirement.REQUIRED,
    ))  # fmt: skip


def challenge_of(credential: dict) -> tuple[bytes, bool]:
    """The challenge an answer says it answers, and whether it was made inside another site's
    frame (`crossOrigin`)."""
    try:
        raw = credential["response"]["clientDataJSON"]
        data = parse_client_data_json(webauthn.base64url_to_bytes(raw))
    except BAD as e:
        raise Refused("malformed") from e
    return data.challenge, bool(data.cross_origin)


def check(conn, origin: str, credential: dict, purpose: str, binding: bytes) -> tuple[str, str]:
    """The (account, key) an answer proves, in the caller's transaction: the counter and the
    day kept. Raises Expired, or Refused (its `account_id`: whose challenge it was)."""
    challenge, framed = challenge_of(credential)
    account_id = challenges.take(challenge, purpose, binding)
    try:
        if framed:
            raise Refused("framed")
        handle = (credential.get("response") or {}).get("userHandle")
        if handle and webauthn.base64url_to_bytes(handle) != uuid.UUID(account_id).bytes:
            raise Refused("another account's")
        # The account before its key, as every gesture on an account locks them (key_add, a role
        # changed): the other way round, the two wait for each other.
        conn.execute("SELECT FROM accounts WHERE id = %s FOR UPDATE", (account_id,))
        row = conn.execute(
            "SELECT id::text, public_key, sign_count FROM account_keys"
            " WHERE account_id = %s AND credential_id = %s FOR UPDATE",
            (account_id, webauthn.base64url_to_bytes(str(credential.get("id", "")))),
        ).fetchone()
        if row is None:
            raise Refused("not one of the account's")
        done = webauthn.verify_authentication_response(
            credential=credential,
            expected_challenge=challenge,
            expected_rp_id=rp_id(origin) or "",
            expected_origin=origin,
            credential_public_key=bytes(row[1]),
            credential_current_sign_count=row[2],
            require_user_verification=True,
        )
    except (Refused, *BAD) as e:
        refused = Refused(str(e))
        refused.account_id = account_id
        raise refused from e
    conn.execute(
        "UPDATE account_keys SET sign_count = %s, used_on = %s WHERE id = %s",
        (done.new_sign_count, date.today(), row[0]),
    )
    return account_id, row[0]


def unanswerable(e: Expired) -> str:
    """The code of a challenge that cannot serve: `served` already, or no longer there."""
    return "served" if isinstance(e, Served) else "challenge"


def confirmed(api: ModuleType, request: Request, who, credential: dict | None):
    """The key asked before an account is deleted by its owner (POST /api/me/delete), once the
    password was right: None when it has no key, or gave it; else what to answer."""
    binding = auth.digest(api.session_token(request) or "")
    with api.pool.connection() as conn, conn.transaction():
        if not has_keys(conn, who.id):
            return None
        rp = rp_id(api.settings.origin)
        if rp is None:
            api.fail(503, "keys_off")
        if credential is None:
            asked = ask(conn, rp, who.id, DELETE, binding)
            return JSONResponse({"key": asked}, 202, headers={"Cache-Control": "no-store"})
        try:
            check(conn, api.settings.origin, credential, DELETE, binding)
        except Expired as e:
            return JSONResponse({"error": unanswerable(e)}, status_code=422)
        except Refused:
            return JSONResponse({"error": "key"}, status_code=422)
    return None


# --- « dernières entrées » -----------------------------------------------------------------------


def entered(conn, account_id: str, how: str, ok: bool, key_id: str | None = None) -> None:
    """An entry of a team member, let in or refused, on its day: one more of the same kind
    that day, or a new row."""
    today = date.today()
    if not conn.execute(
        "UPDATE team_entries SET n = n + 1, seq = nextval('team_entries_seq')"
        " WHERE account_id = %s AND day = %s AND how = %s AND ok = %s"
        " AND key_id IS NOT DISTINCT FROM %s",
        (account_id, today, how, ok, key_id),
    ).rowcount:
        conn.execute(
            "INSERT INTO team_entries (account_id, day, how, ok, key_id)"
            " VALUES (%s, %s, %s, %s, %s)",
            (account_id, today, how, ok, key_id),
        )
        conn.execute("DELETE FROM team_entries WHERE day < %s - %s::interval",
                     (today, ENTRIES_KEPT))  # fmt: skip


def followed(conn, account_id: str) -> None:
    """The key came after the password (taken or refused, an entry of its own): one `no_key`
    less, the last."""
    last = "(SELECT max(seq) FROM team_entries WHERE account_id = %s AND how = 'no_key')"
    if not conn.execute(f"UPDATE team_entries SET n = n - 1 WHERE n > 1 AND seq = {last}",
                        (account_id,)).rowcount:  # fmt: skip
        conn.execute(f"DELETE FROM team_entries WHERE seq = {last}", (account_id,))


def entries(conn, account_id: str, limit: int | None = None) -> list[dict]:
    return [{"day": day.isoformat(), "how": how, "ok": ok, "key": name, "n": n}
            for day, how, ok, name, n in conn.execute(
                "SELECT e.day, e.how, e.ok, k.name, e.n FROM team_entries e"
                " LEFT JOIN account_keys k ON k.id = e.key_id WHERE e.account_id = %s"
                " ORDER BY e.seq DESC LIMIT %s", (account_id, limit))]  # fmt: skip


def listed(conn, account_id: str) -> list[dict]:
    return [{"id": i, "name": name, "added": added.isoformat(),
             "used": used.isoformat() if used else None}
            for i, name, added, used in conn.execute(
                "SELECT id::text, name, added_on, used_on FROM account_keys"
                " WHERE account_id = %s ORDER BY seq", (account_id,))]  # fmt: skip


def export(conn, account_id: str) -> dict:
    """For « Télécharger mes données »: a member's keys (names and days) and the entries kept;
    nothing for an account that has neither."""
    keys = [{k: v for k, v in key.items() if k != "id"} for key in listed(conn, account_id)]
    kept = entries(conn, account_id)
    return {"team_access": {"keys": keys, "entries": kept}} if keys or kept else {}


def clean_name(raw: str) -> str:
    """The person's word for her key: one line, no control character, 1 to NAME_MAX."""
    return re.sub(r"\s+", " ", "".join(c if c.isprintable() else " " for c in raw)).strip()


# --- routes --------------------------------------------------------------------------------------


class KeyIn(BaseModel):
    credential: dict


class ConfirmIn(KeyIn):
    gesture: str | None = Field(default=None, alias="for", max_length=200)


class NewKeyIn(KeyIn):
    name: str = Field(max_length=200)


class KeyIdIn(BaseModel):
    id: str = Field(max_length=36)


def install(api: ModuleType) -> None:
    """The keys' routes on the API's app (lacarte.api.app calls this at its end)."""
    r = api.app
    Staff = Annotated[object, Depends(api.staff)]  # noqa: N806 — a type
    Admin = Annotated[object, Depends(api.admin)]  # noqa: N806
    Reauthed = Annotated[object, Depends(api.reauthed)]  # noqa: N806

    def site() -> str:
        rp = rp_id(api.settings.origin)
        if rp is None:
            api.fail(503, "keys_off")
        return rp

    def session_of(request: Request) -> bytes:
        return auth.digest(api.session_token(request) or "")

    def answer(conn, who) -> dict:
        return {"available": rp_id(api.settings.origin) is not None,
                "max": MAX_KEYS,
                "keys": listed(conn, who.id),
                "entries": entries(conn, who.id, ENTRIES_SHOWN)}  # fmt: skip

    def end_others(conn, who, request: Request) -> None:
        """The account's other sessions ended, their marks with them; this one stays."""
        keep = session_of(request)
        for (token,) in conn.execute(
            "DELETE FROM sessions WHERE account_id = %s AND token_sha256 <> %s"
            " RETURNING token_sha256", (who.id, keep)).fetchall():  # fmt: skip
            auth.forget_marks(token_digest=bytes(token))

    @r.post("/api/review/session/key")
    def key_entry(body: KeyIn, request: Request) -> Response:
        """The entry's second step: the key, after the right password (POST /api/review/session
        answered 202 with the options and the STEP cookie). 204 and the session, marked as the
        password's alone would be; 401 challenge (too late, another browser's: the
        password again), 401 served (answered already) or 401 key (refused)."""
        site()
        step = request.cookies.get(api.settings.step_cookie_name, "")
        try:
            with api.pool.connection() as conn, conn.transaction():
                account_id, key_id = check(conn, api.settings.origin, body.credential, ENTER,
                                           auth.digest(step))  # fmt: skip
                role = conn.execute("SELECT role FROM accounts WHERE id = %s AND NOT disabled",
                                    (account_id,)).fetchone()  # fmt: skip
                if role is None or role[0] not in auth.PRIVILEGED:
                    raise Expired  # blocked, or no longer of the team, since the password
                followed(conn, account_id)
                entered(conn, account_id, "key", True, key_id)
                token = api.open_session(conn, account_id)
        except Expired as e:
            return JSONResponse({"error": unanswerable(e)}, status_code=401)
        except Refused as e:
            if e.account_id:
                api.privileged_refused(e.account_id, entry="key")
            return JSONResponse({"error": "key"}, status_code=401)
        api.privileged_opened(token, account_id)
        response = Response(status_code=204)
        api.set_session_cookie(response, token)
        # STEP stays until it expires: another tab may still wait for the key with it, and it
        # opens nothing without a challenge that only the password draws.
        return response

    @r.post("/api/review/reauth/options")
    def reauth_options(request: Request, who: Staff) -> dict:
        """What « Confirmez… » asks: the account's key ({"key": the options}), or the password
        when it has none ({"key": null})."""
        api.review_rate(who)
        with api.pool.connection() as conn:
            if not has_keys(conn, who.id):
                return {"key": None}
            return {"key": ask(conn, site(), who.id, REAUTH, session_of(request))}

    @r.post("/api/review/reauth/key", status_code=204)
    def reauth_key(body: ConfirmIn, request: Request, who: Staff) -> Response:
        """The key in the password's place: the same mark, as long, or the same proof of one
        gesture (`for`). 422 challenge,
        served or key (401 is a session that ended)."""
        site()
        try:
            with api.pool.connection() as conn, conn.transaction():
                check(conn, api.settings.origin, body.credential, REAUTH, session_of(request))
        except Expired as e:
            return JSONResponse({"error": unanswerable(e)}, status_code=422)
        except Refused:
            api.privileged_refused(who.id)
            return JSONResponse({"error": "key"}, status_code=422)
        api.privileged_accepted(who.id)
        return api.mark_reauthed(request, who, body.gesture)

    @r.get("/api/review/keys")
    def keys_list(who: Admin) -> dict:
        """« Vos clés d'accès » and « dernières entrées », one's own: days only. `available`:
        whether this site can have keys (rp_id)."""
        with api.pool.connection() as conn:
            return answer(conn, who)

    @r.post("/api/review/keys/options")
    def key_options(request: Request, who: Reauthed) -> dict:
        """The options of navigator.credentials.create(), after a fresh proof. 409 too_many_keys."""
        api.review_rate(who)
        rp = site()
        with api.pool.connection() as conn:
            known = ids(conn, who.id)
        if len(known) >= MAX_KEYS:
            api.fail(409, "too_many_keys")
        return {"key": options_to_json_dict(webauthn.generate_registration_options(
            rp_id=rp,
            rp_name=rp,
            # The account's id: random, says nothing of the person (section 14.6.1).
            user_id=uuid.UUID(who.id).bytes,
            user_name=who.pseudonym,
            challenge=challenges.draw(ADD, session_of(request), who.id),
            timeout=CHALLENGE_S * 1000,
            attestation=w3.AttestationConveyancePreference.NONE,
            authenticator_selection=w3.AuthenticatorSelectionCriteria(
                resident_key=w3.ResidentKeyRequirement.PREFERRED,
                user_verification=w3.UserVerificationRequirement.REQUIRED,
            ),
            exclude_credentials=known,
        ))}  # fmt: skip

    @r.post("/api/review/keys")
    def key_add(body: NewKeyIn, request: Request, who: Reauthed):
        """A key added under the name its owner gives it. From the first one on, the password
        alone neither enters nor confirms; the other sessions end. Answers as GET; 422 name,
        challenge, served or key, 409 known_key or too_many_keys."""
        site()
        name = clean_name(body.name)
        if not 1 <= len(name) <= NAME_MAX:
            api.fail(422, "name")
        try:
            challenge, framed = challenge_of(body.credential)
            if challenges.take(challenge, ADD, session_of(request)) != who.id:
                raise Expired
            if framed:
                raise Refused("framed")
            made = webauthn.verify_registration_response(
                credential=body.credential,
                expected_challenge=challenge,
                expected_rp_id=site(),
                expected_origin=api.settings.origin,
                require_user_verification=True,
            )
        except Expired as e:
            return JSONResponse({"error": unanswerable(e)}, status_code=422)
        except (Refused, *BAD):
            return JSONResponse({"error": "key"}, status_code=422)
        with api.pool.connection() as conn, conn.transaction():
            # One at a time per account: two tabs do not pass MAX_KEYS together.
            conn.execute("SELECT FROM accounts WHERE id = %s FOR UPDATE", (who.id,))
            if len(ids(conn, who.id)) >= MAX_KEYS:
                api.fail(409, "too_many_keys")
            if not conn.execute(
                "INSERT INTO account_keys (account_id, credential_id, public_key, sign_count,"
                " name, added_on) VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
                (who.id, made.credential_id, made.credential_public_key, made.sign_count, name,
                 date.today())).rowcount:  # fmt: skip
                api.fail(409, "known_key")
            api.journal(conn, who, "key_add", account=who.id, name=who.pseudonym)
            end_others(conn, who, request)
            return answer(conn, who)

    @r.post("/api/review/keys/remove")
    def key_remove(body: KeyIdIn, request: Request, who: Reauthed):
        """A key removed, after a fresh proof; the last one gone, the password alone enters
        again. The other sessions end. Answers as GET; 404 unknown_key."""
        with api.pool.connection() as conn, conn.transaction():
            # The account first, as a deletion does (it then takes the keys).
            conn.execute("SELECT FROM accounts WHERE id = %s FOR UPDATE", (who.id,))
            if not conn.execute("DELETE FROM account_keys WHERE id = %s AND account_id = %s",
                                (api.v4(body.id), who.id)).rowcount:  # fmt: skip
                api.fail(404, "unknown_key")
            api.journal(conn, who, "key_remove", account=who.id, name=who.pseudonym)
            end_others(conn, who, request)
            return answer(conn, who)
