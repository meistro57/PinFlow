# AGENTS.md

Guidance for agents working in PinFlow, a browser-based pinball playfield designer that exports Mission Pinball Framework (MPF) configs. Status: pre-alpha. Current scope is a single vertical slice: design one table, run it on a virtual bench, export to MPF. Everything else in `ROADMAP.md` is planned, not implemented.

A task is finished only when its branch is pushed and its PR is open. "No merges" does not mean "no commits".

## Commands

```bash
# Design/test UI (static server, no install needed; default port 8094, auto-increments)
python3 serve.py

# JS tests (Node 18+, node:test, no dependencies)
npm test

# Build starter project to build/tiny-table (MPF config + playfield.svg)
npm run build

# MPF integration test: MUST run after `npm run build` (reads build/tiny-table)
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt   # mpf==0.81.0, Python 3.10-3.14
.venv/bin/python test/test_mpf.py

# Run the exported machine in MPF's virtual platform
cd build/tiny-table && ../../.venv/bin/mpf game -b
```

CI in `.github/workflows/test.yml` runs `npm test`, `npm run build`, `python test/test_mpf.py` with Node 22 and Python 3.13.

## Architecture

Layers, in dependency order (`docs/ARCHITECTURE.md`):

| Layer | Files |
| --- | --- |
| Studio UI (plain ES modules + SVG) | `index.html`, `js/app.js`, `js/draw-svg.js`, `js/zip.js`, `js/ui/*` |
| Project domain + validator | `js/domain/machine.js` |
| Virtual bench (deterministic sim) | `js/domain/bench.js` |
| MPF export adapter | `js/mpf/export.js` |
| CLI build | `tools/build.mjs` |

Hard boundary: **domain modules (`js/domain/*`) must never import UI or MPF code.** `machine.js` is pure; `bench.js` is pure with time supplied by the caller.

Data flow:
- `projects/tiny-table.json` (machine project, format v1) is the starter/example fixture.
- `validate(machine)` in `js/domain/machine.js` is the single authority on what a machine may contain. Returns `{ errors, warnings }`; errors block export, warnings do not.
- `exportMpf(machine)` validates, then returns `{ "config/config.yaml": ..., "modes/base/config/base.yaml": ... }`. `tools/build.mjs` and the UI zip add `playfield.svg`.
- `drawSvg(machine)` renders a dimensioned plan view from the same project; `tools/build.mjs` writes it to `build/tiny-table/playfield.svg`.
- UI state lives in `localStorage` under `pinflow.machine`; undo/redo lives in `js/app.js`, not the domain.
- The virtual bench state is immutable-ish and deterministic: `act(machine, state, { do, part?, at })` returns the next state; `at` (ms) comes from the caller.

## Key invariants and gotchas

- **Shared scenario**: `test/scenarios/tiny-table.json` is played step-by-step by both the JS bench test (`test/pinflow.test.mjs`) and the MPF test (`test/test_mpf.py`). Changing bench rules, export mapping, or scoring requires keeping both implementations and this scenario in agreement. The bench is only known to match MPF for this scenario.
- **FlowCore is vendored, not owned**. `vendor/flowcore/**` and `tools/flowcore/**` are synced copies from the FlowCore repo (`sync.sh` upstream). Do not edit them here; change FlowCore and re-sync. `test/pinflow.test.mjs` hashes every file in `vendor/flowcore/MANIFEST` and will fail if they change. Local bridge modules (`js/util.js`, `js/ui/dialogs.js`, `js/ui/glyphs.js`) only re-export FlowCore so app code imports local paths.
- **Dev server allowlist**: `serve.py` passes `roots={'index.html','CHANGELOG.md','css','js','vendor','assets','projects'}` to FlowCore's `flowserve`. New top-level browser-served files/directories (e.g. a new `media/` folder) will 404 until added to `roots`. `build/`, `tools/`, `test/`, `docs/`, `.git` are intentionally not served.
- **No build step for the UI**: plain ES modules, no bundler, no npm packages. `npm` scripts only wrap Node CLI tools/tests. `"type": "module"` is required.
- **Units and coordinates**: all lengths stored in inches from the bottom-left of the playfield (x right, y toward the backbox). UI accepts/display feet-inch strings (`parseLen`, `inch`, `ftIn` from FlowCore util); drag snaps to 1/8". Note SVG Y is flipped in `drawSvg`.
- **IDs vs wiring numbers**: project/part/rule IDs match `^[a-z][a-z0-9_]*$` and are stable names. Switch, coil, and light numbers are integers unique *within their own kind* (three separate namespaces), starting at 0.
- **Derived switch IDs** (`switchList` in `machine.js`): flipper `<id>_flipper`, plunger `<id>_lane`, trough `<id>_1..N`, bumper/button `<id>`. Rule `when` must reference a bumper, one rule per bumper; anything else is refused, never guessed.
- **Required machine shape**: exactly one trough, one plunger, and a button tagged `start`. Format/version must be exactly `"pinflow-machine"` / `1`; anything else is refused.
- **MPF export is simulation-only by design**: always emits `hardware: platform: smart_virtual`, `#config_version=6`, MPF version pinned at 0.81.0. Never add a physical-output path; safety defaults are a hard project rule (see README/CONTRIBUTING). Export mappings: switches `s_<id>`, coils `c_<id>`, lights `l_<id>`, rules -> `variable_player` in `base` mode, `initialState.activeSwitches` -> `virtual_platform_start_active_switches`.
- **Deterministic zip**: `js/zip.js` is store-only with a fixed 1980 timestamp so identical machines produce byte-identical archives.
- **MPF test coupling**: `test/test_mpf.py` hardcodes trough switch names (`s_trough_1..3`) when simulating a drain, and expects 7 active rules once a ball starts (3 bumpers + 2 flippers x main/hold). Update it if export structure changes.
- **Tests for new behavior are expected**: the project has no linter/formatter config; match existing style (2-space indent, single quotes, semicolons; terse comments explaining why).

## Versioning and changelog

- Every change that ships adds a plain-language line to `CHANGELOG.md` under `## [Unreleased]` (Added / Changed / Fixed), with the issue number.
- To release: move those lines under `## [x.y.z] - date`, then bump `js/version.js` and `package.json`. `test/version.test.mjs` fails if the three disagree. Leave an empty `## [Unreleased]` on top.
- The version chip in the header opens `CHANGELOG.md` in the app, so users read it. `js/version.js` is the only place app code gets the version.

## Project format

`docs/PROJECT-FORMAT.md` documents format v1; `js/domain/machine.js` is authoritative. Part types: `flipper`, `bumper`, `plunger`, `trough`, `button`. Rules currently support only bumper hit scoring (`when`, `addScore`). Keep docs in sync when changing the schema or export surface; `projects/tiny-table.json` must stay validation-clean with zero warnings.
