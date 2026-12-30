# Fireground 3D view (beta)

An optional 3D view of the same incident the map shows. It is **opt-in**: open the game with `?3d=1` once on a device (remembered there) and a **Show 3D view (beta)** panel appears under the map. `?3d=0` hides it.

## The one rule: the engine decides, the picture follows

The 3D files only **read** the game state that the game saves after every move. They never write to it, never call the engine's random numbers, and never change a rule. Every seed plays exactly the same with or without the 3D view, so the benchmark in [`game-rules.md`](game-rules.md) still holds.

Checked on Dec 30, 2026, in Chrome: every game tested came out byte-identical with both 3D views drawing every minute (30 of 30 games with figures, 10 seeds on each building, plus 18 more after the final fixes), and the views changed the state 0 times.

## What you see

**Outside: size-up**
- The building is built from the engine's own grid: floors, walls, doors (open, closed, burned through), windows (intact or broken), stairs and roof.
- Smoke amount comes from how much of a room has smoke or fire. Speed and colour come from fire in the room (dark grey, pushing), rollover or flashover (black, turbulent) or smoke only (light grey, lazy). **Smoke colour is a hint, not a diagnosis.**
- Fire shows only through open, broken or burned-through openings. Intact windows glow. Closed doors darken as the engine's burn-through timer runs. Smoke comes from the eaves above a top-floor room with smoke or fire. The roof darkens with structure damage and sags from 70% (the collapse warning band).
- A text list says what you can see from each side, for screen readers.

**Inside: walk through**
- First person. Walls, closed doors and windows stop you exactly where the engine's map does.
- Smoke layer bottom (game assumptions): about 1.2 m with smoke only, 0.6 m in a burning area, 0.35 m in a rollover or flashover room. Standing in it you can barely see; **Get low** puts you under it.
- Thermal camera: grayscale white-hot, then yellow from 500 °F, orange from 800 °F and red from 1,000 °F (NFPA 1801-2021 allows only those three colours; the temperatures are one maker's example). It shows relative **surface** temperature, as a real camera does, not air or gas.
- Controls: W A S D or the arrows, drag to look, Q and E to turn in 30° steps, C to get low, T for the camera, F for stairs. On a phone, left thumb moves and right thumb looks. No head bob or camera shake; view width is adjustable.

**People (stage 3)**
- Firefighters in turnout gear with reflective trim, SCBA, hood, facepiece and a helmet in the crew colour, with real tools: Engine 1 the nozzle, Ladder 1 the irons, the RIC crews a RIC bag and a thermal camera. They stand outside, kneel low in smoke or fire, and lie down with a **MAYDAY** tag when the engine has them down.
- Engine 1's hoseline runs from the pump panel to the door it went in, then along the walkable route to the nozzle.
- Occupants appear only once a crew finds them: on the floor, dragged by their crew, then seated in the yard under a blanket. Hidden and lost occupants are never drawn.
- **Scenery, not game rules:** an engine and a ladder truck on the street (no maker logos; light bars are steady and never flash) and, in about 6 in 10 games, a family dog or cat with the rescued occupants.
- No injuries, burns or blood. A notice explains what is shown before the first view, with a **Markers only** option that can be changed any time.

## Comfort and flashing

- Glow and rollover changes are slow, about one cycle every 3 seconds, far under the WCAG 2.3.1 limit of 3 flashes a second. Still to do: a check with a flash-analysis tool at full-screen phone size.
- With reduced motion turned on, smoke is a still picture and the camera jumps instead of gliding.

## Files

| File | What it does |
|---|---|
| `game/3d/boot.js`, `panel.css` | The opt-in panel, tabs, People setting and content notice. Reads the save after every move. |
| `game/3d/house3d.js` | Builds the house from the grid; doors, windows, roof and smoke sources from the state. |
| `game/3d/sizeup3d.js` | Outside view. |
| `game/3d/walk3d.js` | Inside view, smoke layer and thermal camera. |
| `game/3d/figures3d.js` | Firefighters, occupants, pets, trucks and the hoseline. |
| `game/3d/particles3d.js` | Smoke and fire, one draw call each, sized down on phones. |
| `game/3d/vendor/three-r188/` | Three.js 0.188.0 (MIT), self-hosted. No eval or new Function, so it runs under a strict CSP. |

About 200 KB compressed for Three.js plus about 30 KB for the 3D files. Desktop: 60 frames a second with 20 to 45 draw calls.

## Not done yet

- Not yet tried on a real phone or with a screen reader.
- The smoke heights, thermal temperatures and look of the fire are game assumptions for a local instructor to check, like the other numbers in [`game-rules.md`](game-rules.md).
- No ladders come off the truck; pets don't sit; occupants' faces are plain on purpose.
