#!/usr/bin/env python3
"""Independently verify a CarbonLedger retirement certificate against its on-chain CID.

No IPFS node, no third-party packages, and no CarbonLedger backend are needed.
The script recomputes the IPFS CID of a certificate file exactly as Pinata's
``pinFileToIPFS`` (the endpoint the backend uses) does with its defaults, then
compares it with the CID recorded on-chain in ``RetirementCertificate.certificate_cid``.

Supported on-chain values:

* CIDv0 (``Qm...``)          - certificates pinned via Pinata (current behaviour)
* CIDv1 base32 (``bafy...``) - same content, CIDv1 encoding of a dag-pb node
* 64-char hex SHA-256        - legacy records created before IPFS pinning (#101)

Only single-block files (< 256 KiB, the default IPFS chunk size) are supported.
Retirement certificates are a few KiB of JSON, so this always applies; for a
larger file use ``ipfs add --only-hash`` instead.

Usage:
    python3 scripts/verify_certificate_cid.py <certificate.json> <on-chain-cid>
    python3 scripts/verify_certificate_cid.py <certificate.json>   # print CIDs only

Exit code: 0 on match, 1 on mismatch, 2 on usage error.
"""

from __future__ import annotations

import base64
import hashlib
import sys

CHUNK_SIZE = 256 * 1024
B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def _varint(n: int) -> bytes:
    out = bytearray()
    while True:
        byte = n & 0x7F
        n >>= 7
        if n:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            return bytes(out)


def _b58encode(data: bytes) -> str:
    num = int.from_bytes(data, "big")
    encoded = ""
    while num:
        num, rem = divmod(num, 58)
        encoded = B58_ALPHABET[rem] + encoded
    pad = len(data) - len(data.lstrip(b"\x00"))
    return "1" * pad + encoded


def dag_pb_file_node(content: bytes) -> bytes:
    """Encode content as a single UnixFS file leaf in a dag-pb PBNode."""
    if len(content) > CHUNK_SIZE:
        raise ValueError(
            f"file is {len(content)} bytes; only single-block files (<= {CHUNK_SIZE}) "
            "are supported. Use `ipfs add --only-hash -Q <file>` instead."
        )
    # UnixFS Data message: Type=File(2), Data=content, filesize=len(content)
    unixfs = b"\x08\x02"
    if content:
        unixfs += b"\x12" + _varint(len(content)) + content
    unixfs += b"\x18" + _varint(len(content))
    # PBNode: field 1 (Data), no Links
    return b"\x0a" + _varint(len(unixfs)) + unixfs


def compute_cids(content: bytes) -> dict[str, str]:
    node_digest = hashlib.sha256(dag_pb_file_node(content)).digest()
    multihash = b"\x12\x20" + node_digest  # sha2-256, 32 bytes
    cid_v1 = b"\x01\x70" + multihash  # CIDv1, dag-pb codec
    return {
        "cidv0": _b58encode(multihash),
        "cidv1": "b" + base64.b32encode(cid_v1).decode().lower().rstrip("="),
        "sha256": hashlib.sha256(content).hexdigest(),
    }


def matches(on_chain: str, cids: dict[str, str]) -> tuple[bool, str]:
    value = on_chain.strip()
    if value.startswith("Qm"):
        return value == cids["cidv0"], "cidv0"
    if value.startswith("b"):
        return value.lower() == cids["cidv1"], "cidv1"
    if len(value) == 64 and all(c in "0123456789abcdefABCDEF" for c in value):
        return value.lower() == cids["sha256"], "sha256"
    return False, "unrecognised"


def main(argv: list[str]) -> int:
    if len(argv) not in (2, 3):
        print(__doc__.split("Usage:")[1].split("Exit code")[0].rstrip(), file=sys.stderr)
        return 2

    with open(argv[1], "rb") as fh:
        content = fh.read()

    try:
        cids = compute_cids(content)
    except ValueError as err:
        print(f"error: {err}", file=sys.stderr)
        return 2

    print(f"file:        {argv[1]} ({len(content)} bytes)")
    print(f"CIDv0:       {cids['cidv0']}")
    print(f"CIDv1:       {cids['cidv1']}")
    print(f"SHA-256:     {cids['sha256']}")

    if len(argv) == 2:
        return 0

    ok, kind = matches(argv[2], cids)
    print(f"on-chain:    {argv[2].strip()} ({kind})")
    print("RESULT:      MATCH - file is the certificate recorded on-chain" if ok
          else "RESULT:      MISMATCH - file is NOT the certificate recorded on-chain")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
