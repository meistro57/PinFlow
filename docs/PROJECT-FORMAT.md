# Project format, version 1

One JSON file per machine. `js/domain/machine.js` is the authority on what is valid; [`projects/tiny-table.json`](../projects/tiny-table.json) is a complete example.

| Key | Meaning |
| --- | --- |
| `format`, `version` | `"pinflow-machine"`, `1`. Anything else is refused. |
| `name` | Machine name |
| `units`, `origin` | For readers. Lengths are always inches, measured from the bottom-left corner of the playfield. |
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

## Rules

`{ "id": "bumper_1_score", "when": "bumper_1", "addScore": 100 }`

`when` must name a bumper, with one rule per bumper. Nothing else is supported yet, and unsupported rules are refused, not guessed at.

## MPF mapping

Switches export as `s_<switch id>`, coils as `c_...`, lights as `l_...`. Rules become a `variable_player` in the `base` mode. `initialState` becomes `virtual_platform_start_active_switches`. The export always sets `hardware: platform: smart_virtual`.
