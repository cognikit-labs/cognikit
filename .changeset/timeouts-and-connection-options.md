---
"@cognikit/core": minor
---

Production hardening for real backends, verified end to end against a reference backend over HTTP.

- **`timeout` option** (default 60000 ms): the longest silence allowed from the backend — while waiting for the response and between bytes. Before any output the request is retried; once retries are exhausted the stream ends with `code: 'TIMEOUT'`. After output it ends with `STREAM_INTERRUPTED`. Keep-alive comments from the backend reset the timer, and time spent by your code handling a chunk doesn't count. `0` disables it. `DEFAULT_TIMEOUT` is exported.
- **Stop works during retry waits.** Aborting while waiting to retry (for example after `Retry-After: 120`) now ends the request immediately instead of after the wait.
- **Aborting mid-stream reports `ABORTED`**, instead of `STREAM_INTERRUPTED`.
- **`fetch` option** to use a custom `fetch` implementation (SSR, auth wrappers, tests).
- **`credentials` option** passed to `fetch`, e.g. `'include'` for cookie auth with a backend on another origin.
- **No synthetic `finish` after an error.** A stream whose backend sends an `error` chunk and closes now ends with that error, instead of an extra `finish: 'stop'`.
