---
name: register-serial-connection
description: "Trigger: new serial device, serial connection, device profile, provisional factor. Register serial connections via versioned profiles and validate them."
license: Apache-2.0
metadata:
  author: "dfigueras"
  version: "1.0"
---

## Activation Contract

Load when adding a serial instrument/protocol, creating or bumping `profiles/*.json`, or changing frame decoding, scale factors, or `serial_traceability` identity fields in `NDT_Frontend`.

## Hard Rules

- Never invent prefixes or factors. Required handoff before writing a profile: raw bytes in `serial-service/fixtures/<device>.bin` (complete frames, no text conversion or timestamps), serial parameters (COM, baud, data/stop bits, parity, flow control, terminator), and a frame → displayed-value table with unit, mode/range and validation acta ID (or explicit `PROVISIONAL-*` decision). Without the indicated value and acta, ask the human; never derive a factor from bytes alone.
- Every `metrology.default` and `frame_profiles` entry needs `scale_factor_validation_id` (>= 6 chars). Without signed acta, use `PROVISIONAL-*` + `scale_factor_provisional: true`; never `false` with a `PROVISIONAL-*` ID.
- Add one new `serial-service/profiles/<profile_id>.v<N>.json` from `assets/device-profile.template.json`. Never edit a published profile; bump version to change factors or promote actas.
- Keep the engine fixed: no hardcoded prefixes, factors or torque rules in `config.ts`, `parser.ts`, `normalizer.ts`, `index.ts`, `ws-server.ts`. Activate with `DEVICE_PROFILE=<id>@<version>` in `.env`.
- WS contract stays additive (`schema_version`, `device_id`, `profile_id`, `profile_version`, `codec_id`) and identity persists in `raw_payload.serial_traceability`. No DB migration or backend catalog.
- Frontend stays metrology-dumb: torque conversion in `src/lib/torqueUnits.ts`; new grids from backend `procedure_schemas`.
- Use `npm` in `serial-service`, `pnpm` in `NDT_Frontend`. Do not run `deploy-windows.ps1`, migrations, seeders, commits or pushes; human owns deployment and delivery.

## Decision Gates

| Situation                         | Action                                                                                                                           |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `delimited_ascii` + `torque_grid` | Profile + fixture + `profile:validate --report`; no engine/frontend edits                                                        |
| Different framing                 | Add `FrameCodec` in `src/engine/codecs/`, register in `createFrameCodec` + `SUPPORTED_CODEC_TYPES`, add codec tests              |
| Non-torque measurand              | Add `SerialReadingAdapter` in `src/lib/serialReadingPolicy.ts` + `SUPPORTED_TARGET_ADAPTERS`; unknown adapters reject explicitly |
| Factor promotion                  | New `.v<N+1>.json` with signed ID and `provisional: false`; never rewrite history                                                |

## Execution Steps

1. Capture bytes, write acta, add fixture, declare profile from template.
2. In `serial-service`: `npm run profile:validate -- --report`, `npm test`, `npm run build`. The CLI replays fixtures, regenerates `docs/protocol-registry.md` and exits non-zero on invalid frames or undeclared prefixes; select a clean byte-exact segment of the capture if needed.
3. For codec/prefix changes, add tests for fragmentation, consecutive frames, invalid prefix, non-numeric payload, residual bytes, stale partial and overflow.
4. Smoke locally with `npm run sim` (`DEVICE_PROFILE`, `WS_AUTH_TOKEN`, `ALLOWED_ORIGINS=http://localhost:3000`); drive `Simular Imprimir` in the running frontend/backend and verify `raw_payload.serial_traceability`.
5. In `NDT_Frontend`: `pnpm test`, `pnpm run lint`, `pnpm exec tsc --noEmit`. Report the human-owned `-DeviceProfile` deploy command.

## Output Contract

Return profile path/version, fixture path, validation IDs and provisional status, registry changes, verification commands/results, and the deploy command for the human.

## References

- `../../../serial-service/docs/serial-profiles.md` — ordered runbook.
- `../../../serial-service/docs/protocol-registry.md` — generated frame registry.
- `../../../serial-service/src/engine/validateProfile.ts` — `DeviceProfile` contract.
- `../../../src/lib/serialReadingPolicy.ts` — target adapters.
