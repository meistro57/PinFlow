# Changelog

All notable changes. The version lives in `js/version.js`.

## [Unreleased]

### Added
- Version 2 format engine: pure validation, v1 migration, geometry transforms and fabrication blockers for the catalog work.
- Version 2 tables open, save, draw, edit, reload and export in the app, with source pickers, per-part dimension overrides, format-aware start over, and an explicit Upgrade to v2 button that downloads a v1 backup first (#6).
- The virtual bench and MPF export work on version 2 tables; unsupported part types block export and name the affected parts (#6).
- Parts catalog in the version 2 Parts tab: searchable categories with to-scale footprint thumbnails, click or drag to add, one-per-table limits for plunger and trough, multi-select with Shift-click and a drag box, group move, duplicate, mirror, rotation by handle or typed value, snap steps from 1" to 1/16", arrow-key nudging, cleanup of rules/switches/unused profiles on remove, and one-step undo (#6).
- Removing a catalog part also removes its scoring rules, starting switches and any catalog profile nothing else uses (#6).

### Changed
- Save status and the Issues link are visible in the header at 1280 px and wider for both v1 and v2 tables.
- Full File, Edit, View and Help menus stay visible at 1280 px and wider alongside save status and Issues.
- Version 1 tables keep the Add bumper button and show a note that the catalog needs an upgrade (#6).
- Parts and duplicates keep 1 3/8" clear of other footprints when there is room, then fall back to closer spots.
- Touch swipes on catalog cards scroll, taps add, and a roughly 300 ms long press starts a drag.
- Changing Balls installed offers to resize the trough, giving new switches free numbers in one undo step.
- The catalog slingshot placeholder is asymmetric so left and right are true mirror images.

### Fixed
- The parts-unverified legend no longer touches the drawing title at any machine name length.
- A part with no placement says "not on playfield"; "Position unknown" is reserved for a placed part missing x or y.
- Dragged and clamped positions land on a 1/16" step inside the board, and the stored value always matches the shown value.
- Left and right flipper labels sit on the same side of their parts.
- Existing errors no longer block move, add, duplicate, mirror, rotate, remove or typed placement edits; only a new error refuses an edit, with the real reason.
- Removing the trough, plunger or start button is allowed, with Checks showing the problem and export/Test blocked until fixed; adding a trough restores its starting switches.
- Version 2 validation checks footprints, holes and cutouts exactly against polygon board outlines, including narrow notches (#6).

## [0.1.1] - 2026-12-28

### Added
- Click the version in the top bar, or Help > What's new, to read this changelog in the app.
- TrackFlow-style workspace: menus, parts and table panels, zoom, pan, grid and dimensions, properties, checks, and a phone layout (#3).
- Table panel for playfield size, ball counts and which switches start closed.
- Version 2 project format design for the part catalog and fabrication ([docs/PROJECT-FORMAT-V2.md](docs/PROJECT-FORMAT-V2.md)). The app still uses version 1.
- Automatic tests on every pull request (#5).

### Changed
- Stricter file checks: units must be inches, the playfield is limited to 10'-0" each way, and coil pulses must be whole numbers from 1 to 1000 ms (#4).

### Fixed
- Reloading a table that has an error no longer replaces it with the starter table. Saves that can't be drawn are backed up and offered as a download.
- Bad project files give a clear message instead of crashing.
- Removing a bumper also clears its starting-switch setting, so it no longer blocks export.

## [0.1.0] - 2026-12-28

### Added
- Mission 001: playfield designer, virtual bench with event history, project save and open, checks, and MPF export (#1).
- Project format v1 ([docs/PROJECT-FORMAT.md](docs/PROJECT-FORMAT.md)) and a starter project, `projects/tiny-table.json`.
- One test scenario played through both the bench and MPF 0.81.0.
- FlowCore 0.1.0 as the shared base.
