# Zeiterfassung contract v1 fixtures (synthetic)

`vectors/*.json` are **unchanged copies** of the test vectors of the standalone Zeiterfassung
(`../zeiterfassung/packages/contract/vectors/integration-v1/`, contract `1.0.0`, vectors as of
2026-12-05). Copied, never imported across the repo boundary (TASK-073). Placeholders: `"<id>"` is
any non-empty string, `"<sha256>"` is `sha256:` + 64 hex; `index.js` fills them with invented ids.

`index.js` also adds what the vectors do not cover, in the same format: `coverage: null`, revision 2
of the same `id`, `deleted: true`, a shift over midnight, `personRef` of an unknown employee, the
error envelopes `bad_request` / `rate_limited` / `internal`, and a page with schema
`zeiterfassung-zeiten/v2`.

All people (Vera Beispiel, Max Muster, Mia Muster), ids and times are invented. When the
Zeiterfassung regenerates its vectors, copy them again and review the diff.
