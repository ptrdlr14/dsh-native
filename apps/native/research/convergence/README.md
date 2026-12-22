# Composition convergence experiment

English | [中文](README.zh.md)

Run from the built fork root. The experiment uses the existing offline example packaging path and temporary profiles. Each host owns one Cordis root and closes before the next starts. No model credentials or devices are needed.

```sh
node --expose-internals --import tsx/esm apps/native/research/convergence/audit.mjs
```

Optionally append an unused output path for JSON. See the [pre-migration observations](observed.json) and [architecture review](../../../../docs/semantic/audit/09-composition-convergence.md).

Run `pnpm run test:convergence` to include [contract checks](contracts.mjs) and current regression assertions. In the [first migration results](after-u7.json), `identity` still probes the old format, `consistency.during` is the control without a common revision, and `guardedRejected` reports the guarded result. See the [migration notes](../../../../docs/semantic/migration/unified.md) for client behavior.

The [driver](audit.mjs) compares the installed shipping composition with controlled calls through the same plan. Two items, two speeds and two insurance choices yield eight observed input and output sets. Only the read-only fixture repeats queries for comparison. The [projection](projection.mjs) puts selection, detail, field projection, manual controls, four methods, three conversions and display into one graph. Replay treats each method as a recorded pair requiring identical arguments. It enumerates 24 method declaration orders and both edge orders, checking output, detail, each input and blocking without selection. Replay makes no service calls.

Other probes use a mutable record and a throwing evaluator for isolation, controlled responses for revision and rounding boundaries, and deferred replies for cancellation and bursts. The hybrid save probe checks the same layout with the provider present, absent and replaced. Values, counts and failure behavior are observations. The script avoids pinning known defects as product requirements. It does not verify arbitrary asynchronous schedules or production consistency.
