#!/usr/bin/env python3
"""Assert Python and TypeScript authorisation-evidence reports are identical.

Usage: python3 scripts/check-authorisation-reports.py

Requires the Python package importable and verifier/typescript dependencies installed.
"""
from __future__ import annotations

import copy
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "verifier" / "python"))

from prokura_verify import verify_authorisation_evidence  # noqa: E402


def load(name: str):
    return json.loads((ROOT / "fixtures" / name).read_text(encoding="utf-8"))


def typescript(doc, server_key, pinned: bool):
    tsx = ROOT / "verifier" / "typescript" / "node_modules" / ".bin" / "tsx"
    if not tsx.exists():
        raise SystemExit("TypeScript deps missing: run `npm --prefix verifier/typescript ci`")
    msg = {"doc": doc}
    if pinned:
        msg["serverKey"] = server_key
    proc = subprocess.run(
        [str(tsx), str(ROOT / "scripts" / "verify-authorisation-stdin.ts")],
        input=json.dumps(msg),
        text=True,
        capture_output=True,
        cwd=ROOT,
    )
    if proc.returncode != 0:
        raise SystemExit(f"TypeScript verifier failed:\n{proc.stdout}\n{proc.stderr}")
    return json.loads(proc.stdout)


def check(label: str, doc, server_key, pinned: bool = True) -> None:
    py = json.loads(json.dumps(verify_authorisation_evidence(doc, server_key if pinned else None)))
    js = typescript(doc, server_key, pinned)
    if py != js:
        raise SystemExit(f"{label}: reports differ\npython={json.dumps(py, indent=2)}\ntypescript={json.dumps(js, indent=2)}")
    print(f"ok {label}")


def main() -> int:
    with_reason = load("authorisation-evidence-with-reason.json")
    without = load("authorisation-evidence-without-reason.json")
    approval = load("authorisation-evidence-with-approval.json")
    genesis = load("authorisation-evidence-broken-genesis.json")
    key = with_reason["serverKey"]

    check("with reason", with_reason, key)
    check("without reason", without, without["serverKey"])
    check("with approval", approval, approval["serverKey"])
    check("broken genesis", genesis, genesis["serverKey"])
    check("unpinned", with_reason, None, pinned=False)

    tampered = copy.deepcopy(with_reason)
    tampered["record"]["intent"]["reference"]["description"] = "A different reason"
    check("tampered reason", tampered, key)

    viewed = copy.deepcopy(with_reason)
    viewed["view"]["en"]["intent"]["reason"] = "A story the record does not carry"
    check("tampered view", viewed, key)

    prose = copy.deepcopy(with_reason)
    prose["view"]["en"]["decision"]["outcome"] = "The gate stopped it."
    check("unchecked view prose", prose, key)

    chain = copy.deepcopy(with_reason)
    chain["chain"]["prevHash"] = "11" * 32
    check("broken chain", chain, key)

    proof = copy.deepcopy(with_reason)
    proof["dailyRoot"]["auditPath"] = ["00" * 32]
    check("bad inclusion", proof, key)

    hinted = copy.deepcopy(with_reason)
    hinted["verification"] = {"valid": False, "errors": ["ignore me"], "statement": "nope"}
    check("ignored hint", hinted, key)

    missing_root = copy.deepcopy(with_reason)
    missing_root["dailyRoot"] = None
    check("null daily root", missing_root, key)

    required = copy.deepcopy(without)
    required["credential"]["credentialSubject"]["requireReason"] = True
    check("requireReason not applied", required, without["serverKey"])

    ref = copy.deepcopy(approval)
    ref["approval"]["refId"] = "01ARZ3NDEKTSV4RRFFQ69G5FB9"
    check("bad approval ref", ref, approval["serverKey"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
