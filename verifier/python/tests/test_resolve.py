"""§8: resolving a VAR/1 receipt_id against a Nachweis export.

The same cases, with the same expected codes, are in verifier/typescript/test/resolve.test.ts.
"""
import copy
import json
import pathlib

import pytest

from prokura_verify import intent_hash, record_hash, resolve_receipt, verify_nachweis

FIX = pathlib.Path(__file__).resolve().parents[3] / "fixtures"
SERVER = "did:key:z6MksY9Gi8N1cbigCxWyR53eLdiTUUTaxq2A1c6mZe5Lea4L"
# The execution record of the public allow demo, as quoted on ACP issue #329.
RID = "3cbb6b2c1031230eb49f3f7169812d2cc9ffd9123ec140287739334bb4136e6b"


def allow():
    return json.loads((FIX / "nachweis-demo-allow.json").read_text(encoding="utf-8"))


def execution(d):
    return next(r for r in d["records"] if r["hash"] == RID)


def decision(d):
    ref = execution(d)["refId"]
    return next(r for r in d["records"] if r["id"] == ref)


def test_clean_allow():
    r = resolve_receipt(allow(), RID)
    assert r["ok"] is True and r["codes"] == []
    assert r["record"] == {"id": "01M8C9B7AAHJBZ2CQJ2F708YGN", "kind": "execution", "hash": "MATCH"}
    assert r["decision"] == {"id": "01M8C9B5F57A16FPSDZP8G8M31", "kind": "pay", "decision": "allow",
                             "reasons": ["OK"], "hash": "MATCH"}
    assert r["reached"] == [{"id": "01M8C9B5F57A16FPSDZP8G8M31", "kind": "pay", "hash": "MATCH"}]
    assert r["intent"] == "MATCH" and r["drift"] == []


def test_bare_record_array():
    assert resolve_receipt(allow()["records"], RID)["ok"] is True


def test_edited_amount():
    d = allow()
    execution(d)["amount"] = "12.01"
    assert resolve_receipt(d, RID)["codes"] == ["HASH_MISMATCH", "AMOUNT_DRIFT"]


def test_swapped_payee():
    d = allow()
    execution(d)["payee"]["value"] = "NL00EVIL0000000000"
    assert resolve_receipt(d, RID)["codes"] == ["HASH_MISMATCH", "PAYEE_DRIFT"]


def test_unknown_id():
    assert resolve_receipt(allow(), "0" * 64)["codes"] == ["RECORD_NOT_FOUND"]


def test_tampered_decision():
    """The case raised on ACP #329: the decision reached through refId is edited in place."""
    d = allow()
    dec = decision(d)
    dec["decision"], dec["reasons"] = "deny", ["OVER_LIMIT"]
    r = resolve_receipt(d, RID)
    assert r["ok"] is False
    assert r["codes"] == ["REF_HASH_MISMATCH"]
    assert r["decision"]["hash"] == "MISMATCH" and r["decision"]["decision"] == "deny"
    assert r["reached"][0]["hash"] == "MISMATCH"
    assert not verify_nachweis(d, SERVER)["ok"]


def test_tampered_decision_intent():
    d = allow()
    decision(d)["intent"]["amount"] = "999.00"
    assert resolve_receipt(d, RID)["codes"] == ["REF_HASH_MISMATCH", "INTENT_HASH_MISMATCH"]


def test_intent_hash_is_derived_not_compared():
    """decision.intent edited, decision re-hashed, both stored intentHash strings left equal."""
    d = allow()
    dec = decision(d)
    dec["intent"]["reference"] = {"note": "edited"}
    dec["hash"] = record_hash(dec)
    assert dec["intentHash"] == execution(d)["intentHash"] != intent_hash(dec["intent"])
    r = resolve_receipt(d, RID)
    assert r["codes"] == ["INTENT_HASH_MISMATCH"] and r["intent"] == "MISMATCH"
    assert r["drift"] == []  # drift is not judged against an intent that did not match


def test_rehashed_forgery_needs_the_signature_check():
    """Recomputation alone cannot catch a record rewritten together with its own hash.
    The server signature can: verify_nachweis with the pinned key rejects it."""
    d = allow()
    dec = decision(d)
    dec["decision"], dec["reasons"] = "deny", ["OVER_LIMIT"]
    dec["hash"] = record_hash(dec)
    r = resolve_receipt(d, RID)
    assert r["ok"] is True and r["decision"]["decision"] == "deny"
    assert not verify_nachweis(d, SERVER)["ok"]


def test_drift_layer_can_be_switched_off():
    d = allow()
    execution(d)["amount"] = "12.01"
    r = resolve_receipt(d, RID, drift=False)
    assert r["codes"] == ["HASH_MISMATCH"] and r["drift"] == "NOT_CHECKED"


def test_ref_missing():
    d = allow()
    d["records"] = [r for r in d["records"] if r["id"] != execution(d)["refId"]]
    assert resolve_receipt(d, RID)["codes"] == ["REF_MISSING"]


def test_duplicate_decision_id_is_ambiguous():
    d = allow()
    forged = copy.deepcopy(decision(d))
    forged["decision"] = "deny"
    forged["hash"] = record_hash(forged)
    d["records"].insert(0, forged)
    assert resolve_receipt(d, RID)["codes"] == ["AMBIGUOUS_REF"]


def test_duplicate_receipt_id_is_ambiguous():
    d = allow()
    d["records"].append(copy.deepcopy(execution(d)))
    assert resolve_receipt(d, RID)["codes"] == ["AMBIGUOUS_RECORD"]


def test_further_refs_are_recomputed_or_external():
    d = allow()
    dec = decision(d)
    check = next(r for r in d["records"] if r["kind"] == "check" and r["decision"] == "allow")
    dec["refId"] = check["id"]
    dec["hash"] = record_hash(dec)
    r = resolve_receipt(d, RID)
    assert [x["hash"] for x in r["reached"]] == ["MATCH", "MATCH"] and r["ok"] is True
    check["reasons"] = ["EDITED"]
    assert resolve_receipt(d, RID)["codes"] == ["REF_HASH_MISMATCH"]
    dec["refId"] = "01NOTINTHISEXPORT0000000000"
    dec["hash"] = record_hash(dec)
    r = resolve_receipt(d, RID)
    assert r["reached"][-1] == {"id": "01NOTINTHISEXPORT0000000000", "kind": None, "hash": "EXTERNAL"} and r["ok"]


def test_id_of_a_decision_record():
    d = allow()
    r = resolve_receipt(d, decision(d)["hash"])
    assert r["codes"] == ["UNEXPECTED_KIND", "REF_MISSING"]


@pytest.mark.parametrize("doc,rid,code", [
    ({"records": []}, RID, "NO_RECORDS"),
    (None, RID, "NO_RECORDS"),
    ("allow", "ABC", "INVALID_RECEIPT_ID"),
    ("allow", RID.upper(), "INVALID_RECEIPT_ID"),
    ("allow", None, "INVALID_RECEIPT_ID"),
])
def test_input_refusals(doc, rid, code):
    assert resolve_receipt(allow() if doc == "allow" else doc, rid)["codes"] == [code]


@pytest.mark.parametrize("rid", [RID + "\n", RID + "\r\n"])
def test_receipt_id_trailing_newline_is_invalid(rid):
    # §8: the id is exactly 64 hex characters. Python re `$` matches before a
    # trailing newline, so `RID + "\n"` used to slip past the gate and come back
    # as RECORD_NOT_FOUND while the TypeScript port refuses it — the ports must
    # agree (SEP #329 / prokura-verify#17).
    assert resolve_receipt(allow(), rid)["codes"] == ["INVALID_RECEIPT_ID"]


# --- Issue #17 follow-ups: "intent": null (§8.3) and a refId that is not a decision (§8.2) ---

EVENT_KINDS = ["approval", "rejection", "execution", "rail_status", "revocation", "delegation", "expiry"]


def profile(name):
    return json.loads((FIX / "profiles" / name).read_text(encoding="utf-8"))


def test_execution_intent_null_is_absent():
    """§2: null is the absence form, so an execution with "intent": null carries no own intent copy."""
    f = profile("execution-intent-null.json")
    ex = next(r for r in f["export"]["records"] if r["hash"] == f["receipt_id"])
    assert "intent" in ex and ex["intent"] is None
    assert ex["intentHash"] == decision(allow())["intentHash"]
    r = resolve_receipt(f["export"], f["receipt_id"])
    assert r["ok"] is True and r["codes"] == []
    assert r["intent"] == "MATCH" and r["drift"] == []
    assert r["record"]["hash"] == "MATCH"


def test_execution_without_intent_key_is_absent_too():
    d = allow()
    ex = execution(d)
    del ex["intent"]
    ex["hash"] = record_hash(ex)
    r = resolve_receipt(d, ex["hash"])
    assert r["ok"] is True and r["intent"] == "MATCH"


def test_execution_intent_null_still_checks_the_stored_intent_hashes():
    """Treating null as absent does not skip the execution's stored intentHash."""
    f = profile("execution-intent-null.json")
    ex = next(r for r in f["export"]["records"] if r["hash"] == f["receipt_id"])
    ex["intentHash"] = "sha256:" + "0" * 64
    ex["hash"] = record_hash(ex)
    r = resolve_receipt(f["export"], ex["hash"])
    assert r["codes"] == ["INTENT_HASH_MISMATCH"] and r["intent"] == "MISMATCH"


@pytest.mark.parametrize("bad", ["edited", [], 1])
def test_execution_intent_that_is_not_an_object_or_null_still_mismatches(bad):
    d = allow()
    ex = execution(d)
    ex["intent"] = copy.deepcopy(ex["intent"])
    ex["intent"]["amount"] = "999.00"
    if bad != "edited":
        ex["intent"] = bad
    ex["hash"] = record_hash(ex)
    assert resolve_receipt(d, ex["hash"])["codes"] == ["INTENT_HASH_MISMATCH"]


def test_check_record_is_a_decision():
    d = allow()
    check = next(r for r in d["records"] if r["kind"] == "check" and r["decision"] == "allow")
    ex = execution(d)
    ex["refId"] = check["id"]
    ex["hash"] = record_hash(ex)
    assert "UNEXPECTED_REF_KIND" not in resolve_receipt(d, ex["hash"])["codes"]


def test_ref_to_a_copy_of_the_execution_is_unexpected_ref_kind():
    """EslaM-X's probe on #17: this used to resolve ok with decision.kind "execution"."""
    f = profile("ref-not-decision.json")
    r = resolve_receipt(f["export"], f["receipt_id"])
    assert r["ok"] is False and r["codes"] == ["UNEXPECTED_REF_KIND"]
    assert r["decision"]["kind"] == "execution"
    assert r["record"]["hash"] == "MATCH" and r["reached"][0]["hash"] == "MATCH"


@pytest.mark.parametrize("kind", EVENT_KINDS)
def test_ref_to_an_event_kind_is_unexpected_ref_kind(kind):
    d = allow()
    dec = decision(d)
    target = copy.deepcopy(dec)
    target["id"] = "01M8C9B7ZZTARGETNOTDECISION"
    target["kind"] = kind
    target["hash"] = record_hash(target)
    d["records"].append(target)
    ex = execution(d)
    ex["refId"] = target["id"]
    ex["hash"] = record_hash(ex)
    r = resolve_receipt(d, ex["hash"])
    assert r["ok"] is False and r["codes"] == ["UNEXPECTED_REF_KIND"]


def test_unexpected_ref_kind_comes_before_ref_hash_mismatch():
    d = allow()
    target = copy.deepcopy(execution(d))
    target["id"] = "01M8C9B7ZZCOPYOFEXECUTION0"
    target["hash"] = record_hash(target)
    target["railStatus"] = "edited"
    d["records"].append(target)
    ex = execution(d)
    ex["refId"] = target["id"]
    ex["hash"] = record_hash(ex)
    assert resolve_receipt(d, ex["hash"])["codes"] == ["UNEXPECTED_REF_KIND", "REF_HASH_MISMATCH"]


def test_later_refs_are_not_checked_for_kind():
    """§8.2 checks the record the execution's refId names; further refs are only recomputed."""
    d = allow()
    dec = decision(d)
    later = copy.deepcopy(execution(d))
    later["id"] = "01M8C9B7ZZLATEREVENTRECORD0"
    later["refId"] = None
    later["hash"] = record_hash(later)
    d["records"].append(later)
    dec["refId"] = later["id"]
    dec["hash"] = record_hash(dec)
    r = resolve_receipt(d, RID)
    assert r["ok"] is True and r["codes"] == []
    assert [x["kind"] for x in r["reached"]] == ["pay", "execution"]
