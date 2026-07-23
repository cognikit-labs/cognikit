---
"@cognikit/core": patch
---

Fixes two streaming pipeline issues:

- `createDedupCache` now delivers buffered chunks to a joining consumer incrementally as they arrive, instead of blocking until the whole underlying stream finishes and then delivering the remainder in one batch. This matters for any UI subscribing to an in-flight deduplicated request — it now sees live updates rather than a delayed dump.
- `debugMiddleware` now logs `finish` chunks (previously a dead, no-op branch) instead of silently doing nothing.
