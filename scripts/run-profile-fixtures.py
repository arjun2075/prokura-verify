#!/usr/bin/env python3
"""Walk fixtures/profiles/ and assert each case against BOTH verifiers.

A fixture that nobody executes is a claim, not a test. Every file under
fixtures/profiles/ carries {profile, receipt_id, export, expect:{ok, codes}}.
This runner calls Python resolve_receipt and TypeScript resolveReceipt on the
same bytes and refuses to pass unless both agree with the pinned expectation.

Usage: python3 scripts/run-profile-fixtures.py [--dir fixtures/profiles]

Requires: the Python package installed (`pip install -e ./verifier/python`)
and TypeScript dev deps installed (`npm --prefix verifier/typescript ci`).
No network, no writes. Exit 0 = every case matched on both verifiers.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "verifier" / "python"))

from prokura_verify import resolve_receipt  # noqa: E402


def expectations(directory: pathlib.Path):
    files = sorted(p for p in directory.glob("*.json") if not p.name.startswith("README"))
    if not files:
        raise SystemExit(f"no fixtures found in {directory}")
    for path in files:
        case = json.loads(path.read_text(encoding="utf-8"))
        expected = case.get("expect")
        if not isinstance(expected, dict) or set(expected) != {"ok", "codes"}:
            raise SystemExit(f"{path.name}: expect must contain exactly ok and codes")
        if not isinstance(expected["ok"], bool) or not isinstance(expected["codes"], list):
            raise SystemExit(f"{path.name}: expect.ok must be bool and expect.codes a list")
        yield path, case


def typescript_results(directory: pathlib.Path):
    tsx = ROOT / "verifier" / "typescript" / "node_modules" / ".bin" / "tsx"
    if not tsx.exists():
        raise SystemExit("TypeScript deps missing: run `npm --prefix verifier/typescript ci`")
    proc = subprocess.run(
        [str(tsx), str(ROOT / "scripts" / "resolve-profile-fixtures.ts"), str(directory)],
        cwd=ROOT, capture_output=True, text=True,
    )
    if proc.returncode != 0:
        raise SystemExit(f"TypeScript runner failed:\n{proc.stdout}\n{proc.stderr}")
    rows = json.loads(proc.stdout)
    return {row["name"]: row for row in rows}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="fixtures/profiles")
    args = ap.parse_args()
    directory = (ROOT / args.dir).resolve()
    cases = list(expectations(directory))
    ts = typescript_results(directory)

    names = [path.name for path, _ in cases]
    if set(ts) != set(names):
        raise SystemExit(f"fixture sets differ: python={sorted(set(names) - set(ts))} ts={sorted(set(ts) - set(names))}")

    failures = []
    for path, case in cases:
        expected = case["expect"]
        py = resolve_receipt(case["export"], case["receipt_id"])
        actual_ts = ts[path.name]
        py_ok = {"ok": py["ok"], "codes": py["codes"]} == expected
        ts_ok = {"ok": actual_ts["ok"], "codes": actual_ts["codes"]} == expected
        status = "PASS" if py_ok and ts_ok else "FAIL"
        print(f"{status}  {path.name}: python={py['ok']}/{py['codes']} typescript={actual_ts['ok']}/{actual_ts['codes']}")
        if not py_ok:
            failures.append(f"{path.name}: python expected {expected}, got {{'ok': {py['ok']}, 'codes': {py['codes']}}}")
        if not ts_ok:
            failures.append(f"{path.name}: typescript expected {expected}, got {actual_ts}")

    if failures:
        for failure in failures:
            print("  " + failure, file=sys.stderr)
        print(f"FAILED {len(failures)} assertion(s) across both verifiers", file=sys.stderr)
        return 1
    print(f"ALL PASS — {len(cases)} profile fixtures matched on both verifiers")
    return 0


if __name__ == "__main__":
    sys.exit(main())
