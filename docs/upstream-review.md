# Reference Review: an open-source fire rescue simulation

Reviewed December 2026, against the repository's single commit `71d9437`
(2025-09-13). **The repository has no license**, so we describe it here, but none of
its code is copied.

## 1. What it is

- **Simulation:** Python with [Mesa](https://mesa.readthedocs.io/) 3. An 8×10
  grid: a 6×8 interior plus an outside ring. Walls, doors, fire, smoke,
  points of interest (POIs) that hide victims or false alarms, and 1–6
  firefighter agents with 4 action points (AP) per turn.
- **Strategies:** `random`, and `improved`, a priority list (rescue, carry,
  investigate a POI, extinguish, explore) with Dijkstra pathfinding that
  avoids fire.
- **Server:** a plain HTTP JSON API (`/init`, `/step`, `/step_fire`, `/reset`, …).
- **Client:** Unity (C#) renders the server's state.
- **Win/lose:** win at 7 rescued; lose at 4 victims lost or 24 structural damage.

## 2. Running it: benchmark

We ran it headless with Python 3.12 and Mesa 3.1.5: 200 games per row, with
a cap of 3,000 steps per game. `random_model.py` doesn't run on Mesa 3,
because it uses the scheduler removed in Mesa 3.

**As published:**

| Strategy, firefighters | Win | Loss | Never ended |
|---|---|---|---|
| Improved, 1 | 50 | 7 | 143 |
| Improved, 4 | 138 | 0 | 62 |
| Improved, 6 | 130 | 3 | 67 |
| Random, 1 / 4 / 6 | 0 | 0 | 200 |

**Bugs found:**
1. **Smoke never becomes fire.** The smoke-to-fire function contains a
   nested copy of itself, so its body never runs.
2. **Fire lands outside the building.** The fire phase rolls x 1–8 and y 1–6,
   but the interior is x 1–6 and y 1–8, so many rolls miss the building.
3. **The random strategy never ends its turn.** It runs out of AP and stops,
   so the fire phase never runs. All 600 random games froze with zero damage.
4. **No rule for "nobody left to rescue."** Once all 15 POI markers are used
   up and no victims remain, the game can never end: it stalls at 5–6 rescued
   with 7 needed.
5. *(To investigate)* Victims seem to disappear without being counted:
   rescued plus lost adds up to 7–9 of 10.

**After fixing 1–4 locally**, with an **"all clear"** ending added: primary
search complete and nobody left inside counts as success, scored separately
from rescues.

| Strategy, firefighters | All clear | Rescue target | Too many lost | Never ended |
|---|---|---|---|---|
| Improved, 1 | 136 | 27 | 37 | 0 |
| Improved, 4 | 146 | 44 | 10 | 0 |
| Improved, 6 | 134 | 38 | 28 | 0 |
| Random, 1 / 4 / 6 | 0 | 0 | 178 / 189 / 181 | 22 / 11 / 19 |

What this tells us:
- The published win rates were inflated, because the fire bugs make the fire
  weaker than designed.
- Adding firefighters barely helps: 4 firefighters get 44 rescue wins, 6 get
  38. Each agent plans alone, so they chase the same targets. Coordination
  is the gap.
- No game ever ended by building collapse. Structural damage doesn't threaten
  a loss, so explosions and collapse need tuning for training value.

## 3. How it compares

| Approach | Example | Strengths | Limits for our training use |
|---|---|---|---|
| **Rule-driven grid and agents** | the reference simulation | fast, explainable, easy to run thousands of games | abstract physics; board-game rules rather than SOGs |
| **Physics fire models** | NIST FDS / Smokeview, CFAST | real heat, smoke and flashover behavior | slow; not interactive; needs expert setup |
| **Commercial 3D simulation games** | *Firefighters: The Simulation* | visuals, apparatus, crew feel | closed, not built for training, no SOG link |
| **Our plan** | this repo | grid decision model **plus** SOG-based rules, air management, mayday/RIC, local apparatus and buildings | needs instructor checks on every rule |

## 4. Where Claude plugs in

1. **Incident commander seat.** Claude reads the JSON game state and gives
   each firefighter its own assignment: primary search, attack line, RIC. This
   targets the coordination gap measured above.
2. **Instructor and after-action review.** After each game, Claude explains
   decisions with reference to the SOG and lists what went wrong, then an
   instructor confirms it.
3. **Learning from verified feedback.** Claude uses
   [`feedback-log.md`](feedback-log.md) as context, so corrections people have
   checked change its advice. Unverified ideas stay out.
4. **Tool interface.** The simulator is exposed as tools (`get_state`,
   `move`, `extinguish`, `end_turn`), so an agent plays under the same rules
   as people do.

Guardrail: the AI coaches and explains; it doesn't certify. Skill sign-off
stays with instructors.
