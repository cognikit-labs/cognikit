---
"@cognikit/core": minor
---

Adds multi-modal message content. `Message.content` now accepts `string | ContentPart[]`, where a `ContentPart` is a `text`, `image`, or `file` part — previously only plain text was representable, so a vision-capable request had no way to attach an image. A new `getTextContent(message)` helper extracts just the text (concatenating `text` parts) for the common case. No other code needed to change — the outgoing request body already passes `content` through generically, and `defaultDedupKey` already handles it via `JSON.stringify`.

This covers *input* content only; streamed *generated* multi-modal output (e.g. image-generation chunks) is a separate, not-yet-supported feature — see ROADMAP.md.

### Breaking Changes

Widens `Message.content`'s type from `string` to `string | ContentPart[]` — code that assumed it was always a plain string without narrowing (e.g. calling string methods directly) will need a `typeof` check or `getTextContent()`.
