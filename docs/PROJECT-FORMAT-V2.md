# PinFlow project format, version 2 — design proposal

**Status: design only.** No validator, UI, or exporter implements this yet. Version 1 remains the working format described in [PROJECT-FORMAT.md](PROJECT-FORMAT.md). This document defines the target v2 model for the component catalog and fabrication-oriented work.

Example files (also design fixtures, not yet accepted by the app):

- [examples/tiny-table-v2.json](examples/tiny-table-v2.json) — `projects/tiny-table.json` migrated under the rules below.
- [examples/slingshot-target-lane-v2.json](examples/slingshot-target-lane-v2.json) — an original v2 machine with slingshots, standup targets and a rollover lane.

## Goals

- Make catalog profiles reusable, editable and explicitly export-aware.
- Give every physical dimension a provenance record so placeholder geometry can never reach fabrication output.
- Define one board coordinate datum shared by top and bottom views, with one exact mirror transform for underside display.
- Keep static footprint, mounting features, clearance and moving envelopes separate.
- Migrate v1 projects without changing any existing ID.
- Never silently drop a part that the MPF exporter does not support; block the export with a clear diagnostic instead.

## Core envelope

A v2 file is a JSON object with these top-level keys:

| Key | Meaning |
| --- | --- |
| `format`, `version` | Must be `"pinflow-machine"`, `2`. |
| `name` | Non-empty machine name. |
| `units` | Must be `"in"`. Lengths are always inches; angles are always degrees. |
| `board` | Board outline, thickness, datum and datum note. |
| `game` | `ballsPerGame`, `ballsInstalled`, positive safe integers (same as v1). |
| `catalog` | `profiles`: map of profile id to catalog profile. |
| `parts` | Placed instances referencing catalog profiles. |
| `rules` | Scoring rules; v1 rule shape remains valid for migrated projects. |
| `initialState` | `activeSwitches`: switch ids closed at power-up. |

IDs keep the v1 rule: lowercase letters, digits and underscores, starting with a letter. IDs are stable names; switch, coil and light numbers remain nonnegative safe integers unique within their kind.

## Board, datum and top/bottom views

### Single datum

There is exactly one board frame, with datum **D** at the bottom-left corner of the **top face** when viewed from above:

- `+x` points to the right (right rail when facing the backbox).
- `+y` points toward the backbox.
- `+z` points upward, out of the top face.
- The top face is the plane `z = 0`; the underside is the plane `z = -thickness`.

The `board` object:

```json
{
  "datum": "top-bottom-left",
  "datumNote": "bottom-left of playfield, x right, y toward the backbox",
  "outline": {
    "kind": "rect",
    "width": { "value": 20.25, "source": "placeholder" },
    "length": { "value": 42, "source": "placeholder" }
  },
  "thickness": { "value": 0.5, "source": "placeholder" }
}
```

- `datum` must be `"top-bottom-left"`; `datumNote` is an optional human-readable copy of the v1 `origin` text.
- `outline` is either `{ "kind": "rect", "width": Measure, "length": Measure }` or `{ "kind": "polygon", "points": [ { "x": Measure, "y": Measure }, ... ] }`. A polygon is closed implicitly, lists vertices counter-clockwise when viewed from the top, does not repeat the first point at the end, and must not self-intersect.
- `thickness` measures from the top face to the underside.

### Top and bottom views

Every top and underside feature is stored in the same board frame, relative to D. Underside features use negative `z` (for example a hole through the board at `(x, y)` has endpoints `z = 0` and `z = -thickness`). **Do not store mirrored bottom-view coordinates in the JSON.**

- **Top view:** project `(x, y, z)` to `(u_t, v_t) = (x, y)`. A renderer may flip the vertical screen axis for SVG, as v1 does; project data stays in board coordinates.
- **Bottom view:** look at the underside after flipping the board about the fore-aft centerline `x = W / 2`, where `W` is the overall x-extent of the board outline (for a rectangle, its `width`). Apply this exact mirror transform once for display:

```text
[ u_b ]   [ -1  0  0  W ] [ x ]
[ v_b ] = [  0  1  0  0 ] [ y ]
[ w_b ]   [  0  0 -1  0 ] [ z ]
[  1  ]   [  0  0  0  1 ] [ 1 ]
```

So `u_b = W - x`, `v_b = y`, and `w_b = -z` (depth below the top face becomes height away from the underside). For example, a hole at `(3, 4)` on the top face projects to `(W - 3, 4)` in the bottom view. A top-mounted footprint at `(x, y, 0)` and an underside footprint at the same `(x, y, -thickness)` line up at the same `(u_b, v_b)` after mirroring.

The datum remains D for both views. In the mirrored bottom view D itself projects to `(W, 0)`, so draw the datum marker at its projected location rather than moving the origin. Parts on the underside still store `placement.rotation` in the top-view board frame; the reflection flips handedness visually, so do not negate the stored rotation.

## Measures and provenance

Every dimensional or geometric numeric value is a **Measure** object, never a bare number:

```json
{
  "value": 3,
  "source": "placeholder",
  "reference": "optional datasheet or measurement record",
  "tolerance": 0.01,
  "note": "optional note"
}
```

- `value` — finite number; inches for lengths, degrees for angles. The unit is inherited from context (`units` for lengths; angles are degrees).
- `source` — required, exactly one of:
  - `"placeholder"` — assumed, drawn from v1 migration, or otherwise unverified.
  - `"datasheet"` — from a manufacturer drawing/datasheet; `reference` should identify the document/revision.
  - `"measured"` — from a physical measurement; `reference` should identify the measurement record, tool/operator or date.
- `reference` — optional for placeholders; expected for `datasheet` and `measured`.
- `tolerance` — optional ± value in the same unit.
- `note` — optional context.

Bare numbers or unknown sources in geometry fields are validation errors; they must not default silently to placeholder. Non-dimensional configuration values remain plain numbers/strings: channel numbers, `pulseMs`, `addScore`, ball counts, `version`, IDs and tags.

### Fabrication gate

**Nothing marked `placeholder` may ever reach DXF or NC output** (including drilling/cutout schedules, toolpaths, or any fabrication export). Before producing any fabrication artifact, the exporter must inspect every Measure that contributes to the output:

- Any `placeholder` Measure blocks the entire operation with a clear error naming each blocking dimension path (for example `board.thickness`, `parts.bumper_1.overrides.footprint.diameter`).
- Missing or unknown sources are validation errors and also block output.
- `datasheet` and `measured` Measures are eligible after normal geometry validation.
- No partial files are written when blocked.
- MPF export is a runtime configuration export, not a fabrication operation; placeholder geometry does not by itself block MPF export (unsupported part types do, below).

## Catalog profiles

Profiles live under `catalog.profiles` as a map from profile id to profile object. A profile describes one reusable physical device type; a part instance references a profile and adds placement, wiring and optional overrides.

```json
{
  "type": "flipper",
  "label": "Standard 3 in flipper",
  "origin": "pivot",
  "mpf": { "export": "supported" },
  "capabilities": { "switch": true, "coil": true, "light": false },
  "footprint": { "shape": "rect", "width": Measure, "length": Measure },
  "mounting": { "holes": [Hole], "cutouts": [Cutout] },
  "clearance": { "shapes": [ClearanceShape] },
  "movingEnvelope": { "kind": "sweep", "pivot": Point, "restAngle": Measure, "raisedAngle": Measure, "radius": Measure }
}
```

Profile fields:

- `type` — device type: existing v1 types (`flipper`, `bumper`, `plunger`, `trough`, `button`) and new v2 catalog types (`slingshot`, `target`, `rollover`, and later profiles such as lamps, ramps, magnets; unsupported types remain valid project data even when export is blocked).
- `label` — human-readable name.
- `origin` — profile-local origin convention (`"center"`, `"pivot"`, `"mounting_center"`, `"reference"`). Profile-local geometry is measured from this origin.
- `mpf` — `{ "export": "supported" }` or `{ "export": "unsupported", "reason": "..." }`. A reason is required when unsupported.
- `capabilities` — booleans for which logical channels the profile can provide: `switch`, `coil`, `light`.
- `footprint` — static occupied shape on the board face. Shape is `circle` (`diameter`), `rect` (`width`, `length`) or `polygon` (`points`: closed, CCW in the profile frame, first point not repeated).
- `mounting` — `holes` and `cutouts`, separate from the footprint. A hole is `{ "id", "x", "y", "diameter", "kind": "through" | "blind" | "stud", "depth"?: Measure }`; coordinates are profile-local. A cutout is `{ "id", "shape": Shape, "depth"?: Measure }`.
- `clearance` — `shapes`: one or more keep-out shapes `{ "id", "shape": Shape, "reason": "..." }`, separate from both footprint and mounting.
- `movingEnvelope` — either `{ "kind": "none" }`, or `{ "kind": "sweep", "pivot": Point, "restAngle": Measure, "raisedAngle": Measure, "radius": Measure }` for pivoting parts such as flippers. Future profiles may add other envelope kinds; the envelope is always stored separately from the static footprint.

**Do not merge these four blocks.** Footprint is the static occupied area; mounting holds holes/cutouts/fasteners; clearance holds keep-out/service envelopes; moving envelope holds swept motion. All four use Measures.

### Placement and rotation

A placed part:

```json
{
  "id": "left",
  "type": "flipper",
  "profile": "flipper_standard_3in",
  "side": "left",
  "placement": {
    "x": Measure,
    "y": Measure,
    "rotation": Measure,
    "face": "top"
  },
  "overrides": {
    "footprint": Shape,
    "mounting": { "holes": [], "cutouts": [] },
    "clearance": { "shapes": [] },
    "movingEnvelope": { "kind": "none" }
  },
  "switch": 1,
  "mainCoil": 1,
  "holdCoil": 2,
  "pulseMs": 20
}
```

- `placement` is required for any part with board geometry; logical-only parts such as the v1 `button` may omit it (migration preserves absence rather than inventing coordinates).
- `placement.x`, `placement.y` are positions of the profile origin in the board frame (Measures).
- `placement.rotation` is a Measure in degrees, counter-clockwise when viewed from the top (+z), about the profile origin. `0` aligns profile `+x/+y` with board `+x/+y`. Local-to-board transform for local point `(x_l, y_l)`:

```text
[ x_b ]   [ cos(r)  -sin(r) ] [ x_l ]   [ placement.x ]
[ y_b ] = [ sin(r)   cos(r) ] [ y_l ] + [ placement.y ]
```

  Rotation applies identically to footprint, mounting holes/cutouts, clearance and moving envelope. There is no separate mounting rotation.
- `placement.face` is `"top"` (default) or `"bottom"`. Bottom-face geometry still uses board `x/y` and negative `z`; display mirroring happens only in the view transform.
- `overrides` is optional. Each named block (`footprint`, `mounting`, `clearance`, `movingEnvelope`) replaces the profile's whole block for that instance; blocks are not deep-merged. Unspecified blocks inherit from the profile. This keeps shared profiles immutable and makes per-part deviations explicit.
- Wiring fields (`switch`, `coil`, `light`, `mainCoil`, `holdCoil`, `pulseMs`, trough `switches`, button `tag`, flipper `side`) remain part-level values with the same constraints as v1; channel numbers must match the profile's capabilities.

Derived switch ids:

| Type | Switch ids |
| --- | --- |
| `flipper` | `<id>_flipper` |
| `bumper` | `<id>` |
| `plunger` | `<id>_lane` |
| `trough` | `<id>_1`, `<id>_2`, ... |
| `button` | `<id>` |
| `slingshot` | `<id>_switch` |
| `target` | `<id>` |
| `rollover` | `<id>` |

## MPF export: unsupported types block, never drop

Before generating any MPF files, the v2 exporter resolves every part to its profile and checks `profile.mpf.export`.

- If a part has no profile, an unknown profile, an unknown type, or a profile with `mpf.export: "unsupported"`, the **entire** export fails before writing files.
- The error must name each blocking part id, type, profile id and the profile's reason, for example: `MPF export blocked: slingshot_left (slingshot, profile slingshot_standard): slingshot MPF mapping is not implemented in the v2 design`.
- Unsupported parts are never filtered out, replaced or guessed at. They remain fully present in the project, rendering, editing, save/reopen and round-trip.
- Export must still be `smart_virtual`; no v2 export path may add physical outputs.

## v1 to v2 migration

Migration is deterministic, one-way, and accepts only a valid v1 project (`validate()` returns no errors). All existing IDs are preserved.

1. **Envelope**
   - Set `format: "pinflow-machine"`, `version: 2`, keep `name`, `units: "in"`.
   - Keep `game` unchanged.
   - Build `board`:
     - `datum: "top-bottom-left"`.
     - Copy v1 `origin` text into `board.datumNote` if present.
     - Map v1 `playfield.width`/`length` to `board.outline = { "kind": "rect", "width": Measure, "length": Measure }`; both Measures use `source: "placeholder"` with a migration note.
     - Add `board.thickness` as a placeholder Measure (for example `0.5` in, note “v1 had no board thickness; verify before fabrication”).
   - Remove top-level v1 `playfield`.
2. **IDs and rules**
   - Keep every part `id`, every rule `id`, every part order and rule order.
   - Keep all switch, coil and light channel numbers, `pulseMs`, `tag`, `side` and `switches` arrays unchanged.
   - Keep `rules` in the v1 shape (`id`, `when`, `addScore`); existing derived switch ids and rule targets remain valid.
   - Keep `initialState.activeSwitches` values unchanged.
   - Do not create, split, merge or delete parts or rules.
3. **Legacy profiles**
   - Add deterministic legacy profiles to `catalog.profiles`: `legacy_bumper_v1`, `legacy_flipper_v1`, `legacy_plunger_v1`, `legacy_trough_v1`, `legacy_button_v1` (only those used by the project).
   - Each legacy profile has the full v2 structure (footprint, mounting, clearance, movingEnvelope, capabilities, `mpf.export: "supported"`) with placeholder Measures where v1 supplied no geometry.
   - Each v1 part gets `profile` pointing at its legacy profile. Keep `side` and wiring fields at part level.
4. **Part geometry**
   - If the v1 part has `x`/`y`, create `placement` with `x` and `y` as placeholder Measures preserving the exact values, `rotation` as a placeholder Measure (value `0` unless a v1 field provides an orientation), and `face: "top"`. Parts without `x`/`y` (for example `button`) omit `placement`.
   - Copy v1 geometry into explicit part `overrides` as placeholder Measures with migration notes so no v1 number is lost:
     - bumper `diameter` → `overrides.footprint` circle diameter.
     - flipper `batLength` → `overrides.footprint` width and `overrides.movingEnvelope.radius`; `restAngle` → `overrides.movingEnvelope.restAngle`; any missing shape/envelope dimensions use documented placeholder defaults.
     - plunger `laneWidth` → `overrides.footprint` width.
     - trough `drainWidth` → `overrides.footprint` width.
     - button has no v1 geometry; use its legacy profile's placeholder footprint.
   - Every migrated Measure uses `source: "placeholder"`; no v1 value is promoted to `datasheet` or `measured` automatically. A user must explicitly verify/change sources before fabrication export.
5. **Post-migration validation**
   - The migrated project must pass v2 validation and keep all ids identical to the v1 source.
   - Migration is deterministic: the same v1 input always produces the same v2 JSON.
   - v2 is not downgraded to v1; there is no reverse migration in this design.

## Examples

- [examples/tiny-table-v2.json](examples/tiny-table-v2.json) — the starter table migrated from v1. All part and rule ids match `projects/tiny-table.json`; `bumper_1`, `bumper_2`, `bumper_3`, `plunger`, `trough`, `start`, `left` and `right` are unchanged, rules and `initialState` are unchanged, and migrated dimensions and assumed board thickness are placeholders. All used profiles are `mpf.export: "supported"`.
- [examples/slingshot-target-lane-v2.json](examples/slingshot-target-lane-v2.json) — an original design using `slingshot_left`, `slingshot_right`, `target_left`, `target_right` and `rollover_lane`. Slingshots demonstrate non-zero rotation Measures. The slingshot, target and rollover profiles are marked `mpf.export: "unsupported"`, so MPF export must block and report all five unsupported part ids rather than dropping them.

## Open questions for Mark

1. **Underside mirror axis:** the proposal mirrors bottom views across the fore-aft centerline (`u_b = W - x`, `v_b = y`). Is that the view orientation you expect when checking underside wiring/mounting, or should the flip be about the player-end centerline (`v_b = L - y`) instead?
2. **Board thickness on v1 migration:** should migration use a placeholder `0.5 in` thickness (as in the example) or a null/unset thickness until the user enters one?
3. **Board outline scope:** for v2 validation, should arbitrary polygons be allowed immediately (with self-intersection checks), or should v2 start with rectangles and defer polygon/curve outlines?
4. **Profile library ownership:** should `catalog.profiles` always be embedded in each project file (as proposed), or also support a separate user-owned shared profile library with versioned references?
5. **Provenance requirements:** should `datasheet` and `measured` Measures require `reference` in validation, and should measured values also record tool/operator/date fields?
6. **Rotation provenance:** the proposal treats `placement.rotation` as a Measure with a source. Should placement rotation be provenance-tracked like dimensions, or is it a placement parameter that can stay a plain number?
7. **Moving envelopes:** is a single `sweep` envelope (pivot, rest/raised angle, radius) sufficient for flippers and slingshots, or do we also need polygon-state envelopes for other mechanisms?
8. **MPF support for new v2 types:** should slingshots, standup targets and rollovers remain explicitly unsupported in the first v2 exporter release (as in the example), or should simple switch/coil mappings be defined in the same milestone?
9. **v1 upgrade UX:** should v1 projects migrate automatically on open, or require an explicit “Upgrade to v2” action; and should a migrated project keep writable v1 compatibility until the user saves as v2?
