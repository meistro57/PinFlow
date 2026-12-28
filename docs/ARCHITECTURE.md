# Architecture proposal

This document records provisional design boundaries, not implemented software.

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

- UI stack and packaging, with Linux as a practical initial development target.
- MPF version and exact supported export surface.
- Controller profiles and custom MCU protocol, if necessary.
- Media controller and transport compatibility.
- Licensing and source attribution of third-party assets.

Prefer upstream extension points over maintaining a fork of MPF. Keep third-party code, examples and assets properly attributed.

## Verification strategy

Start with schema tests, deterministic virtual event scenarios, export fixtures and an actual MPF virtual-run test. Add transport and fault-injection tests before hardware. Physical prototypes require independent engineering and recorded qualification; software tests alone cannot establish safe coil-driver behavior.
