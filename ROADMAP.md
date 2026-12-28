# PinFlow roadmap

Status: **pre-alpha**. Version numbers are proposed milestone targets, not releases or delivery promises. Complete a milestone only when its acceptance criteria are met.

## v0.1 — Foundation and virtual bench

- [x] Select and document supported MPF version, Python environment and host targets.
- [ ] Define versioned machine-project schema with switches, lamps, coils, modes and logical IDs. *(v1 covers everything but modes.)*
- [x] Create a desktop-friendly local workspace, project save/load, and validation.
- [x] Provide a virtual switch-to-score demo with event timeline and reset.
- [x] Export a minimal MPF example and prove that it loads under the pinned MPF version.
- [ ] Establish automated tests and CI; no physical I/O.

**Gate:** fresh checkout can run the demo, validate a project, export and test an MPF configuration without hardware.

## v0.2 — Logic Composer

- [ ] Visual graph for events, conditions, actions, scores, timers and mode transitions.
- [ ] Undo/redo, cycle/invalid reference checks, deterministic evaluation for supported nodes.
- [ ] Map only explicitly supported nodes to MPF concepts, flag unsupported graphs instead of guessing.
- [ ] Replay test scenarios and compare expected scores and event traces.

**Gate:** create and test a small original game without editing configuration by hand.

## v0.3 — Playfield and hardware mapping

- [ ] 2D dimensioned playfield; component library, mounting positions and device labels.
- [ ] Switch, lamp and coil inventory; controller channel profiles and duplicate-assignment checks.
- [ ] Wiring schedule and BOM CSV exports; flag unverified electrical ratings.
- [ ] Establish interfaces for future 3D and mechanical simulation.

**Gate:** sample machine produces consistent layout, device map and export.

## v0.4 — MPF runtime and diagnostics

- [ ] Supervised local MPF startup/shutdown; runtime event adapter.
- [ ] Live logs, device states and fault reporting; replay with physical outputs disabled.
- [ ] Configuration version compatibility tests.
- [ ] Separate simulate, monitor and physical-run permissions.

**Gate:** a real MPF process executes the sample rules in virtual mode and diagnostics show reproducible traces.

## v0.5 — Protected hardware laboratory

- [ ] Investigate existing MPF-supported controllers before defining a custom adapter.
- [ ] Prototype an isolated low-energy MCU I/O bench (mbed LPC1768, Mega or other candidate; selection pending).
- [ ] Validate communications loss, resets, watchdogs, inhibit states and output time limits with dummy loads.
- [ ] Review electrical design, current, inductive suppression, temperature, power and emergency cut-off independently before any live coil trial.
- [ ] Record hardware qualification; no default physical arming.

**Gate:** documented fault-injection tests demonstrate fail-off behavior on the chosen low-energy bench. Higher-power trials require separate approval and documented validation.

## v0.6 — Media and portable games

- [ ] Integrate an appropriate MPF media controller; show/event timeline and asset bookkeeping.
- [ ] Versioned cartridge packages with schema, dependencies and compatibility metadata.
- [ ] Asset licensing/provenance, safe import checks and migration.
- [ ] Optional StageMind event integration; no remote coil control.

**Gate:** install and replay a portable original test game on two local test environments.

## v0.7+ — Advanced studio

- [ ] Mechanical simulation and 3D preview; calibrate against measured physical behavior.
- [ ] Advanced modes, multiball, ball tracking and operator tests.
- [ ] Optional AI suggestions with explicit approval and no access to physical arming.
- [ ] Explore arcade mechanisms, magnetic experiments and interactive exhibit profiles.

## v1.0 — Release candidate

- [ ] Stable documented project format and migration policy.
- [ ] Reproducible builds, example projects, maintainable tests and user documentation.
- [ ] Supported hardware profiles with explicit limits; published qualification evidence.
- [ ] Security and failure-mode review; accessibility and end-to-end testing.

## Non-goals for early releases

Commercial-grade electrical certification, unrestricted AI-controlled actuators, arbitrary hardware support, full CAD replacement and a physics-accurate digital twin. These are not implied by the roadmap.

## First mission

Mission 001: **The first virtual switch**. Establish an isolated project workspace, validate a tiny machine configuration, trigger a virtual switch, update a displayed score, export a minimal MPF project and test it. No energized hardware.

See [Architecture](docs/ARCHITECTURE.md) for design boundaries.
