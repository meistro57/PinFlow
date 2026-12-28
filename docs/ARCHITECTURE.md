# Architecture proposal

This document records provisional design boundaries. Mission 001 implements a thin slice of the first five layers:

| Layer | Code |
| --- | --- |
| Studio UI | `index.html`, `js/app.js`, `js/draw-svg.js` |
| Project domain, validator | `js/domain/machine.js` |
| Virtual bench | `js/domain/bench.js` |
| MPF adapter (export only) | `js/mpf/export.js` |

The domain modules never import the UI or MPF code.

## Layers

| Layer | Responsibility |
| --- | --- |
| Studio UI | Project layout, graph editing, validation messages and timeline |
| Project domain | Versioned serializable machine/device/game definitions; stable IDs |
| Validator and compiler | Structural and semantic validation; supported graph-to-MPF mappings; diagnostic output |
| Virtual bench | Deterministic simulated events and state, test fixtures and replay |
| MPF adapter | Pinned-version export, optional supervised runtime and event bridge |
| Media adapter | Mapped events and asset references; evaluate MPF-MC/GMC compatibility |
| Hardware boundary | Qualified local adapter and independent physical safety controls |

The studio is an authoring environment. MPF remains the target runtime for integrated pinball rules. The independent simulation may model supported behavior but must not claim equivalence without comparison against MPF tests.

## Project model (proposed)

A project should hold a schema version, stable device IDs, dimensions and placements, hardware mappings, graph definitions, media references, and test scenarios. Credentials and live machine arming state do not belong in portable projects. Generated MPF files should be inspectable and reproducible, with diagnostics for unsupported constructs.

## Execution modes

- **Design/simulation (default):** no physical output path.
- **Monitor:** read-only physical/runtime observations where supported.
- **Qualified run:** explicit local arming; only validated mappings; local device safety logic independently enforces output limits and fail-off behavior.

No simulation action automatically becomes a real coil actuation. Reset, crash, loss of communications, malformed commands, and watchdog expiration must result in a safe state on qualified hardware. A local disconnect or emergency stop must not depend on the studio being responsive.

## Decisions still open

- Desktop packaging, if wanted.
- Controller profiles and custom MCU protocol, if necessary.
- Media controller and transport compatibility.
- Licensing and source attribution of third-party assets.

Prefer upstream extension points over maintaining a fork of MPF. Keep third-party code, examples and assets properly attributed.

## Decisions made

- **UI: plain ES modules and SVG on FlowCore, with no build step.** It matches the other Flow apps, runs from a static server or GitHub Pages, and has no packages to keep current.
- **MPF 0.81.0**, pinned in `requirements.txt`. The export surface is listed in [PROJECT-FORMAT.md](PROJECT-FORMAT.md).

## Verification strategy

Start with schema tests, deterministic virtual event scenarios, export fixtures and an actual MPF virtual-run test. Add transport and fault-injection tests before hardware. Physical prototypes require independent engineering and recorded qualification; software tests alone cannot establish safe coil-driver behavior.
