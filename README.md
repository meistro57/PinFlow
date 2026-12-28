<p align="center">
  <img src="assets/pinflow-logo.svg" alt="PinFlow — Imagine it. Wire it. Play it." width="760">
</p>

# PinFlow Studio

**Design the machine. Compose the rules. Connect the real world.**

PinFlow is an open-source project to build a visual design and control studio for custom pinball machines, powered by the [Mission Pinball Framework (MPF)](https://github.com/missionpinball/mpf). Its long-term scope includes arcade mechanisms, interactive exhibits and mechanical escape-room puzzles.

[Roadmap](ROADMAP.md) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Issues](https://github.com/meistro57/PinFlow/issues) · [FlowCore](https://meistro57.github.io/FlowCore/)

> **Project status: pre-alpha.** The first vertical slice runs: a small playfield designer, a virtual bench and an MPF export, all in simulation. Everything else described below is planned, not implemented. There is no release yet, and no physical hardware support.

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

### Design and test a table

You need Python 3 and a browser.

```bash
python3 serve.py
```

Open http://localhost:8094. **Design** lays out the playfield in feet and inches. **Test** is the virtual bench: start a game, plunge, hit bumpers, drain, and watch the score and event history. Work saves in the browser; **Save file** and **Open** move projects around. **Export to MPF** downloads a machine folder as a zip.

### Run it in MPF

PinFlow targets **MPF 0.81.0**, which needs Python 3.10 to 3.14. `npm` needs Node 18 or newer; there are no packages to install.

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
npm run build
cd build/tiny-table && ../../.venv/bin/mpf game -b
```

That runs the starter table on MPF's virtual platform with no media controller. Press `Ctrl+C` to stop.

### Tests

```bash
npm test
npm run build
.venv/bin/python test/test_mpf.py
```

`test/scenarios/tiny-table.json` is played through both the bench and MPF, step by step.

### Current limits

- No ball physics. The bench simulates switches, not a moving ball.
- One player and simple bumper scoring. The bench is only known to match MPF for the tested scenario.
- Bumpers are the only part you can add or remove.
- Coil pulse times and wiring numbers are placeholders, not tuned or rated values.
- Developed and tested on Linux. Windows and macOS are untested.

See the [project format](docs/PROJECT-FORMAT.md), [roadmap](ROADMAP.md) and [architecture](docs/ARCHITECTURE.md).

## Safety by design

PinFlow must default to simulation. A host application, AI model or remote request must never directly energize hardware without a validated, intentionally armed local control path. Physical power stages, ratings, thermal limits, watchdogs, fusing, interlocks and fail-off behavior require separate engineering and bench validation. No coil-driver design is approved by this repository.

## Ecosystem

- [Mission Pinball Framework](https://github.com/missionpinball/mpf) — upstream game engine.
- [MPF examples](https://github.com/missionpinball/mpf-examples) — reference configurations.
- [StageMind](https://github.com/meistro57/StageMind) — potential future show and narrative integration.
- [FlowCore](https://meistro57.github.io/FlowCore/) — Flow family hub and the shared base, synced into `vendor/flowcore` and `tools/flowcore`. Change it there, not here.

PinFlow is an independent project; it is not an official Mission Pinball project or endorsed by MPF.

## Contributing and license

Ideas, test cases, accessibility feedback, and engineering contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

[MIT License](LICENSE). Third-party dependencies and assets retain their respective licenses.
