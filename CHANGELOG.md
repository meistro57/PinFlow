# Changelog

All notable changes. The version lives in `js/version.js`.

## [Unreleased]

## [0.1.2] - 2026-12-28

### Added
- Version 2 tables open, save, draw, edit, reload and export in the app (#6).
- A parts catalog for version 2 tables: flippers, bumpers, slingshots, targets, rollover lanes, plunger, trough and start button (#6).
- Search the catalog, then click or drag to add a part (#6).
- Select, move, mirror, rotate, duplicate and remove version 2 parts, with undo (#6).
- Score bumpers, slingshots, targets and rollovers, with points edited in Properties (#6).
- New scoring parts get a default 100-point rule; points can be added or removed, and duplicates copy them (#6).
- Hit all scoring part types on the virtual bench and from the playfield (#6).
- MPF export scores every scoring part on its real switch and flashes a part's light when hit (#6).
- The shooter lane beside the plunger is kept clear of new and duplicated parts (#6).

### Changed
- Full menus and save status stay visible at 1280 px and wider.
- Version 1 tables keep Add bumper and show a note about upgrading (#6).
- New parts and duplicates prefer 1 3/8" clear space, then settle for closer spots.
- Touch swipes scroll catalog cards, taps add and a long press drags.
- Changing balls installed offers to resize the trough to match.
- Placement snaps to 1/16" and stays inside the board.
- Parts placed across the shooter lane show a warning, not an error (#6).
- The catalog slingshot placeholder mirrors cleanly.

### Fixed
- The unverified legend no longer touches the drawing title.
- Unplaced parts say "not on playfield"; unknown coordinates say "position unknown".
- Left and right flipper labels sit on the same side of their parts.
- Existing errors no longer block edits; only a new error refuses an edit.
- Removing the trough, plunger or start button is allowed, and Checks explains how to fix it.
- Version 2 checks footprints, holes and cutouts against the real board outline (#6).
- Part labels stay inside the board, avoid the shooter lane line and do not overlap (#6).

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
