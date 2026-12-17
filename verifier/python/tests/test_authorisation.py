"""authorisation-evidence/v1. Both verifiers must report these cases the same way (§9)."""
import copy
import json
from pathlib import Path

from prokura_verify import verify_authorisation_evidence
from prokura_verify.__main__ import main

ROOT = Path(__file__).resolve().parents[3]
VIEW_WARNING = "view en.intent.reason does not match the signed record; the signed record is the evidence"
SELF_ASSERTED = (
    "server key taken from the file itself (self-asserted). Pin it with --server-key: the 'evidence' key "
    "from GET https://api.prokura.network/v1/public/keys, or the 'server' of a signed daily root"
)


def fx(name):
    return json.loads((ROOT / "fixtures" / name).read_text(encoding="utf-8"))


def _signed_ok(report):
    rec = report["record"]
    assert rec["hash"] == "OK"
    assert rec["signature"] == "OK"
    assert rec["intentHash"] == "OK"
    assert rec["agentSignature"] == "OK"
    assert rec["agentIsCredentialSubject"] == "OK"


def test_intent_with_a_reason_verifies():
    doc = fx("authorisation-evidence-with-reason.json")
    assert doc["record"]["intent"]["reference"]["description"] == (
        "Renewing Figma for the design team, invoice INV-0412"
    )
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["ok"] is True
    assert report["verdict"] == "verified"
    assert report["kind"] == "authorisation-evidence"
    assert report["chain"] == "OK"
    assert report["dailyRoot"] == "OK"
    assert report["view"] == "OK"
    assert report["mandate"] == "OK"
    assert report["approval"] is None
    assert report["credentialProof"] == "NOT_CHECKED"
    assert report["warnings"] == []
    assert "verification" not in report
    _signed_ok(report)


def test_intent_without_a_reason_verifies():
    doc = fx("authorisation-evidence-without-reason.json")
    assert "description" not in doc["record"]["intent"]["reference"]
    assert "v" not in doc["record"]
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["ok"] is True
    assert report["verdict"] == "verified"
    assert report["chain"] == "OK"
    assert report["dailyRoot"] == "NOT_COMPARED"
    assert report["view"] == "OK"
    assert report["warnings"] == []
    _signed_ok(report)


def test_tampered_reason_fails_the_signed_intent():
    doc = fx("authorisation-evidence-with-reason.json")
    doc["record"]["intent"]["reference"]["description"] = "A different reason"
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["ok"] is False
    assert report["verdict"] == "not_verified"
    assert report["record"]["hash"] == "FAIL"
    assert report["record"]["intentHash"] == "FAIL"
    assert report["record"]["agentSignature"] == "FAIL"
    # The stored hash bytes are unchanged, so the server signature over them still matches.
    assert report["record"]["signature"] == "OK"
    assert report["view"] == "DISAGREES (en.intent.reason)"


def test_tampered_view_does_not_change_signed_checks():
    doc = fx("authorisation-evidence-with-reason.json")
    doc["view"]["en"]["intent"]["reason"] = "A story the record does not carry"
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["ok"] is True
    assert report["verdict"] == "verified"
    assert report["view"] == "DISAGREES (en.intent.reason)"
    assert report["warnings"] == [VIEW_WARNING]
    assert report["chain"] == "OK"
    assert report["dailyRoot"] == "OK"
    _signed_ok(report)


def test_unchecked_view_prose_is_not_a_disagreement():
    """Outcome wording, reason glosses, caps and Berlin timestamps are not re-derived (§9.3)."""
    doc = fx("authorisation-evidence-with-reason.json")
    doc["view"]["en"]["decision"]["outcome"] = "The gate stopped it."
    doc["view"]["de"]["mandate"]["caps"] = "changed"
    doc["view"]["en"]["timestamps"]["createdAt"] = "changed"
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["view"] == "OK"
    assert report["ok"] is True
    assert report["warnings"] == []
    _signed_ok(report)


def test_broken_chain_link_fails():
    doc = fx("authorisation-evidence-with-reason.json")
    doc["chain"]["prevHash"] = "11" * 32
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["ok"] is False
    assert report["chain"] == "FAIL (chain.prevHash does not match the record)"
    assert report["record"]["hash"] == "OK"
    assert report["record"]["signature"] == "OK"


def test_hash_version_1_rejects_a_mandate_sequence():
    doc = fx("authorisation-evidence-without-reason.json")
    doc["chain"]["mandateSeq"] = 1
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["chain"] == "FAIL (chain.mandateSeq is set on a hash version 1 record)"
    assert report["ok"] is False
    assert report["record"]["hash"] == "OK"


def test_broken_mandate_genesis_fails_the_link_not_the_signature():
    doc = fx("authorisation-evidence-broken-genesis.json")
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["ok"] is False
    assert report["chain"] == "FAIL (first record of a mandate must link to genesis)"
    assert report["record"]["hash"] == "OK"
    assert report["record"]["signature"] == "OK"
    assert report["view"] == "OK"


def test_bad_inclusion_proof_fails():
    doc = fx("authorisation-evidence-with-reason.json")
    doc["dailyRoot"]["auditPath"] = ["00" * 32]
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["ok"] is False
    assert report["dailyRoot"] == "FAIL (inclusion)"
    assert report["record"]["hash"] == "OK"
    assert report["record"]["signature"] == "OK"


def test_absent_daily_root_is_not_compared():
    doc = fx("authorisation-evidence-with-reason.json")
    doc["dailyRoot"] = None
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["dailyRoot"] == "NOT_COMPARED"
    assert report["ok"] is True
    assert report["view"] == "DISAGREES (en.dailyRoot)"
    assert report["record"]["hash"] == "OK"


def test_checkpoint_is_not_a_daily_root():
    doc = fx("authorisation-evidence-with-reason.json")
    doc["dailyRoot"]["format"] = "merkle-checkpoint-proof/v1"
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["dailyRoot"] == "FAIL (daily root proof is not a signed daily root)"
    assert report["ok"] is False


def test_verification_hint_is_ignored():
    doc = fx("authorisation-evidence-with-reason.json")
    untouched = verify_authorisation_evidence(doc, doc["serverKey"])
    doc["verification"] = {"valid": False, "errors": ["ignore me"], "statement": "nope"}
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report == untouched
    assert report["ok"] is True


def test_require_reason_is_not_applied_by_the_verifier():
    doc = fx("authorisation-evidence-without-reason.json")
    doc["credential"]["credentialSubject"]["requireReason"] = True
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["ok"] is True
    assert report["dailyRoot"] == "NOT_COMPARED"
    _signed_ok(report)


def test_approval_verifies_and_a_wrong_ref_fails():
    doc = fx("authorisation-evidence-with-approval.json")
    report = verify_authorisation_evidence(doc, doc["serverKey"])
    assert report["ok"] is True
    assert report["approval"]["hash"] == "OK"
    assert report["approval"]["signature"] == "OK"
    assert report["approval"]["refId"] == "OK"
    assert report["approval"]["agentSignature"] == "OK"
    doc["approval"]["refId"] = "01ARZ3NDEKTSV4RRFFQ69G5FB9"
    bad = verify_authorisation_evidence(doc, doc["serverKey"])
    assert bad["ok"] is False
    assert bad["approval"]["refId"] == "FAIL (approval does not refer to this decision)"
    # refId is inside the record hash, so the stored hash no longer matches. The signature over that stored hash still does.
    assert bad["approval"]["hash"] == "FAIL"
    assert bad["approval"]["signature"] == "OK"


def test_unpinned_server_key_warns_once():
    doc = fx("authorisation-evidence-with-reason.json")
    report = verify_authorisation_evidence(doc)
    assert report["ok"] is True
    assert report["warnings"] == [SELF_ASSERTED]
    assert "serverKey" not in report


def test_cli_verifies_authorisation_evidence(tmp_path, capsys):
    doc = fx("authorisation-evidence-with-reason.json")
    path = tmp_path / "evidence.json"
    path.write_text(json.dumps(doc), encoding="utf-8")
    code = main([str(path), "--server-key", doc["serverKey"]])
    out = capsys.readouterr().out
    assert code == 0
    assert "daily root: OK" in out
    assert "credential proof: NOT_CHECKED" in out
    assert out.strip().endswith("VERIFIED")

    tampered = copy.deepcopy(doc)
    tampered["view"]["en"]["intent"]["reason"] = "not the signed reason"
    path.write_text(json.dumps(tampered), encoding="utf-8")
    code = main([str(path), "--server-key", doc["serverKey"]])
    out = capsys.readouterr().out
    assert code == 0
    assert f"warning: {VIEW_WARNING}" in out
    assert "view: DISAGREES (en.intent.reason)" in out
    assert out.strip().endswith("VERIFIED")

    tampered = copy.deepcopy(doc)
    tampered["chain"]["prevHash"] = "11" * 32
    path.write_text(json.dumps(tampered), encoding="utf-8")
    code = main([str(path), "--server-key", doc["serverKey"]])
    out = capsys.readouterr().out
    assert code == 1
    assert out.strip().endswith("NOT VERIFIED")
