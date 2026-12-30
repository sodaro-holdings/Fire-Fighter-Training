# Fire Fighter Training

**Fireground (beta): a structure-fire training game, plus research and prototypes.**
Based in **Pearl River County, Mississippi**.

**▶ Play it:** [Fireground beta](https://sodaro-holdings.github.io/Fire-Fighter-Training/game/) (also at [sodaro.com/ps/fire/play/](https://sodaro.com/ps/fire/play/)). Project page: [sodaro.com/ps/fire/](https://sodaro.com/ps/fire/).

Pick a building (ranch home, mobile home or two-story home), then run three crews at the fire: Engine 1 on the attack line, Ladder 1 on primary search and Engine 2 as the rapid intervention crew (RIC). At minute 8 the second alarm brings Engine 3, which takes over as RIC so Engine 2 can join the search. You practise fire attack, search, door control, reading rollover, ventilation, air management and maydays. When it ends, you get an after-action review with a score. It runs in any browser, with no install and no account.

## 3D view (beta)

Open the game with **`?3d=1`** once on a device (for example [the game on GitHub Pages](https://sodaro-holdings.github.io/Fire-Fighter-Training/game/?3d=1)) and a **Show 3D view (beta)** panel appears under the map. `?3d=0` hides it again.

- **Outside: size-up.** Walk around sides A to D. Smoke, fire, hot doors, stained windows and a sagging roof come from the engine's numbers.
- **Inside: walk through.** First person, with the smoke layer, **Get low**, a thermal camera (surface heat only), stairs, and riding with a crew.
- **People.** Firefighters in turnout gear with SCBA and their tools, found and rescued occupants, the attack line, and scenery trucks and a family pet. No injuries, burns or blood, and lost or hidden occupants are never shown. A notice explains this first, with a **Markers only** option.

The 3D view only reads the game state, so seeds and the benchmark are unchanged. It is game art, not a fire model. Details: [`docs/3d-view.md`](docs/3d-view.md).

## Reference project

Fireground's design was informed by our review of an open-source, agent-based structural fire rescue simulation inspired by the cooperative board game *Flash Point: Fire Rescue*, built with Python (Mesa) and a Unity client. It models firefighters moving through a burning building to rescue victims while fire spread and structural damage escalate. We use it as a reference for rule-driven, grid-and-agent fireground decision loops. Our review and benchmark are in [`docs/upstream-review.md`](docs/upstream-review.md).

> This project is an original training game. It doesn't contain code or assets
> from the reference simulation's repository, which has no license, or from the
> board game. We study the reference project and build our own rules from
> fire-service training material, our local SOGs and NFPA standards.

See [`CREDITS.md`](CREDITS.md).

## What's here

| Path | What it is |
|------|------------|
| [`game/`](game/) | **Fireground beta.** `engine.js` (rules, fire spread, Auto IC, after-action review; no dependencies), `ui.js`, `game.css`, `index.html`. |
| [`game/3d/`](game/3d/) | **3D view (beta, opt-in).** Outside size-up and inside walk-through drawn from the game's own state; never changes the game. See [`docs/3d-view.md`](docs/3d-view.md). |
| [`docs/game-rules.md`](docs/game-rules.md) | Every rule in the game with its value and status: verified, checking, or a game assumption. Also the benchmark. |
| [`tools/benchmark.js`](tools/benchmark.js) | Runs the Auto IC through many incidents: `node tools/benchmark.js 500` (add `--layout mobile`, `twostory` or `all`) |
| [`tests/`](tests/) | Engine tests. They need only Node: `node --test tests/` |
| [`docs/upstream-review.md`](docs/upstream-review.md) | Review and benchmark of the reference simulation: bugs found, measured win rates, how it compares to other approaches, and where Claude could plug in |
| [`docs/lights-and-sirens.md`](docs/lights-and-sirens.md) | Research on US fire apparatus warning lights (NFPA 1900) and sirens, with Mississippi rules |
| [`prototype/warning-system.html`](prototype/warning-system.html) | Browser prototype: 8-zone warning lights and synthesized sirens ([try it](https://sodaro-holdings.github.io/Fire-Fighter-Training/prototype/warning-system.html), sound on) |
| [`docs/feedback-log.md`](docs/feedback-log.md) | Verified corrections and improvements that feed back into the game and its AI |

## How the game answers the review

The upstream review found four bugs in the reference simulation. Fireground is written from scratch, and each one is designed out:

| Reference issue | In Fireground |
|---|---|
| Smoke never becomes fire | Smoke next to fire ignites. The chance grows with every open window or door to the outside. |
| Fire lands outside the building | Only the areas inside the building can burn. |
| Random games never end | Every game ends: under control, all clear, collapse, firefighter lost, or a 60-minute time limit. |
| No ending when nobody is left to rescue | **All clear**: once the primary and secondary searches are complete and everyone is accounted for, you can go defensive, even with fire showing. |
| Crews chase the same target | The coordinated Auto IC assigns rooms and victims, and the RIC stays outside until a mayday. The second alarm adds a searcher and keeps a RIC outside. If a player sends everyone in, the game warns them and records a two in, two out violation. |

## Benchmark

The built-in Auto IC plays 500 incidents (seeds 1 to 500) on each building with each strategy. Measured December 30, 2026, with `node tools/benchmark.js 500 --layout all`:

| Building | Strategy | Fire under control | Firefighters lost | Occupants rescued | Average minutes |
|---|---|---|---|---|---|
| Ranch home | Coordinated | 497 of 500 | 2 | 755 of 827 (91%) | 13.0 |
| Ranch home | Independent | 498 of 500 | 2 | 770 of 827 (93%) | 10.4 |
| Mobile home | Coordinated | 472 of 500 | 5 | 636 of 753 (84%) | 18.4 |
| Mobile home | Independent | 466 of 500 | 4 | 670 of 753 (89%) | 15.0 |
| Two-story home | Coordinated | 500 of 500 | 0 | 697 of 827 (84%) | 19.3 |
| Two-story home | Independent | 500 of 500 | 0 | 754 of 827 (91%) | 16.1 |

Coordinated keeps a RIC outside whenever crews are inside. Independent sends every crew in, so it's faster and rescues more occupants, but it breaks two in, two out. More detail is in [`docs/game-rules.md`](docs/game-rules.md#benchmark-december-30-2026-after-the-rule-fixes).

## Help improve the game

Firefighters, instructors and anyone who knows the trucks and buildings in
this area can help. **[Open an issue](../../issues/new/choose)** and pick:

- **Game feedback**: a rule that's wrong, a scenario idea, or something that felt unrealistic.
- **Real-life reference**: photos or video of apparatus, stations, building types,
  or (sanitized) incident scenes, so the game looks and behaves like the real thing.

Every submission starts out as an **idea**. It becomes a game rule only after
someone checks it against the SOG, NFPA or the course material, and the
result is recorded in the [feedback log](docs/feedback-log.md). That log is
also what the AI reads, so it learns from corrections people have verified
rather than from guesses.

**Please don't post** photos that show victims or patients, faces of people
who haven't agreed, license plates, private home addresses, or anything a
department hasn't cleared for public release.

## License

[MIT](LICENSE), copyright 2026 Sodaro Holdings. It covers the code and docs in this repository only. It doesn't grant any rights to the reference simulation or to *Flash Point: Fire Rescue*, and nothing from either is included here.

## Status

Beta. Nothing here is official guidance from any fire department. Always follow
your department's SOGs and your instructors.
