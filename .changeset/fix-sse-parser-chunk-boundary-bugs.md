---
"@cognikit/core": patch
---

Fixes two SSE parsing bugs, both caught by fuzzing real recorded provider bytes against randomized network chunk-boundary fragmentation:

- **Multi-byte UTF-8 characters split across a network read were corrupted.** A fresh `TextDecoder` was created per chunk instead of one persistent streaming decoder, so a character like an accented letter or emoji split across two chunks decoded into replacement characters instead of the correct text.
- **A multi-field event (e.g. Anthropic's `event:` + `data:` pair) could be split into two separate, wrongly-attributed events.** If a chunk boundary happened to land exactly on the newline between two fields of the same event, the parser prematurely dispatched an incomplete event and then dispatched a second event for the remaining field.

Both were pre-existing and are now covered by unit tests and a fuzz test suite that replays real (recorded or documentation-derived) provider SSE bytes at randomized fragmentation points.
