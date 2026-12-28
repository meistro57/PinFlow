# Project format, version 1

One JSON file per machine. `js/domain/machine.js` is the authority on what is valid; [`projects/tiny-table.json`](../projects/tiny-table.json) is a complete example.

| Key | Meaning |
| --- | --- |
| `format`, `version` | `"pinflow-machine"`, `1`. Anything else is refused. |
| `name` | Non-empty machine name |
| `units`, `origin` | `units` must be `"in"`; `origin` is for readers. Lengths are always inches, measured from the bottom-left corner of the playfield. |
| `playfield` | `width`, `length` |
| `game` | `ballsPerGame`, `ballsInstalled` |
| `parts` | Devices: placement plus wiring numbers |
| `rules` | Scoring, kept apart from the parts |
| `initialState` | `activeSwitches`: switch ids closed at power-up |

## Ids

Part and rule ids are lowercase letters, digits and underscores, starting with a letter. Ids are stable names. Switch, coil and light numbers are wiring, unique within their kind.

## Parts

| `type` | Fields besides `id` and `type` | Switch ids |
| --- | --- | --- |
| `flipper` | `side`, `x`, `y`, `batLength`, `restAngle`, `switch`, `mainCoil`, `holdCoil`, `pulseMs` | `<id>_flipper` |
| `bumper` | `x`, `y`, `diameter`, `switch`, `coil`, `light`, `pulseMs` | `<id>` |
| `plunger` | `x`, `y`, `laneWidth`, `switch` | `<id>_lane` |
| `trough` | `x`, `y`, `drainWidth`, `switches`, `coil`, `pulseMs` | `<id>_1`, `<id>_2`, ... |
| `button` | `tag`, `switch` | `<id>` |

A machine needs exactly one plunger, one trough and a button tagged `start`.

## Validation limits

Validation is fail-closed: malformed entries return errors instead of throwing, and any error blocks MPF export.

- Every part and rule must be an object; `parts`, `rules`, `trough.switches` and `initialState.activeSwitches` must be arrays of the expected element types.
- Playfield dimensions must be positive finite numbers of at most 120 inches (10'-0"). `x`, `y` and `restAngle` must be finite numbers; `diameter`, `batLength`, `laneWidth` and `drainWidth` must be finite and greater than zero.
- `pulseMs` must be a whole number from 1 to 1000 ms. This is a configuration syntax bound, not a hardware rating.
- `addScore` and channel numbers (switch, coil, light) must be nonnegative safe integers. Numbers must be unique within switch, coil and light kinds.
- `game.ballsPerGame` and `game.ballsInstalled` must be positive safe integers.

## Initial state

`activeSwitches` entries must be unique known switch ids. When `ballsInstalled` is positive, at least one trough switch must start closed, and the number of closed trough switches cannot exceed `ballsInstalled` or the trough's switch count. Partial trough occupancy (fewer closed trough switches than installed balls, for example a ball starting in the shooter lane) is allowed but produces a warning; the starter configuration expects all installed balls closed in the trough.

## Rules

`{ "id": "bumper_1_score", "when": "bumper_1", "addScore": 100 }`

`when` must name a bumper, with one rule per bumper. Nothing else is supported yet, and unsupported rules are refused, not guessed at.

## MPF mapping

Switches export as `s_<switch id>`, coils as `c_...`, lights as `l_...`. Rules become a `variable_player` in the `base` mode. `initialState` becomes `virtual_platform_start_active_switches`. The export always sets `hardware: platform: smart_virtual`.
