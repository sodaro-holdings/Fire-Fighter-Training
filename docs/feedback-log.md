# Feedback Log

The record of what people have told us about the game, and what came of it.
The AI reads this file, so **only entries with status `Verified` change game
rules or AI advice.**

## How an entry moves

`Idea` → `Checking` → `Verified` (added to the game) or `Rejected` (with reason)

- Each entry links to its GitHub issue.
- `Verified` needs a **source**: an SOG section, an NFPA standard, a course
  chapter, or an officer or instructor by role.
- Type is one of: `rule`, `asset` (look or sound), `real-life` (a photo or
  event reference).

| # | Issue | Type | Summary | Status | Source / verified by | Game change |
|---|---|---|---|---|---|---|
| 1 | — | rule | Game must have an ending for "nobody left inside" (all clear) | Verified (design) | Project decision, Dec 2026 | `all_clear` end reason |
| 2 | — | asset | Warning-light colors per zone and mode follow NFPA 1900; disallowed colors swap to red | Checking | NFPA 1900 (2024) via manufacturer configurator; needs check against the standard text | `prototype/warning-system.html` |
| 3 | — | rule | No blue lights on Pearl River County apparatus by default | Checking | Miss. Code §63-7-20 (2018 text); HB 1403 (2025) status unknown | Blue toggle marked "unconfirmed" |
| 4 | — | rule | Rollover shows one turn before flashover; water on the fire in that room (gas cooling) stops it | Checking | Fire-behavior training material; needs an instructor check | Fireground `engine.js` flashover check |
| 5 | — | rule | Low-air alarm at about a third of a full bottle (7 of 20) | Checking | NFPA 1981 (2013 edition onward) end-of-service alarm at 33%; confirm against the standard | `RULES.lowAir` |
| 6 | — | rule | RIC stays outside with full air until a mayday (two in, two out) | Checking | OSHA 29 CFR 1910.134(g)(4); confirm with the department's SOG | Coordinated Auto IC. For how the game counts violations, see #12 |
| 7 | — | rule | A closed door holds fire back; it burns through after 5 turns of fire | Checking | Principle from UL FSRI door-control research; the 5 turns is a game assumption | `RULES.doorBurnThrough` |
| 8 | — | rule | Second alarm: Engine 3 arrives at minute 8 as RIC; Engine 2 is released to search only after the handover and only when no mayday is running | Checking | OSHA 29 CFR 1910.134(g)(4) two in, two out; arrival time is a game assumption; confirm against the department's SOG | `secondAlarm()` in `engine.js`, `RULES.secondAlarmAt` |
| 9 | — | rule | Engine 1 must not stop short at full hose stretch when it could reach the fire or its next search area another way | Verified (design) | Project decision, Dec 2026 | Auto IC route planning in `engine.js` |
| 10 | — | rule | All clear is a search milestone: primary and secondary searches complete and everyone accounted for, even with fire showing. The review gives the minute | Verified (design) | Project decision, Dec 2026. The secondary's cost (2 actions a room) is a game assumption | `secondary` action, `RULES.secondaryCost`, `stats.allClear` |
| 11 | — | rule | A charged line no longer makes Engine 1 nearly fireproof. Water protects only the area it's put on, for one fire phase, and never against a flashover | Verified (design) | Project decision, Dec 2026. The numbers are a game assumption; needs an instructor check | `RULES.waterHolds` |
| 12 | — | rule | Crews inside with no RIC outside: warn, record a violation with the minute, take points off, don't block | Verified (design) | Project decision, Dec 2026. The regulation itself is still Checking (#6); the points are a game assumption | `stats.twoOut`, `SCORE.twoOut` |

`Verified (design)` means the project decided how the game should work. It doesn't mean a fire-service source has confirmed it.

The full list of game rules and their status is in [`game-rules.md`](game-rules.md).
