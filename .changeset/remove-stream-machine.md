---
"@cognikit/core": minor
---

Removes `streamMachine` (and the `StreamMachineContext`/`StreamMachineEvent` types). It only counted chunks and tracked a lifecycle that `chatMachine` already covers, and nothing used it.

### Breaking Changes

`streamMachine`, `StreamMachineContext` and `StreamMachineEvent` are no longer exported. Use `chatMachine` for lifecycle state, or count chunks while iterating `streamChat()`.
