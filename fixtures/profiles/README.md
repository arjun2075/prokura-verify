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
(TypeScript). CI runs it on every push and pull request. A fixture added here
without an expectation, or an expectation only one verifier meets, fails the
run.

All five exports are variants of `fixtures/nachweis-demo-allow.json`, so each
one is reviewable against the committed original:

| File | Change from the allow export | Expected |
| --- | --- | --- |
| `clean-allow.json` | none | `ok: true`, no codes |
| `edited-amount.json` | execution `amount` edited, hash unchanged | `HASH_MISMATCH`, `AMOUNT_DRIFT` |
| `swapped-payee.json` | execution `payee.value` edited, hash unchanged | `HASH_MISMATCH`, `PAYEE_DRIFT` |
| `unknown-id.json` | receipt id names no record | `RECORD_NOT_FOUND` |
| `tampered-decision.json` | decision reached through `refId` edited in place | `REF_HASH_MISMATCH` |

Limit, stated next to the cases: recomputing hashes catches an edited record,
not a rewritten one with a fresh hash. That case still needs the server
signature check (`verify_nachweis`), which is outside this fixture set.
`nachweis/v1` is one worked example, not the standard.
