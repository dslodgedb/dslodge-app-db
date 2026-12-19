# Price history: where AI plugs in later

No AI runs today. The base is ready so receipt extraction can be added without changing the database.

- `receipt_imports`: one draft per document, unique by `(supplier_code, document_hash)`. `save_receipt_import` is idempotent; `discard_receipt_import` closes a draft.
- `ai_jobs`: audit trail of any future extraction (model, status, tokens). Readable by management only. Nothing writes to it yet.
- Draft contract: the same JSON shape as `record_shop_purchase` (`supplier_code`, `purchased_on`, `external_ref`, `lines[]`). It is validated by `validateDraft` in `src/lib/priceMath.ts`, the same function the manual form uses.
- Confirming: a person always confirms through `record_shop_purchase(payload, import_id)`. An AI result is only a draft until confirmed, and only confirmed purchases enter the price series.

## Rules for the future AI step
1. Run it server-side (edge function). The key never reaches the browser or the repository.
2. Send only the receipt image/text. No resident, staff or house data.
3. Validate the output with `validateDraft` and the reconciliation (`reconcile`) before saving the draft.
4. Log each call in `ai_jobs`. Needs the owner's own provider account and key.
