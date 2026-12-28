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

### Expanded playfield and fabrication track

Owner direction: **TrackFlow is the primary visual and interaction reference.** PinFlow should feel like a Flow-family engineering planner with a component library, central scaled drawing stage, and properties/checks inspector, rather than a separate dashboard.

The following missions form a parallel design-to-build track. They are proposed capabilities, not current features; the shared project geometry and ID model must precede downstream integrations.

| Mission | Deliverable | Dependencies |
| --- | --- | --- |
| [#3](https://github.com/meistro57/PinFlow/issues/3) | TrackFlow-style shell, tools and navigation | Foundation |
| [#4](https://github.com/meistro57/PinFlow/issues/4) | Robust import and export validation | Foundation |
| [#5](https://github.com/meistro57/PinFlow/issues/5) | CI and reproducible virtual tests | Foundation |
| [#6](https://github.com/meistro57/PinFlow/issues/6) | Component catalog, scaled placement, mounting geometry and shared datum | #3, #4 |
| [#9](https://github.com/meistro57/PinFlow/issues/9) | Artwork layers, full-scale print exports and registration | #6 |
| [#10](https://github.com/meistro57/PinFlow/issues/10) | Light/inserts placement, logical mapping and virtual shows | #6 |
| [#11](https://github.com/meistro57/PinFlow/issues/11) | Fabrication geometry, DXF, reviewed CNC/NC post-processing and preview | #6 |
| [#12](https://github.com/meistro57/PinFlow/issues/12) | Underside wiring, connector mapping and harness schedules | #6, #10 for lighting |
| [#13](https://github.com/meistro57/PinFlow/issues/13) | Cabinet, mechanical assembly and service-clearance preview | #6 |
| [#14](https://github.com/meistro57/PinFlow/issues/14) | Inventory, BOM, drawing sheets, versioned fabrication package | Relevant downstream modules |

Design, artwork, lighting, mounting, wiring and machining views share stable component IDs, measured geometry, a datum and explicit top/bottom transforms. All output preserves verification status. A component change invalidates affected derived exports. No machining from placeholder geometry; NC generation requires a documented target postprocessor and verified setup, offline preview and deliberate review. No machine control. No energized hardware until independently qualified.

Logic Composer development ([#7](https://github.com/meistro57/PinFlow/issues/7), [#8](https://github.com/meistro57/PinFlow/issues/8)) continues as a separate track and uses the same logical device IDs. Future simulation may include ball paths, ramp heights, slope and measured behavior; it is not yet a physics-accurate digital twin.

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
- [ ] Versioned cartridge packages with schema, dependencies and compatibility metadata; share original game packages without proprietary artwork, sound, or ROM assets unless authorized.
- [ ] Asset licensing/provenance, safe import checks and migration.
- [ ] Optional StageMind event integration; no remote coil control.

**Gate:** install and replay a portable original test game on two local test environments.

## v0.7+ — Advanced studio

- [ ] Mechanical simulation and 3D preview; calibrate against measured physical behavior. Include ball paths, gravity/slope, ramp elevation and passage, flipper envelopes, and measured ball speed/clearance where available.
- [ ] Custom component builder with measured footprints, mounting features, collision envelopes and source/version metadata; reusable user-owned library and compatible substitutions.
- [ ] Custom ramp and bracket design, 3D-printable original brackets/mechanisms, export to appropriate model formats; validate fit, material suitability and verified dimensions before fabrication.
- [ ] Full-scale tiled print templates for drilling and placement, scale-check marks, revision-linked assembly drawings and service access documentation.
- [ ] Virtual machine commissioning: replay scripted faults and game scenarios, check device assignments, recorded diagnostics and operator/maintenance mode without energizing hardware.
- [ ] Advanced modes, multiball, ball tracking and operator tests.
- [ ] AI-assisted design and engineering copilot ([#15](https://github.com/meistro57/PinFlow/issues/15)): opt-in provider-neutral assistant, local/mock first. Draft original themes, layouts, rules, lighting cues, documentation and test cases; explain validation/diagnostics using evidence; present structured, schema-validated, reversible proposals with explicit human approval. No guessed electrical/machining settings, no CNC execution or physical arming, no mandatory paid service.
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
