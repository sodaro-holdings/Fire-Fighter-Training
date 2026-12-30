# Fireground rules (beta)

Every rule the game uses, with its value and status. **Status** follows the
[feedback log](feedback-log.md):

- **Verified**: checked against an SOG, NFPA standard, regulation or course material, with the source named.
- **Checking**: based on fire-service material, but someone still has to confirm it against the source text.
- **Game assumption**: a number chosen to make the game playable. Tell us if it feels wrong.

Values live in `RULES` at the top of [`game/engine.js`](../game/engine.js).

## The incident

| Rule | In the game | Status |
|---|---|---|
| Building | Single-story ranch home, 10 rooms, 48 areas (6 × 8 grid) with a yard around it. Side A is the street. | Game assumption |
| Time | One turn is about one minute. Each crew has **4 actions** per turn. | Game assumption |
| Pre-burn | The fire grows for 3 turns before the first crew arrives. | Game assumption |
| Where it starts | Random: kitchen, living room, a bedroom, den or garage. | Game assumption |
| Occupants | 0 to 3 at random (or pick 0 to 4). About 60% are placed in bedrooms. | Game assumption; local data welcome |
| Dispatch count | Dispatch's occupant count is wrong or "unknown" about 40% of the time. Search everything anyway. | Game assumption |

## Fire and smoke

| Rule | In the game | Status |
|---|---|---|
| Spread | Fire makes smoke next to it; smoke next to fire can ignite. Fire and smoke only pass through open doors, archways and broken windows. | Game assumption |
| Ventilation | Every opening to the outside raises the chance smoke ignites (16% base, +7% per opening, up to 45%). | Checking: UL FSRI ventilation research, the direction is right; numbers are ours |
| Door control | A closed door holds fire and smoke back. After **5 turns** of fire against it, it burns through. | Checking: the principle is from UL FSRI door-control research; the time is a game assumption |
| Windows | A window fails after **3 turns** of fire against it. Taking a window opens it to air. | Game assumption |
| Rollover and flashover | If half or more of a room is on fire and has burned for 3 or more turns, rollover shows first (orange outline). If nothing changes by the next turn, the whole room flashes over and any crew inside goes down. | Checking: fire-behavior training material (rollover as a flashover warning sign) |
| Gas cooling | Water on fire in a room during the turn stops the rollover. | Checking: gas cooling as taught in fire-behavior courses |
| Structure | Every burning area adds 1 damage per turn. Structural warning at 60%; **collapse at 150** ends the game. | Game assumption |

## Crews

| Rule | In the game | Status |
|---|---|---|
| Roles | Engine 1: attack line. Ladder 1: primary search. Engine 2: rapid intervention crew (RIC). | Game assumption |
| Moves | 1 action per area; +1 through a window; +1 while carrying. Forcing a locked or heavy door: 2. Crews can't enter an area that's on fire. | Game assumption |
| Hose line | The line is stretched when Engine 1 enters; it reaches **11 areas** past the entry point. Water knocks fire down to smoke, or clears smoke. | Game assumption |
| Search | Entering an area searches it; a search action checks the neighboring areas in the same room. | Game assumption |
| Air | A full bottle is **20 units**. Inside, a crew uses 1 per turn, or 2 when working hard (water, forcing, carrying). Bottles are changed outside (2 actions). | Game assumption |
| Low-air alarm | At **7 of 20** (about a third). Out of air means a mayday. | Checking: NFPA 1981 (2013 edition onward) sets the end-of-service alarm at 33% of full; confirm against the standard |
| Heat | If fire reaches a crew's area, it backs out to where it came from if it can. Engine 1 holds its area with the line. Otherwise the crew goes down. | Game assumption |
| Two in, two out | The coordinated Auto IC keeps the RIC outside until a crew is down. | Checking: OSHA 29 CFR 1910.134(g)(4) |
| Second alarm | Engine 3 arrives at **minute 8** and stages outside as the new RIC. Once no mayday is running, Engine 2 hands over and joins the search, so a RIC is always outside while crews are in. | Arrival time: game assumption. Handover: Checking against OSHA 29 CFR 1910.134(g)(4) and the department's SOG |
| Mayday | A downed crew must be packaged (2 actions) and carried out within **5 turns**, or the game ends with a firefighter lost. Time runs faster if the area is on fire. | Game assumption |

## Victims and endings

| Rule | In the game | Status |
|---|---|---|
| Tenability | A victim survives **7 turns** in smoke. Fire in their area is fatal. | Game assumption |
| Rescue | Carry the victim to any outside area; they go to EMS. | Game assumption |
| Fire under control | No fire left, search complete, nobody inside, no mayday. | Game assumption |
| All clear | Search complete, nobody inside and no mayday: you may go defensive even while it burns. | Verified (design): feedback log #1 |
| Collapse | Structural damage reaches 150. | Game assumption |
| Firefighter lost | A mayday isn't resolved in time. | Game assumption |
| Extended operations | The 60-minute limit is reached. | Game assumption |

## Benchmark (December 30, 2026)

`node tools/benchmark.js 500`: the built-in Auto IC plays 500 incidents (seeds 1 to 500) with each strategy. The same seed always gives the same incident. Both strategies get the second alarm.

| Auto IC strategy | Fire under control | Firefighter lost | Occupants rescued | Average minutes |
|---|---|---|---|---|
| Coordinated (rooms and victims assigned, RIC held outside, handover to Engine 3) | 498 | 2 | 757 of 827 (92%) | 12.9 |
| Independent (every crew searches on its own, no RIC held back) | 497 | 2 | 772 of 827 (93%) | 10.4 |

No game ended unfinished or by the time limit. In all 500 coordinated games there was never a turn with crews inside and no RIC outside (outside of a running mayday).

### How the Auto IC got here (same seeds 1 to 500, coordinated)

| Version | Firefighters lost | Maydays | Occupants rescued | Average minutes |
|---|---|---|---|---|
| First beta | 32 | 42 | 726 | 14.6 |
| Cools rollover rooms first (from the doorway when it can) | 2 | 12 | 752 | 15.2 |
| Second alarm: Engine 3 takes over RIC, Engine 2 searches | 2 | 2 | 757 | 12.9 |

Tried and **not** kept, because none made the coordinated Auto IC faster with the RIC held outside: a coverage-based search route (17.0 min), searching smoke-filled areas and bedrooms first (16.6 min), Engine 1 searching when it can't reach the fire that turn (15.2 min), dropping door control, and not letting Engine 1 hold rooms. Releasing Engine 2 to search after knockdown *without* a replacement RIC was faster (11.7 min) but breaks two in, two out, so it isn't in the game.

The independent strategy is still faster because it never holds a crew back. That's the trade the game is meant to show.

## Next steps

1. Instructors check the "Checking" rows against the source text, and the results go in the feedback log.
2. Add layouts from local building types: two-story, mobile home, strip commercial.
3. Add an AI incident commander seat over the same rules (`legalActions` and `act` in `engine.js`), plus a reviewer that only uses verified feedback-log entries.
