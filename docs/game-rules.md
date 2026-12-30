# Fireground rules (beta)

Every rule the game uses, with its value and status. **Status** follows the
[feedback log](feedback-log.md):

- **Verified**: checked against an SOG, NFPA standard, regulation or course material, with the source named.
- **Checking**: based on fire-service material, but someone still has to confirm it against the source text.
- **Game assumption**: a number chosen to make the game playable. Tell us if it feels wrong.

Values live in `RULES` at the top of [`game/engine.js`](../game/engine.js). Buildings live in `LAYOUTS`
below it; a building can override a value with its own `rules`.

## The incident

| Rule | In the game | Status |
|---|---|---|
| Building | Ranch home (default), mobile home or two-story home. See [Buildings](#buildings). Side A is the street. | Game assumption |
| Time | One turn is about one minute. Each crew has **4 actions** per turn. | Game assumption |
| Pre-burn | The fire grows for 3 turns before the first crew arrives. | Game assumption |
| Where it starts | Random. Ranch: kitchen, living room, a bedroom, den or garage. Mobile home: kitchen, living room, a bedroom or utility room. Two-story: kitchen, living, dining or family room, or a bedroom. | Game assumption |
| Occupants | 0 to 3 at random (or pick 0 to 4). About 60% are placed in bedrooms. | Game assumption; local data welcome |
| Dispatch count | Dispatch's occupant count is wrong or "unknown" about 40% of the time. Search everything anyway. | Game assumption |

## Buildings

Numbers on this page are for the ranch unless a row says otherwise.

| Building | In the game | Status |
|---|---|---|
| Ranch home | Single story, 10 rooms, 48 areas (8 × 6). Four outside doors, four windows. | Game assumption |
| Mobile home | Single-wide, 9 rooms, 70 areas (14 × 5). One hallway along the rear wall, bedrooms at both ends, both outside doors on Side A. Each bedroom has a window crews can use. | Game assumption; local floor plans welcome |
| Two-story home | 12 rooms, 70 areas (two floors of 7 × 5) joined by one open stairwell. All four bedrooms are upstairs. | Game assumption |

### Mobile home: values that differ

| Rule | Mobile home | Ranch | Status |
|---|---|---|---|
| Fire fills a clear area next to it with smoke | 70% a turn | 60% | Game assumption |
| Smoke drifts into a clear area next to it | 40% a turn | 30% | Game assumption |
| Smoke next to fire ignites, before ventilation | 22% a turn | 16% | Game assumption |
| Highest ignition chance | 55% a turn | 45% | Game assumption |
| Closed door burns through | 3 turns | 5 turns | Game assumption |
| Window fails | 2 turns | 3 turns | Game assumption |
| Collapse | 130 damage | 150 damage | Game assumption |

### Two-story home: stairs

| Rule | In the game | Status |
|---|---|---|
| Climbing or coming down | **2 actions** a flight; 3 while carrying | Game assumption |
| Smoke going up the stairs | 90% a turn, from smoke or fire at the bottom | Game assumption: the direction (heat and smoke rise) is ordinary fire behavior; the number is ours |
| Smoke going down the stairs | 10% a turn | Game assumption |
| Fire going up the stairs | Ignition chance × 1.5 | Game assumption |
| Fire going down the stairs | Ignition chance × 0.5 | Game assumption |
| Hose on the stairs | A flight uses 1 area of the 11-area reach | Game assumption |
| Upstairs windows | They fail and let in air like any other window, but crews can't use them. | Game assumption. Ladder and window rescue from the second floor is a later item. |
| Occupants | About 60% are placed in the four upstairs bedrooms | Game assumption |

## Fire and smoke

| Rule | In the game | Status |
|---|---|---|
| Spread | Fire fills a clear area next to it with smoke (60% a turn), and smoke drifts on (30% a turn); smoke next to fire can ignite. Fire and smoke only pass through open doors, archways and broken windows. | Game assumption |
| Ventilation | Every opening to the outside raises the chance smoke ignites (16% base, +7% per opening, up to 45%). | Checking: UL FSRI ventilation research, the direction is right; numbers are ours |
| Door control | A closed door holds fire and smoke back. After **5 turns** of fire against it, it burns through. | Checking: the principle is from UL FSRI door-control research; the time is a game assumption |
| Windows | A window fails after **3 turns** of fire against it. Taking a window opens it to air. | Game assumption |
| Rollover and flashover | If half or more of a room is on fire and has burned for 3 or more turns, rollover shows first (orange outline). If nothing changes by the next turn, the whole room flashes over and any crew inside goes down. | Checking: fire-behavior training material (rollover as a flashover warning sign) |
| Gas cooling | Water on **fire** in a room during the turn stops the rollover. Water on smoke doesn't. | Checking: gas cooling as taught in fire-behavior courses |
| Structure | Every burning area adds 1 damage per turn. Structural warning at 60%; **collapse at 150** ends the game. | Game assumption |

## Crews

| Rule | In the game | Status |
|---|---|---|
| Roles | Engine 1: attack line. Ladder 1: primary search. Engine 2: rapid intervention crew (RIC). | Game assumption |
| Moves | 1 action per area; +1 through a window; +1 while carrying. Forcing a locked or heavy door: 2. Crews can't enter an area that's on fire. | Game assumption |
| Hose line | The line is stretched when Engine 1 enters; it reaches **11 areas** past the entry point, measured along the shortest open route. If Engine 1 is at full stretch and can't reach the fire or its next search area, the Auto IC takes the line around another way or in through another opening. | Game assumption |
| Primary search | Entering an area searches it; a search action checks the neighboring areas in the same room. | Game assumption |
| Secondary search | **2 actions** for the whole room the crew is in. It's available once every area of that room that isn't on fire has had its primary. In this game the primary never misses anyone, so the secondary only confirms. | Game assumption |
| Air | A full bottle is **20 units**. Inside, a crew uses 1 per turn, or 2 when working hard (water, forcing, carrying). Bottles are changed outside (2 actions). | Game assumption |
| Low-air alarm | At **7 of 20** (about a third). Out of air means a mayday. | Checking: NFPA 1981 (2013 edition onward) sets the end-of-service alarm at 33% of full; confirm against the standard |
| Heat | If fire reaches a crew's area, the crew backs out to where it came from if it can. Otherwise it goes down. This applies to Engine 1 too. | Game assumption |
| Water and Engine 1 | See [the exact rule](#what-water-protects). | Game assumption |
| Two in, two out | A RIC should be outside whenever crews are inside. The game warns, records a violation and takes points off, but never blocks the move. See [the exact rule](#two-in-two-out). | The principle: Checking against OSHA 29 CFR 1910.134(g)(4). When it counts and what it costs: Game assumption |
| Second alarm | Engine 3 arrives at **minute 8** and stages outside as the new RIC. Once no mayday is running, Engine 2 hands over and joins the search, so a RIC is always outside while crews are in. | Arrival time: game assumption. Handover: Checking against OSHA 29 CFR 1910.134(g)(4) and the department's SOG |
| Mayday | A downed crew must be packaged (2 actions) and carried out within **5 turns**, or the game ends with a firefighter lost. Time runs faster if the area is on fire. | Game assumption |

### What water protects

Status: **Game assumption**.

1. When Engine 1 puts water on an area, that area can't catch fire from its neighbors during the next fire phase (`RULES.waterHolds` = 1). The map shows a blue outline until then.
2. After that fire phase the protection is gone. To keep it, Engine 1 has to put water there again, for the usual 1 action.
3. Only that area is protected. If Engine 1 waters the area ahead, its own area isn't covered.
4. It doesn't stop a flashover. A room showing rollover still needs gas cooling (water on fire in that room), or the whole room flashes and any crew inside goes down.
5. With no water on its own area, Engine 1 has no special protection: it's driven back or goes down like any other crew.

Before December 30, 2026, Engine 1 held its area automatically every time, for free.

### Two in, two out

Status: the principle is **Checking** (OSHA 29 CFR 1910.134(g)(4), and your department's SOG); how the game counts it is a **Game assumption**.

- **Violation:** a crew goes in with no able RIC outside, or crews are still inside with no RIC outside when the turn ends. That covers the first minutes before Engine 3 arrives, and any time after the RIC is committed.
- **Counted once per minute.** Each minute it goes on is one more violation.
- **Not a violation:** the RIC going in for a mayday; any crew going in for a mayday when no able RIC is left; crews already inside while a mayday is running.
- **What the player sees:** the move is marked before it's made, a warning appears, the radio log records it, and the review lists the minutes.
- The coordinated Auto IC never breaks the rule. The independent one does on purpose, as the contrast.

## Score

The review starts at 100 and takes points off. It never goes below 0. Every number is a **Game assumption**.

| What happened | Points off |
|---|---|
| Firefighter lost | 40 |
| Building collapsed | 20 |
| Time limit reached | 20 |
| Two in, two out broken | 10 for each minute |
| Mayday | 10 each |
| Occupant lost | 10 each |
| Primary search not completed | 10 |
| Crew still inside more than one turn after its low-air alarm | 5 each crew |

## Victims and endings

| Rule | In the game | Status |
|---|---|---|
| Tenability | A victim survives **7 turns** in smoke. Fire in their area is fatal. | Game assumption |
| Rescue | Carry the victim to any outside area; they go to EMS. | Game assumption |
| Fire under control | No fire left, search complete, nobody inside, no mayday. | Game assumption |
| All clear | A search milestone, not fire control. It's reached when every area that isn't on fire has had its primary and secondary search, every occupant is out or accounted for, and no mayday is running. The review gives the minute. You may then declare it and go defensive, even while it burns. If a burning area is knocked down first, it has to be searched too. | Ending: Verified (design), feedback log #1. Conditions: Game assumption, feedback log #10 |
| Collapse | Structural damage reaches 150. | Game assumption |
| Firefighter lost | A mayday isn't resolved in time. | Game assumption |
| Extended operations | The 60-minute limit is reached. | Game assumption |

## Benchmark (December 30, 2026, after the rule fixes)

`node tools/benchmark.js 500`: the built-in Auto IC plays 500 incidents (seeds 1 to 500) with each strategy. The same seed always gives the same incident. Both strategies get the second alarm.

| Auto IC strategy | Fire under control | Firefighter lost | Occupants rescued | Average minutes |
|---|---|---|---|---|
| Coordinated (rooms and victims assigned, RIC held outside, handover to Engine 3) | 497 | 2 | 755 of 827 (91%) | 13.0 |
| Independent (every crew searches on its own, no RIC held back) | 498 | 2 | 770 of 827 (93%) | 10.4 |

### Every building (seeds 1 to 500)

`node tools/benchmark.js 500 --layout all`

| Building | Strategy | Fire under control | All clear | Collapse | Firefighter lost | Occupants rescued | Maydays | Average minutes | Minutes with no RIC outside |
|---|---|---|---|---|---|---|---|---|---|
| Ranch home | Coordinated | 497 | 0 | 1 | 2 | 755 of 827 (91%) | 2 | 13.0 | 0 |
| Ranch home | Independent | 498 | 0 | 0 | 2 | 770 of 827 (93%) | 2 | 10.4 | 4,504 |
| Mobile home | Coordinated | 472 | 0 | 23 | 5 | 636 of 753 (84%) | 7 | 18.4 | 0 |
| Mobile home | Independent | 466 | 0 | 30 | 4 | 670 of 753 (89%) | 9 | 15.0 | 6,461 |
| Two-story home | Coordinated | 500 | 0 | 0 | 0 | 697 of 827 (84%) | 0 | 19.3 | 0 |
| Two-story home | Independent | 500 | 0 | 0 | 0 | 754 of 827 (91%) | 0 | 16.1 | 7,192 |

The mobile home is the hardest: fire spreads faster and one hallway serves the whole building. In the two-story home
the fire comes under control, but reaching the bedrooms takes longer, so fewer occupants are rescued.

No game ended unfinished or by the time limit. The coordinated strategy never broke two in, two out on any building.
The independent strategy breaks it in most minutes, because it holds no RIC back.

The all-clear column is 0 because the Auto IC puts the fire out before a secondary search is finished. A player who keeps
the fire small and searches each room twice can reach it on every building; `tests/` plays one such incident on each.

### How the Auto IC got here (same seeds 1 to 500, coordinated)

| Version | Firefighters lost | Maydays | Occupants rescued | Average minutes |
|---|---|---|---|---|
| First beta | 32 | 42 | 726 | 14.6 |
| Cools rollover rooms first (from the doorway when it can) | 2 | 12 | 752 | 15.2 |
| Second alarm: Engine 3 takes over RIC, Engine 2 searches | 2 | 2 | 757 | 12.9 |
| Rule fixes: full hose reach, limited water protection, secondary search | 2 | 2 | 755 | 13.0 |

The last row changes the rules as well as the Auto IC, so it isn't a like-for-like comparison with the rows above.

Tried and **not** kept, because none made the coordinated Auto IC faster with the RIC held outside: a coverage-based search route (17.0 min), searching smoke-filled areas and bedrooms first (16.6 min), Engine 1 searching when it can't reach the fire that turn (15.2 min), dropping door control, and not letting Engine 1 hold rooms. Those times were measured before the rule fixes. Letting water protect an area for 2 fire phases instead of 1 was also tried and not kept: it lost about as many firefighters but made every fire easier. Releasing Engine 2 to search after knockdown *without* a replacement RIC was faster (11.7 min) but breaks two in, two out, so it isn't in the game.

The independent strategy is still faster because it never holds a crew back. That's the trade the game is meant to show.

## Next steps

1. Instructors check the "Checking" rows against the source text, and the results go in the feedback log.
2. Check the mobile home and two-story numbers with local crews, add ladder and window rescue from the second floor, then add a strip commercial unit.
3. Add an AI incident commander seat over the same rules (`legalActions` and `act` in `engine.js`), plus a reviewer that only uses verified feedback-log entries.
