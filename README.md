<p align="center">
  <img src="assets/pinflow-logo.svg" alt="PinFlow — Imagine it. Wire it. Play it." width="760">
</p>

# PinFlow Studio

**Design the machine. Compose the rules. Connect the real world.**

PinFlow is an open-source project to build a visual design and control studio for custom pinball machines, powered by the [Mission Pinball Framework (MPF)](https://github.com/missionpinball/mpf). Its long-term scope includes arcade mechanisms, interactive exhibits and mechanical escape-room puzzles.

[Roadmap](ROADMAP.md) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Issues](https://github.com/meistro57/PinFlow/issues) · [FlowCore](https://meistro57.github.io/FlowCore/)

> **Project status: inception / pre-alpha.** This repository currently contains project documentation and branding. The studio, simulation, exporters and physical hardware integration described below are planned, not implemented. There is no runnable release yet.

## Why PinFlow?

Homebrew builders deserve a cohesive environment that takes a machine from sketch to tested game logic, rather than forcing physical layout, hardware mapping, rules, media and diagnostics into disconnected workflows. PinFlow aims to complement MPF, not replace its proven game engine.

## Planned studios

| Module | Purpose |
| --- | --- |
| Playfield Studio | Dimensioned layout, component placement, collision geometry and mechanical clearance checks |
| Logic Composer | Visual event, condition, action, score, mode and multiball graphs |
| Hardware Studio | Device profiles, switch mapping, lamps, coils and controller assignments |
| Wiring Studio | Connection schedules, harness planning and BOM export |
| Simulation Lab | Deterministic switch/ball-event testing, replay and eventually physical simulation |
| Show Designer | Synchronize lights, display cues and audio events |
| Diagnostics Lab | Monitor events, identify faults and reproduce problems |
| Cartridge Manager | Versioned, portable machine and game projects |
| MPF Bridge | Validate and export supported MPF configuration; integrate runtime events |
| AI Copilot (optional) | Explain rules and suggest changes for human review; never bypass hardware protection |

## Intended workflow

1. Create a machine project and lay out its devices.
2. Assign logical device IDs and hardware profiles.
3. Build rules through a visual graph.
4. Validate and test against a virtual machine.
5. Export the supported MPF project and verify it in an isolated runtime.
6. Connect reviewed hardware with dedicated local protection and deliberate arming.

```mermaid
flowchart TD
  A[PinFlow Studio] --> B[Versioned machine project]
  B --> C[Validator and compiler]
  C --> D[Virtual test bench]
  C --> E[MPF project and runtime]
  E --> F[Supported hardware adapter]
  F --> G[Protected local controller]
  G --> H[Physical switches, lamps and coils]
  E --> I[Media and diagnostics]
```

## Getting started

For now, read the [roadmap](ROADMAP.md), [architecture](docs/ARCHITECTURE.md), and [MPF documentation](https://missionpinball.org/). Development setup instructions will be added alongside the first runnable prototype.

## Safety by design

PinFlow must default to simulation. A host application, AI model or remote request must never directly energize hardware without a validated, intentionally armed local control path. Physical power stages, ratings, thermal limits, watchdogs, fusing, interlocks and fail-off behavior require separate engineering and bench validation. No coil-driver design is approved by this repository.

## Ecosystem

- [Mission Pinball Framework](https://github.com/missionpinball/mpf) — upstream game engine.
- [MPF examples](https://github.com/missionpinball/mpf-examples) — reference configurations.
- [StageMind](https://github.com/meistro57/StageMind) — potential future show and narrative integration.
- [FlowCore](https://meistro57.github.io/FlowCore/) — Flow family hub.

PinFlow is an independent project; it is not an official Mission Pinball project or endorsed by MPF.

## Contributing and license

Ideas, test cases, accessibility feedback, and engineering contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

[MIT License](LICENSE). Third-party dependencies and assets retain their respective licenses.
