# Meta Webhook Payload Gate — Isolated Contract Draft — 2026-12-06

## What was added

- `lib/meta-webhook-payload-gate.js`: a pure helper that classifies the outer parsed payload as invalid, a non-Page event to acknowledge without processing, or a Page payload with an entry array.
- `tests/meta-webhook-payload-gate.test.js`: four tests for invalid payloads, unsupported object types, missing entry arrays, and valid Page envelopes.

## Important integration status

This is an isolated contract/helper and its tests only. It is **not yet imported or called by `api/webhook.js`**. The production route still contains its existing inline outer-payload checks. This commit intentionally does not replace those checks because the webhook module is large and its current full source was not safely reconstructed for a narrow edit.

The helper therefore protects its own contract but does not yet prove that the production route delegates to it. A later narrowly scoped integration should replace only the existing inline block after the signature verification call, preserving response codes and behavior, then add route-level tests proving malformed/non-Page payloads cause no Supabase or Meta side effects.

## Verification

GitHub Actions run #242:
https://github.com/ebi02060808/mongol-metal-ai/actions/runs/47614630496

- Node tests: 436 passed, 0 failed.
- API/library syntax check, dependency installation/tree check, and production dependency audit passed.
- PostgreSQL privilege/RLS rehearsal was still running when this note was created; do not infer its final status from the Node job result.

## No live operations

No production Supabase, Meta Graph API, Page token, Storage, or Vercel runtime was accessed. No deployment or production configuration change was performed.
