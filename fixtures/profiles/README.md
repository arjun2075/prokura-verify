# Profile fixtures

Each JSON file here is a `nachweis/v1` receipt-resolution case:

```json
{
  "profile": "nachweis/v1",
  "receipt_id": "...",
  "export": { "...": "a Nachweis export" },
  "expect": { "ok": false, "codes": ["HASH_MISMATCH", "AMOUNT_DRIFT"] }
}
```

`scripts/run-profile-fixtures.py` walks this directory and asserts the same
`expect` against both `resolve_receipt` (Python) and `resolveReceipt`
(TypeScript). A fixture may also carry `verify` (`serverKey` plus
`expect` of `ok`, `exportProof` and `warnings`); both `verify_nachweis` and
`verifyNachweis` must match it. CI runs the script on every push and pull
request. A fixture added here without an expectation, or an expectation only
one verifier meets, fails the run.

All eight exports are variants of `fixtures/nachweis-demo-allow.json`, so each
one is reviewable against the committed original:

| File | Change from the allow export | Expected |
| --- | --- | --- |
| `clean-allow.json` | none | `ok: true`, no codes |
| `edited-amount.json` | execution `amount` edited, hash unchanged | `HASH_MISMATCH`, `AMOUNT_DRIFT` |
| `swapped-payee.json` | execution `payee.value` edited, hash unchanged | `HASH_MISMATCH`, `PAYEE_DRIFT` |
| `unknown-id.json` | receipt id names no record | `RECORD_NOT_FOUND` |
| `tampered-decision.json` | decision reached through `refId` edited in place | `REF_HASH_MISMATCH` |
| `execution-intent-null.json` | execution `intent` set to `null` and re-hashed; `receipt_id` is the new hash | `ok: true`, no codes |
| `ref-not-decision.json` | execution copied to a second record with a fresh `id`, the named execution's `refId` pointed at the copy, re-hashed; `receipt_id` is the new hash | `UNEXPECTED_REF_KIND` |
| `proof-absent.json` | top-level `proof` removed; the credential's own proof is left in place | resolution: `ok: true`, no codes. `verify`: `exportProof: "ABSENT"`, one warning, `ok: false` |

`proof-absent.json` pins the export-proof gap. `resolve_receipt` only recomputes
records, so deleting the proof does not change its codes. `verify_nachweis`,
with the export's server key pinned, reports `exportProof: "ABSENT"` and a
warning, and `ok` is false even though every record check still passes.
`ABSENT` means the export binding is missing. It is not `OK` and not `FAIL`.
A proof that is present is unchanged. The check is the export signature only:
the credential's own proof is not verified.

Limit, stated next to the cases: recomputing hashes catches an edited record,
not a rewritten one with a fresh hash. That case still needs the server
signature check (`verify_nachweis`), which the proof-absent fixture now runs
for a missing proof. The other five fixtures still pin resolution only.
`nachweis/v1` is one worked example, not the standard.
