# PinFlow project format, version 2

**Status:** Version 2 validation, migration, plan-view drawing, editing, reload recovery, bench and MPF export are implemented in the app. Fabrication output (DXF/NC), underside views and ghost layers remain future work. Version 1 remains described in [PROJECT-FORMAT.md](PROJECT-FORMAT.md). This document defines the v2 model for the component catalog and fabrication-oriented work.

Example files:

- [examples/tiny-table-v2.json](examples/tiny-table-v2.json) — `projects/tiny-table.json` migrated under the rules below.
- [examples/slingshot-target-lane-v2.json](examples/slingshot-target-lane-v2.json) — an original v2 machine with slingshots, standup targets and a rollover lane.

## Goals

- Make catalog profiles reusable, editable and explicitly export-aware.
- Give every physical dimension a provenance record so unknown or placeholder geometry can never reach fabrication output.
- Define one board coordinate datum shared by top and bottom views, with one exact mirror transform and a rotated underside view.
- Keep static footprint, mounting features, clearance and moving envelopes separate.
- Migrate v1 projects without changing any existing ID and without inventing geometry.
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
  "thickness": null
}
```

- `datum` must be `"top-bottom-left"`; `datumNote` is an optional human-readable copy of the v1 `origin` text.
- `outline` is either `{ "kind": "rect", "width": Measure, "length": Measure }` or `{ "kind": "polygon", "points": [ { "x": Measure, "y": Measure }, ... ] }`. A polygon is closed implicitly, lists vertices counter-clockwise when viewed from the top, does not repeat the first point at the end, and must not self-intersect.
- **The outline's bounding box must start at `(0, 0)`**: minimum x is 0 and minimum y is 0. The rectangle shorthand occupies `[0, width] × [0, length]` from the datum; a polygon's vertices must also have `min(x) = 0` and `min(y) = 0`.
- `W` is the overall x-extent of the board outline; `L` is the overall y-extent (`width`/`length` for a rectangle).
- `thickness` is a Measure or `null` when unknown. It measures from the top face to the underside. A known thickness must be positive and at most 2 inches. For fabrication, thickness must be `datasheet` or `measured` (see the provenance table); `design`, `placeholder`, and `null` are not valid fabrication thickness values.

### Top and bottom views

Every top and underside feature is stored in the same board frame, relative to D. Underside features use negative `z` (for example a hole through the board at `(x, y)` has endpoints `z = 0` and `z = -thickness`). **Do not store mirrored bottom-view coordinates in the JSON.**

- **Top view:** project `(x, y, z)` to `(u_t, v_t) = (x, y)`. A renderer may flip the vertical screen axis for SVG, as v1 does; project data stays in board coordinates.
- **Bottom view:** look at the underside after flipping the board about the fore-aft centerline `x = W / 2`. Apply this exact mirror transform once for display:

```text
[ u_b ]   [ -1  0  0  W ] [ x ]
[ v_b ] = [  0  1  0  0 ] [ y ]
[ w_b ]   [  0  0 -1 -t ] [ z ]
[  1  ]   [  0  0  0  1 ] [ 1 ]
```

where `t` is the board thickness value. So `u_b = W - x`, `v_b = y`, and `w_b = -z - thickness`; the underside plane `z = -thickness` maps to `w_b = 0`, while the top face maps to `w_b = -thickness`. If `thickness` is `null`, the plan coordinates `(u_b, v_b)` still mirror correctly but `w_b` (and therefore bottom-view depth/cross-sections) is unknown.

For example, a hole at `(3, 4)` on the top face projects to `(W - 3, 4)` in the bottom view.

- **Rotated underside view:** also offer the same bottom view rotated 180 degrees in the view plane, matching a playfield lifted and turned end-for-end in the cabinet:

```text
[ u_r ]   [  1  0  0  0 ] [ x ]
[ v_r ] = [  0 -1  0  L ] [ y ]
[ w_r ]   [  0  0 -1 -t ] [ z ]
[  1  ]   [  0  0  0  1 ] [ 1 ]
```

So `(u_r, v_r) = (W - u_b, L - v_b) = (x, L - y)` with the same depth `w_r = w_b`.

The datum remains D for both views. In the mirrored bottom view D projects to `(W, 0)`; in the rotated bottom view D projects to `(0, L)`. Draw the datum marker at its projected location rather than moving the origin. Parts on the underside still store `placement.rotation` in the top-view board frame; the reflection flips handedness visually, so do not negate the stored rotation.

Bottom-face holes and cutouts (with `face: "bottom"`) use the same stored board/profile coordinates and go through the same placement and bottom-view transforms; they must line up with the bottom view. Never pre-mirror their stored coordinates.

### Ghost layer

Each view draws the opposite face's parts as a dimmed outline **behind** the active face:

- The ghost layer is **on by default in the bottom view and off in the top view**, with a toggle next to the Grid and Dimensions controls.
- Ghosts use the same view transform as everything else (including the mirror and rotated underside transforms), so they always line up with the active face. **Text is never mirrored in any view.**
- Through holes and cutouts are drawn solid in both views (not hidden or dashed as ghosts), because they pass through the board and are visible from either face.
- Ghosts cannot be selected, dragged or edited. Hovering or tapping a ghost shows the part id.
- Ghosts are display only: never saved in the project, never included in DXF/NC output, and optional on printed drawings (a print option controls whether they appear).
- Active parts must stay clearly readable over ghosts by **line style as well as color** (for example solid heavier strokes for active parts and dashed, thinner strokes for ghosts), so the views also work in black-and-white prints.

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
- `source` — required on every non-null Measure, exactly one of:
  - `"placeholder"` — assumed, drawn from v1 migration, or otherwise unverified.
  - `"design"` — a dimension the designer chose for the design.
  - `"datasheet"` — from a manufacturer drawing/datasheet; **`reference` is required**.
  - `"measured"` — from a physical measurement; **`reference` is required**.
- `reference` — required for `datasheet` and `measured`; optional for `design`/`placeholder`.
- `tolerance` — optional ± value in the same unit.
- `note` — optional context.

**Nulls mean unknown.** A whole geometry block (`footprint`, `mounting`, `clearance`, `movingEnvelope`) may be `null` when unknown. Inside a partially known block, an unknown member may also be `null`; any block containing a `null` member is incomplete and behaves like an unknown block. Null is not a source. Unknown is never treated as 0: `placement.x`, `placement.y` and `placement.rotation` must all be known for a transform, and a missing or null one yields an unknown transform (geometry helpers return `null`, and validation skips off-playfield/containment checks rather than assuming 0).

**An empty list means confirmed none.** `holes: []`, `cutouts: []`, or `clearance.shapes: []` means the designer confirmed there are no such features; it is not the same as `null` (unknown).

Bare numbers or unknown sources in geometry fields are validation errors; they must not default silently to placeholder. Non-dimensional configuration values remain plain numbers/strings: channel numbers, `pulseMs`, `addScore`, ball counts, `version`, IDs and tags. **Migrated v1 values stay `placeholder` until the user confirms them.** Rotation keeps its source like any other Measure.

### Where each source is allowed

`design` is allowed in DXF/NC only for the places listed below. Purchased-part geometry must be `datasheet` or `measured`; board thickness must be `datasheet` or `measured` as well.

| Use | `placeholder` | `design` | `datasheet` | `measured` | `null` |
| --- | --- | --- | --- | --- | --- |
| Board outline | blocked | allowed | allowed | allowed | unknown, blocked |
| Placement `x`, `y`, rotation | blocked | allowed | allowed | allowed | unknown, blocked |
| Custom profile geometry (`make: "custom"`) | blocked | allowed | allowed | allowed | unknown, blocked |
| Purchased profile geometry (`make: "purchased"`) | blocked | **blocked** | allowed | allowed | unknown, blocked |
| Board thickness | blocked | **blocked** | allowed | allowed | unknown, blocked |

### Fabrication gate

**Nothing marked `placeholder` may ever reach DXF or NC output** (including drilling/cutout schedules, toolpaths, or any fabrication export). The fabrication check runs `validateV2()` first and reports every validation error as a blocker, so an invalid project can never be fabrication-ready. Before producing any fabrication artifact, the exporter must inspect every Measure and block that contributes to the output:

- Any `placeholder` Measure blocks the entire operation with a clear error naming each blocking dimension path (for example `board.thickness`, `parts.bumper_1.overrides.footprint.diameter`).
- `design` is accepted only for board outline, placement, rotation and geometry of `custom` profiles. A `design` Measure in purchased-part geometry or in board thickness blocks fabrication.
- `datasheet` and `measured` Measures are eligible after normal geometry validation, and must carry a `reference`.
- A `null` block or `null` member means unknown: it blocks fabrication output and causes clearance checks to report **"not checked"** for that aspect rather than passing silently.
- Missing or unknown sources are validation errors and also block output.
- No partial files are written when blocked.
- MPF export is a runtime configuration export, not a fabrication operation; placeholder geometry does not by itself block MPF export (unsupported part types do, below).

## Catalog profiles

Profiles live under `catalog.profiles` as a map from profile id to profile object. A profile describes one reusable physical device type; a part instance references a profile and adds placement, wiring and optional overrides.

```json
{
  "type": "flipper",
  "label": "Standard 3 in flipper",
  "make": "purchased",
  "origin": "pivot",
  "capabilities": { "switch": true, "coil": true, "light": false },
  "footprint": { "shape": "polygon", "points": [Point, ...] },
  "mounting": { "holes": [Hole], "cutouts": [Cutout] },
  "clearance": { "shapes": [ClearanceShape] },
  "movingEnvelope": { "kind": "sweep", "pivot": Point, "restAngle": Measure, "raisedAngle": Measure, "radius": Measure }
}
```

Profile fields:

- `type` — device type: existing v1 types (`flipper`, `bumper`, `plunger`, `trough`, `button`) and v2 catalog types (`slingshot`, `target`, `rollover`, and later profiles such as lamps, ramps, magnets; unsupported types remain valid project data even when export is blocked).
- `label` — human-readable name.
- `make` — required, `"purchased"` or `"custom"`. Purchased profiles may only use `datasheet`/`measured` geometry for fabrication; custom profiles may use `design` geometry as well.
- `origin` — profile-local origin convention (`"center"`, `"pivot"`, `"mounting_center"`, `"reference"`). Profile-local geometry is measured from this origin.
- `capabilities` — booleans for channels the profile can have: `switch`, `coil`, `light`. `true` means the profile may use that channel, not that a part must use it; `false` forbids it. Required channels come only from the part type.
- `footprint` — static occupied shape on the board face, or `null` when unknown.
- `mounting` — `{ "holes": [...], "cutouts": [...] }`, or `null` when unknown. Mounting is separate from the footprint.
- `clearance` — `{ "shapes": [...] }`, or `null` when unknown. Clearance is separate from both footprint and mounting.
- `movingEnvelope` — `{ "kind": "none" }`, a `sweep` object, or `null` when unknown/not checked. Moving envelope is separate from the static footprint.

**Do not merge these four blocks.** Footprint is the static occupied area; mounting holds holes/cutouts/fasteners; clearance holds keep-out/service envelopes; moving envelope holds swept motion. When a block is `null`, clearance checks show "not checked" and fabrication is blocked.

Profile lookups are own-property lookups only; inherited names such as `__proto__` are treated as an unknown profile.

**Profiles have no export-support field.** MPF export support is decided by an app-owned table keyed by part type, not by the project file; see the export section below. A project file can never grant export support.

### Shape anchors

Every shape declares its anchor explicitly through its geometry:

- **Circle:** anchored at its center, `(x, y)` offset from the profile origin (Measures; omitted means `(0, 0)`, an explicit `null` is unknown); `diameter` is a Measure.
- **Rect:** anchored at its center, with its own `(x, y)` offset from the profile origin (Measures; omitted means `(0, 0)`, an explicit `null` is unknown); `width` runs along local x and `length` along local y. The rectangle is centered on that offset, not on a corner.
- **Polygon:** vertex coordinates are relative to the profile origin; the profile origin is the anchor (no implicit centering). Vertices are listed counter-clockwise in the profile-local frame, the first point is not repeated, and the polygon must not self-intersect. Stored profile polygons are always CCW; `placement.mirror: true` reflects local x and reverses winding (CCW becomes CW), so exporters must restore CCW winding by reversing vertex order after the mirror transform before any offset calculation or DXF/NC output.
- **Hole:** center anchor `(x, y)` relative to the profile origin; `diameter` and, for blind holes, `depth` are Measures. A hole has `face`: `"top"` or `"bottom"` (defaults to the part's `placement.face`), identifying the face it is cut from. A hole's `kind` is `"through"`, `"blind"` or `"stud"`:
  - `through` holes have **no `depth`**; they extend through the full board thickness and use `board.thickness` (which therefore must be `datasheet` or `measured` for fabrication). `face` still records the cut/entry face.
  - `blind` holes require a `depth` Measure measured from `face`: from `z = 0` downward for `top`, or from `z = -thickness` upward for `bottom`.
  - `stud` holes/fasteners have no drilling depth.
- **Cutouts:** use the same shape anchors as footprint shapes (circle/rect/polygon), relative to the profile origin. A cutout has `id`, `shape`, and `face`: `"top"` or `"bottom"` (defaults to `placement.face`). With no `depth`, it is a through cutout using `board.thickness`; with `depth`, it is blind and the depth is measured from `face`.

**Mounting validation:** holes and cutouts are checked in board coordinates for each placed part. Every point of a hole or cutout must lie inside the actual board outline (for a polygon outline, inside the polygon, not only inside its bounding box). A blind hole or cutout depth must be strictly less than a known board thickness. Hole and cutout ids must be unique within one mounting block. Checks whose inputs are unknown (missing placement/rotation, null thickness or null dimensions) are skipped.
- **Clearance shapes:** use the same shape anchors as footprint shapes, relative to the profile origin; clearance shapes do not have a cut face.
- **Sweep envelope:** anchored at `pivot` (`pivot.x`, `pivot.y` Measures relative to the profile origin). Angles are degrees counter-clockwise from local `+x`, with `radius` measured from the pivot; the sweep runs from `restAngle` to `raisedAngle`. `sweepDirection` follows the angular order from rest to raised.
- **Flipper footprint:** the footprint is the **bat at rest, starting at the pivot**. The profile origin is the pivot; the bat's base starts at the pivot and extends along the rest pose (using a polygon at rest, not a centered rect). A static footprint for a flipper starts at the pivot rather than being centered on it.

### Unknown geometry must still draw

Unknown or incomplete geometry must still draw as a dashed **"unverified"** shape in every view. Upgrading must never make a part disappear.

- Flippers with a null footprint draw the bat at rest from the known sweep `radius` and `restAngle` (as a dashed unverified shape).
- Other parts draw whatever dimensions are known (for example a bumper's known diameter circle, or a partial rect width) as a dashed unverified outline.
- If no usable dimension is known, or the part has no placement, draw a marker at the origin (the placement point, or the board datum `(0, 0)` when placement is absent) with the part id.
- Unverified shapes remain selectable as parts and keep the part id visible. They differ visually from ghost layers (ghosts are opposite-face outlines) and still block fabrication and clearance checks ("not checked").

### Placement, rotation and mirror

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
    "face": "top",
    "mirror": false
  },
  "switch": 1,
  "mainCoil": 1,
  "holdCoil": 2,
  "pulseMs": 20
}
```

- `placement` is required for any part with board geometry; logical-only parts such as the v1 `button` may omit it or set it to `null` (migration preserves absence rather than inventing coordinates). A part with no placement is not on the board.
- `placement.x`, `placement.y` are positions of the profile origin in the board frame (Measures). `placement.x`, `placement.y` and `placement.rotation` must all be known to place geometry; a missing or null value makes the transform unknown (never 0) and validation skips off-playfield/containment checks for that part.
- `placement.rotation` is a Measure in degrees, counter-clockwise when viewed from the top (+z), about the profile origin. `0` aligns profile `+x/+y` with board `+x/+y`. Rotation keeps its source (`design`, `placeholder`, `datasheet`, or `measured`).
- `placement.face` is `"top"` (default) or `"bottom"`. Bottom-face geometry still uses board `x/y` and negative `z`; display mirroring happens only in the view transform.
- `placement.mirror` is a boolean (default `false`). When `true`, **reflect local x before rotation**, then rotate and translate:

```text
[ x_b ]   [ cos(r)  -sin(r) ] [ s  0 ] [ x_l ]   [ placement.x ]
[ y_b ] = [ sin(r)   cos(r) ] [ 0  1 ] [ y_l ] + [ placement.y ]
```

  where `s = -1` when `mirror` is true and `s = +1` otherwise. The reflection applies to **all four blocks** — footprint, mounting, clearance and moving envelope — including the sweep envelope. For a sweep, the pivot's local x is negated, every swept point is reflected in local x before rotation, and the sweep direction reverses (angles map as `θ → 180° - θ` mod 360). Mirror reflection also reverses polygon winding (CCW becomes CW); exporters must restore CCW winding after applying the transform before writing DXF/NC or computing offsets. `placement.mirror` is saved in the project as part of the placement. Validation warns when a left flipper is mirrored or a right flipper is not.
- `overrides` is optional. Each named block (`footprint`, `mounting`, `clearance`, `movingEnvelope`) replaces the profile's whole block for that instance; blocks are not deep-merged. Unspecified blocks inherit from the profile. This keeps shared profiles immutable and makes per-part deviations explicit.
- A part with no `placement` is not on the board: its profile/override geometry does not block fabrication (logical-only parts such as v1 buttons use this).
- Wiring fields (`switch`, `coil`, `light`, `mainCoil`, `holdCoil`, `pulseMs`, trough `switches`, button `tag`, flipper `side`) remain part-level values with the same constraints as v1. Required channels come only from the part type; profile capabilities may forbid a channel when `false`, but a `true` capability does not require the part to use that channel.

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

### Scoring rules

A v2 rule keeps the v1 shape:

```json
{ "id": "slingshot_left_score", "when": "slingshot_left", "addScore": 100 }
```

- `when` must name a part of type `bumper`, `slingshot`, `target` or `rollover`; v1 remains bumper-only.
- One rule per part. A scoring part may have no rule, in which case it does not score; Properties shows **Add points** and the rule can be added or removed there.
- `addScore` is a nonnegative safe integer. New slingshots, targets and rollovers get a default rule worth 100 points, and duplicates copy their source part's rule.
- MPF export maps each rule to the part's real switch event: `s_<id>_active` for bumpers, targets and rollovers, and `s_<id>_switch_active` for slingshots. A scoring part with a `light` also flashes that light on switch hit.

### Shooter lane

The shooter lane is the strip beside the plunger: its left guide line is `0.125 in` left of the plunger footprint and it runs from the bottom of the board to 75% of the board length. The lane follows the plunger, so moving the plunger moves it.

- Automatic placement for new and duplicated parts never lands in the shooter lane.
- A part whose footprint overlaps the shooter lane produces a warning, not an error; warnings do not block export or editing.
- Part labels stay inside the board and do not cross the shooter lane line, and labels do not overlap each other.

### Starter flipper tip check with mirror

The v1 starter flippers are `batLength = 3`, `restAngle = -30°`; migrate the right flipper with `placement.mirror: true`. The local bat-at-rest direction is `(3 cos(-30°), 3 sin(-30°)) = (2.598..., -1.5)`.

| Part | `placement` | `mirror` | Tip calculation | Rounded tip (nearest 1/16") |
| --- | --- | --- | --- | --- |
| `left` | `(5.875, 8.5)`, rotation 0 | `false` | `(5.875 + 2.598..., 8.5 - 1.5) = (8.473..., 7)` | `(8 1/2", 7")` |
| `right` | `(12.625, 8.5)`, rotation 0 | `true` | reflect x: `(-2.598..., -1.5)` → `(12.625 - 2.598..., 8.5 - 1.5) = (10.027..., 7)` | `(10", 7")` |

These match `flipperTip()` rounded to the 1/16" display grid (`left` tip x `8.473...` rounds to `8 1/2"`, `right` tip x `10.027...` rounds to `10"`, both y `7"`).

## MPF export: app-owned type table, unsupported types block

MPF export support is decided by an **app-owned table keyed by part type**, not by the project file. Profiles contain no `mpf` block, and a project file can never grant, widen or override export support. The app table is the single authority (for example):

| Part type | Export support | Notes |
| --- | --- | --- |
| `flipper`, `bumper`, `plunger`, `trough`, `button` | supported | existing v1 mappings; must stay `smart_virtual` |
| `slingshot`, `target`, `rollover` | supported in the #6 build | only after each type has an MPF test proving its mapping |
| any other type | unsupported | export is blocked with the reason from the app table |

Before generating any MPF files, the v2 exporter resolves every part's type against the app table.

- If a part has an unsupported type, an unknown type, no profile, or an unknown profile, the **entire** export fails before writing files.
- The error must name each blocking part id, type, profile id and the app table's reason, for example: `MPF export blocked: slingshot_left (slingshot, profile slingshot_standard): MPF export for type "slingshot" is not enabled in this build`.
- Unsupported parts are never filtered out, replaced or guessed at. They remain fully present in the project, rendering, editing, save/reopen and round-trip.
- Slingshots, standup targets and rollover lanes get MPF export in the #6 build; each type entry is enabled only after an MPF test proves that mapping. Until such a test lands, the app table marks that type unsupported and blocks export.
- Export must still be `smart_virtual`; no v2 export path may add physical outputs.

## v1 to v2 migration

Migration is deterministic, one-way, and accepts only a valid v1 project (`validate()` returns no errors). All existing IDs are preserved.

1. **Envelope**
   - Set `format: "pinflow-machine"`, `version: 2`, keep `name`, `units: "in"`.
   - Keep `game` unchanged.
   - Build `board`:
     - `datum: "top-bottom-left"`.
     - Copy v1 `origin` text into `board.datumNote` if present.
     - Map v1 `playfield.width`/`length` to `board.outline = { "kind": "rect", "width": Measure, "length": Measure }`; both Measures use `source: "placeholder"` with a migration note and the rectangle starts at `(0, 0)`.
     - Set `board.thickness` to `null` (unknown) until the user enters and confirms a thickness. Migration never invents a thickness.
   - Remove top-level v1 `playfield`.
2. **IDs and rules**
   - Keep every part `id`, every rule `id`, every part order and rule order.
   - Keep all switch, coil and light channel numbers, `pulseMs`, `tag`, `side` and `switches` arrays unchanged.
   - Keep `rules` in the v1 shape (`id`, `when`, `addScore`); existing derived switch ids and rule targets remain valid.
   - Keep `initialState.activeSwitches` values unchanged.
   - Do not create, split, merge or delete parts or rules.
3. **Legacy profiles must not invent geometry**
   - Add deterministic legacy profiles to `catalog.profiles`: `legacy_bumper_v1`, `legacy_flipper_v1`, `legacy_plunger_v1`, `legacy_trough_v1`, `legacy_button_v1` (only those used by the project).
   - Each legacy profile has `make: "purchased"` until the user confirms otherwise and the `origin` conventions from the table below. Profiles carry no export-support fields; the existing v1-supported part types remain supported through the app-owned export table.
   - **Unknown blocks are `null`, not placeholder shapes.** Never add a pivot hole, clearance circle, mounting array or invented bat width. Known v1 measurements are carried as `placeholder` Measures; unknown members inside a block are `null`. The migrated blocks are:

     | Type | `footprint` | `mounting` | `clearance` | `movingEnvelope` |
     | --- | --- | --- | --- | --- |
     | bumper | circle diameter from v1 `diameter` (placeholder) | `null` | `null` | `null` |
     | flipper | `null` (bat width/outline unknown) | `null` | `null` | sweep: pivot at origin, `restAngle` from v1, `radius` from v1 `batLength` (placeholder), `raisedAngle: null` |
     | plunger | rect width from v1 `laneWidth` (placeholder), length `null` | `null` | `null` | `null` |
     | trough | rect width from v1 `drainWidth` (placeholder), length `null` | `null` | `null` | `null` |
     | button | `null` | `null` | `null` | `null` |

   - Legacy profile capabilities start from the type defaults and are widened to `true` for every channel actually used by the migrated v1 parts of that type (for example a button with a light or a plunger with a coil). Migrated profiles remain `make: "purchased"` until confirmed.
   - If multiple v1 parts of one type differ, copy the differing blocks into those parts' `overrides` with the same placeholder/null discipline instead of changing the legacy profile.
4. **Placement and mirror**
   - If the v1 part has `x`/`y`, create `placement` with `x` and `y` as `placeholder` Measures preserving the exact values, `rotation` as a `placeholder` Measure at `0`, `face: "top"`, and `mirror: false`.
   - Set `placement.mirror: true` for v1 **right** flippers (`side: "right"`); left flippers stay `mirror: false`.
   - Parts without `x`/`y` (for example `button`) omit `placement`.
   - Every migrated Measure uses `source: "placeholder"`; no v1 value is promoted to `design`, `datasheet` or `measured` automatically. A user must explicitly confirm/change sources before fabrication export.
5. **Post-migration validation**
   - The migrated project must pass v2 validation and keep all ids identical to the v1 source.
   - Migration is deterministic: the same v1 input always produces the same v2 JSON.
   - Upgrading must never make a part disappear: unknown geometry still renders as a dashed "unverified" shape or an origin marker as described above.
   - v2 is not downgraded to v1; there is no reverse migration in this design.

## Examples

- [examples/tiny-table-v2.json](examples/tiny-table-v2.json) — the starter table migrated from v1. All part and rule ids match `projects/tiny-table.json`; `bumper_1`, `bumper_2`, `bumper_3`, `plunger`, `trough`, `start`, `left` and `right` are unchanged, rules and `initialState` are unchanged. Board outline and part placements are placeholder Measures, `board.thickness` is `null`, unknown blocks are `null` (no pivot hole, no fabricated clearances), and the right flipper has `placement.mirror: true`. All profiles are `make: "purchased"` and carry no export-support fields; export support comes from the app-owned part-type table.
- [examples/slingshot-target-lane-v2.json](examples/slingshot-target-lane-v2.json) — an original design using `slingshot_left`, `slingshot_right`, `target_left`, `target_right` and `rollover_lane`, each with a scoring rule, plus `bumper_1`. Board outline, placements and rotations use `source: "design"`; the slingshot profile is `make: "custom"` with `design` geometry and a CCW footprint polygon; purchased profiles use placeholder geometry with through holes that have no `depth` and face fields (`top` or `bottom` as appropriate), and the flipper clearance is `null`. Profiles have no `mpf` blocks; slingshot, target and rollover export support is supplied by the app-owned table for the #6 build (each mapping must be proven by an MPF test before release).

## Decisions

- Mirror about the fore-aft centerline. Also offer the same view rotated 180 degrees, which matches a playfield lifted in the cabinet.
- Board thickness is `null` on migration until entered.
- Rectangles and simple polygons now; curves later.
- Profiles stay embedded in each project; a shared library comes later.
- `datasheet` and `measured` require a `reference`. Rotation keeps its source.
- Sweep envelope only for now; other moving parts use `null`.
- Slingshots, targets and rollovers get MPF export in the #6 build, each proven by an MPF test.
- Upgrading is an explicit button that downloads a v1 backup first.
