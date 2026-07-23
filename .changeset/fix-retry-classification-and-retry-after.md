---
"@cognikit/core": minor
---

Fixes a bug where non-retryable errors (e.g. a deliberately-classified 400/401/403/404) were retried anyway, up to `maxRetries` times. `errorFromException` was discarding the `.status`/`.retryable` properties already attached to a thrown error, so the retry loop always fell back to treating it as a network error ("no status — always retry"), directly contradicting the retry module's own documented "does NOT retry 4xx errors" design.

Also adds support for the `Retry-After` header on 429/503 responses: when a server provides one, it's honored directly (capped at `RetryConfig.maxRetryAfterDelay`, default 2 minutes) instead of using jittered exponential backoff, and the retry-notice `metadata` chunk now surfaces `retryAfterMs` for observability.

### Breaking Changes

`RetryableError` gained `retryable?: boolean` and `retryAfterMs?: number`; `RetryConfig` gained `maxRetryAfterDelay?: number`; `calculateBackoff` takes a new optional third parameter. All additive, but noted since they widen public types used by custom `retryOn` predicates.
