#!/usr/bin/env python3
"""Runnable version of docs/API_INTEGRATION_GUIDE.md (Python >= 3.9).

    pip install requests            # public endpoints only
    pip install stellar-sdk         # also needed for the authenticated steps

    python3 integration.py
    STELLAR_SECRET_KEY=S... python3 integration.py

Environment:
    CARBONLEDGER_URL    base URL, default http://localhost:3000
    STELLAR_SECRET_KEY  optional; enables the authenticated steps
    PROJECT_ID, BATCH_ID, SERIAL  optional ids to look up
"""

import json
import os
import sys

import requests

BASE_URL = os.environ.get("CARBONLEDGER_URL", "http://localhost:3000").rstrip("/")
API = f"{BASE_URL}/api/v1"


class CarbonLedgerError(Exception):
    def __init__(self, status_code: int, body):
        self.status_code = status_code
        self.body = body
        detail = body.get("message") if isinstance(body, dict) else body
        super().__init__(f"[{status_code}] {detail}")


def api_request(method: str, path: str, token: str = None, session=None, **kwargs):
    http = session or requests
    headers = kwargs.pop("headers", {})
    if token:
        headers["Authorization"] = f"Bearer {token}"
    resp = http.request(method, f"{API}{path}", headers=headers, timeout=15, **kwargs)
    try:
        body = resp.json()
    except ValueError:
        body = resp.text
    if not resp.ok:
        raise CarbonLedgerError(resp.status_code, body)
    return body


# 1. Authentication — challenge -> sign -> verify (guide section 1)
def login(secret_key: str, session: requests.Session) -> str:
    from stellar_sdk import Keypair

    keypair = Keypair.from_secret(secret_key)
    public_key = keypair.public_key
    nonce = api_request("GET", "/auth/challenge", params={"publicKey": public_key})["nonce"]
    signature = keypair.sign(f"carbonledger:{nonce}".encode()).hex()
    # The session keeps the HTTP-only refresh_token cookie for /auth/refresh.
    body = api_request(
        "POST",
        "/auth/verify",
        session=session,
        json={"publicKey": public_key, "signature": signature, "nonce": nonce},
    )
    return body["access_token"]


def refresh(session: requests.Session) -> str:
    return api_request("POST", "/auth/refresh", session=session)["access_token"]


def step(name, fn):
    try:
        result = fn()
    except Exception as exc:  # noqa: BLE001 — report and continue
        print(f"✘ {name}: {exc}")
        return None
    print(f"✔ {name}")
    if result is not None:
        print(json.dumps(result, indent=2)[:800])
    return result


def main() -> int:
    print(f"CarbonLedger API: {API}\n")

    listings = step(
        "GET /marketplace/listings",
        lambda: api_request("GET", "/marketplace/listings", params={"limit": 5}),
    )
    if listings is None:
        print("\nCannot reach the API — is the backend running and CARBONLEDGER_URL correct?")
        return 1

    if os.environ.get("PROJECT_ID"):
        step("GET /projects/:id", lambda: api_request("GET", f"/projects/{os.environ['PROJECT_ID']}"))
    if os.environ.get("BATCH_ID"):
        step("GET /credits/batch/:id", lambda: api_request("GET", f"/credits/batch/{os.environ['BATCH_ID']}"))
    if os.environ.get("SERIAL"):
        step("GET /credits/lookup/:serial", lambda: api_request("GET", f"/credits/lookup/{os.environ['SERIAL']}"))

    secret = os.environ.get("STELLAR_SECRET_KEY")
    if not secret:
        print("\n(set STELLAR_SECRET_KEY to run the authenticated steps)")
        return 0

    session = requests.Session()
    token = step("auth: challenge -> verify", lambda: login(secret, session))
    if token:
        step("POST /auth/refresh", lambda: refresh(session) and "ok")
        step(
            "GET /retirements (authenticated)",
            lambda: api_request("GET", "/retirements", token=token, params={"limit": 5}),
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
