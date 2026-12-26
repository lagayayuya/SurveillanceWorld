"""A passkey made of code, for the API tests: an ES256 key that answers creation and request
options as a browser and its authenticator would (WebAuthn Level 3, sections 5.8.1, 6.1 and
6.5), each part of the answer changeable to make a bad one. web/bench/smoke-keys.mjs does the
same with Chromium's own virtual authenticator."""

from __future__ import annotations

import hashlib
import json
import secrets
import struct

import cbor2
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url

UP, UV, AT = 0x01, 0x04, 0x40  # present, verified, a new credential's data follows


class Passkey:
    def __init__(self, origin: str, rp_id: str, *, counter: int | None = None) -> None:
        self.origin, self.rp_id, self.counter = origin, rp_id, counter
        self.id = secrets.token_bytes(20)
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.handle: bytes | None = None

    def client_data(self, kind: str, challenge: str, *, origin: str | None = None,
                    framed: bool = False) -> bytes:  # fmt: skip
        said = {"type": kind, "challenge": challenge, "origin": origin or self.origin}
        return json.dumps(said | {"crossOrigin": framed}).encode()

    def data(self, flags: int, rp_id: str | None = None) -> bytes:
        if self.counter is not None:
            self.counter += 1
        return (hashlib.sha256((rp_id or self.rp_id).encode()).digest()
                + struct.pack(">BI", flags, self.counter or 0))  # fmt: skip

    def create(self, options: dict, *, verified: bool = True, rp_id: str | None = None,
               **client) -> dict:  # fmt: skip
        self.handle = base64url_to_bytes(options["user"]["id"])
        n = self.key.public_key().public_numbers()
        cose = cbor2.dumps({1: 2, 3: -7, -1: 1, -2: n.x.to_bytes(32), -3: n.y.to_bytes(32)})
        data = (self.data(UP | AT | (UV if verified else 0), rp_id) + bytes(16)
                + struct.pack(">H", len(self.id)) + self.id + cose)  # fmt: skip
        return self.answer({
            "clientDataJSON": self.client_data("webauthn.create", options["challenge"], **client),
            "attestationObject": cbor2.dumps({"fmt": "none", "attStmt": {}, "authData": data}),
        })  # fmt: skip

    def get(self, options: dict, *, verified: bool = True, rp_id: str | None = None,
            handle: bytes | None = None, **client) -> dict:  # fmt: skip
        data = self.data(UP | (UV if verified else 0), rp_id)
        said = self.client_data("webauthn.get", options["challenge"], **client)
        signature = self.key.sign(data + hashlib.sha256(said).digest(), ec.ECDSA(hashes.SHA256()))
        return self.answer({"clientDataJSON": said, "authenticatorData": data,
                            "signature": signature,
                            "userHandle": handle or self.handle or b""})  # fmt: skip

    def answer(self, response: dict) -> dict:
        me = bytes_to_base64url(self.id)
        sent = {k: bytes_to_base64url(v) for k, v in response.items() if v}
        return {"id": me, "rawId": me, "type": "public-key", "response": sent}
