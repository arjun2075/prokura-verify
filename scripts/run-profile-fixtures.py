#!/usr/bin/env python3
"""Walk fixtures/profiles/ and assert each case against BOTH verifiers.

A fixture that nobody executes is a claim, not a test. Every file under
fixtures/profiles/ carries {profile, receipt_id, export, expect:{ok, codes}}.
This runner calls Python resolve_receipt and TypeScript resolveReceipt on the
same bytes and refuses to pass unless both agree with the pinned expectation.
A fixture may also carry verify:{serverKey, expect:{ok, exportProof, warnings}};
both verify_nachweis and verifyNachweis must match that too.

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

from prokura_verify import resolve_receipt, verify_nachweis  # noqa: E402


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
        verify = case.get("verify")
        if verify is not None:
            if not isinstance(verify, dict) or set(verify) != {"serverKey", "expect"}:
                raise SystemExit(f"{path.name}: verify must contain exactly serverKey and expect")
            vex = verify["expect"]
            if not isinstance(vex, dict) or set(vex) != {"ok", "exportProof", "warnings"}:
                raise SystemExit(f"{path.name}: verify.expect must contain exactly ok, exportProof and warnings")
            if not isinstance(vex["ok"], bool) or not isinstance(vex["exportProof"], str) or not isinstance(vex["warnings"], list):
                raise SystemExit(f"{path.name}: verify.expect fields have the wrong types")
            if not isinstance(verify["serverKey"], str) or not verify["serverKey"]:
                raise SystemExit(f"{path.name}: verify.serverKey must be a non-empty string")
        yield path, case


def verify_view(report):
    return {"ok": report["ok"], "exportProof": report.get("exportProof"), "warnings": report["warnings"]}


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
        py_v = ts_v = None
        py_v_ok = ts_v_ok = True
        if "verify" in case:
            spec = case["verify"]["expect"]
            py_v = verify_view(verify_nachweis(case["export"], case["verify"]["serverKey"]))
            ts_v = actual_ts.get("verify")
            py_v_ok = py_v == spec
            ts_v_ok = ts_v == spec
        status = "PASS" if py_ok and ts_ok and py_v_ok and ts_v_ok else "FAIL"
        line = f"{status}  {path.name}: python={py['ok']}/{py['codes']} typescript={actual_ts['ok']}/{actual_ts['codes']}"
        if py_v is not None:
            line += f" verify.python={py_v['exportProof']}/{py_v['ok']} verify.typescript={None if ts_v is None else ts_v.get('exportProof')}/{None if ts_v is None else ts_v.get('ok')}"
        print(line)
        if not py_ok:
            failures.append(f"{path.name}: python expected {expected}, got {{'ok': {py['ok']}, 'codes': {py['codes']}}}")
        if not ts_ok:
            failures.append(f"{path.name}: typescript expected {expected}, got {actual_ts}")
        if not py_v_ok:
            failures.append(f"{path.name}: python verify expected {case['verify']['expect']}, got {py_v}")
        if not ts_v_ok:
            failures.append(f"{path.name}: typescript verify expected {case['verify']['expect']}, got {ts_v}")

    if failures:
        for failure in failures:
            print("  " + failure, file=sys.stderr)
        print(f"FAILED {len(failures)} assertion(s) across both verifiers", file=sys.stderr)
        return 1
    print(f"ALL PASS — {len(cases)} profile fixtures matched on both verifiers")
    return 0


if __name__ == "__main__":
    sys.exit(main())
