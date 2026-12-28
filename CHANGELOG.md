# Changelog

All notable changes. The version lives in `js/version.js`.

## [Unreleased]

### Added
- Version 2 format engine: pure validation, v1 migration, geometry transforms and fabrication blockers for the catalog work.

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
