# US Fire Apparatus Warning Lights & Sirens — Research Notes

Status: **draft research, needs verification** before rules go into the game.
Scope: what the game needs to look and sound like a real US (and specifically
Mississippi / Pearl River County) fire apparatus.

## 1. Warning lights (NFPA 1900, 2024 edition)

NFPA 1900 (2024) consolidated the older NFPA 1901 apparatus standard.

**Zones.** Apparatus 25 ft or longer get eight warning zones: four upper and
four lower, lettered A (front), B (right side), C (rear), D (left side).
Apparatus under 25 ft are "small apparatus" with different rules.
At least two warning lights are required per zone.

**Two modes.** The standard separates:
- *Calling for right-of-way*: responding to the call.
- *Blocking right-of-way*: parked on scene, shielding the crew.

**Colors by zone and mode.** These come from a manufacturer configurator that
cites NFPA 1900 (2024), not from the standard's text:

| Color | Calling for right-of-way | Blocking right-of-way |
|---|---|---|
| Red | any zone | any zone |
| Blue | any zone (but see Mississippi law below) | any zone |
| Amber | any zone **except A (front)** | any zone |
| White | any zone **except C (rear)** | **not permitted** |
| Green | added in 2024 as a supplemental color (details unverified) | — |

All colors must meet the SAE J578 color specification.

**Flash rate (sources conflict).**
- The configurator page lists a minimum of **75 flashes/min** per light and
  **150 flashes/min** combined at any measuring point.
- Federal Signal's 2024 summary says the minimum dropped to **60 flashes/min**
  and the maximum stays **240 flashes/min**. I couldn't read that page directly
  (the site refuses automated fetches), so this comes from a search summary.
- Game default: about 90 flashes/min, adjustable from 60 to 240.
  **Confirm against the NFPA 1900 text.**

**Other 2024 changes (from the search summary, unverified):** lights may dim
for day or night conditions while still meeting minimum output, and each of
the eight zones can be certified separately.

## 2. Mississippi-specific rules (verify before use)

- **Blue lights.** The 2018 text of Miss. Code §63-7-20 limits blue lights to
  on-duty law enforcement.
- **Red lights and sirens.** §63-7-19 allows red lights on fire vehicles, and
  on volunteer firefighters' private or department vehicles responding to
  calls. Older text says a volunteer's siren may be used only when responding
  to a fire.
- **Pending or failed bills.** HB 1690 (2024) would have allowed red, white
  and blue lights on volunteer vehicles. It died in committee. HB 1403 (2025)
  would allow blue on certain government fire vehicles over 24,000 lb GVW with
  the chief's written approval. Whether it passed is **unknown**.
- **Game default for Pearl River County:** red plus white on the apparatus,
  amber at the rear, **no blue**. Blue is behind a toggle marked "unconfirmed".
- **Next step:** check the current §§63-7-19 and 63-7-20 on the Mississippi
  Legislature's site, and ask the PRC Fire Marshal what local trucks actually
  run. Photos from the feedback forms will help here.

## 3. Sirens

| Tone | What it sounds like | Game use |
|---|---|---|
| **Wail** | slow rising and falling sweep, several seconds per cycle | open road, approaching from a distance |
| **Yelp** | the same sweep, much faster (about 3 cycles/sec) | intersections, heavy traffic |
| **Hi-lo** | two pitches alternating | some departments use it; easy on neighbors |
| **Phaser / piercer / priority** | very fast warble | clearing a blocked intersection |
| **Air horn** | low, loud blast; about 90 dB at 100 ft even on a modest horn | short bursts at intersections |
| **Mechanical (coaster) siren** | spin-up growl with a long wind-down | classic US engine sound. The best-known model's sound is a **registered trademark**, so we only approximate the *type* and never copy a recording. |
| **Rumbler** | low-frequency tone, **182–400 Hz**, about 10 dB quieter, felt through car bodies | runs alongside the main siren |

Findings from a 1978 Fire Engineering article by a volunteer chief. It is
opinion, not a controlled study.
- A tone that keeps changing is more noticeable than a steady one. More
  changes per second help, up to about 3–4.
- The yelp grabs attention best, but it interferes most with radio speech.
  Wail and hi-lo are easier on crews and neighbors.
- A car with its windows up cuts outside sound by about 30 dB, which is why
  air horns and Rumblers exist.

**Frequency ranges for wail and yelp aren't published in what I found.** The
prototype uses roughly 600–1,400 Hz by ear. SAE J1849 is the standard to check.

### Audio sourcing policy
- Prefer **synthesized tones** (Web Audio), as the prototype does: no license
  questions.
- Recordings must be **CC0 or explicitly licensed**, with the source and
  license logged in `assets/CREDITS.md`.
- Recordings of local trucks made by department members with permission are
  the best source. Submit them through the "Real-life reference" feedback form.

## 4. Reference video

[FIREFIGHTERS THE SIMULATION – Gameplay Preview](https://youtu.be/ylaNO89GS2A)
(Nalyo Gaming channel). This is a **commercial game**. Use it for general
ideas only: third-person crew view, hose lines and apparatus positioning on
scene, lights left running on a parked truck. Don't copy its art, models,
UI or audio. *I couldn't watch the video. These notes come from its title and
its genre, so a person should review it and add timestamped notes.*

## Sources
- Federal Signal NFPA 1900 configurator (large apparatus): https://nfpa.config.fedsig.com/node/27
- Federal Signal, *NFPA 1900: What Fire & EMS Departments Need to Know*: https://www.fedsig.com/blog/new-nfpa-1900-standard-and-implications-for-emergency-warning-lights/ (search summary only)
- Pierce Mfg, warning lights blog: https://piercemfg.com/pierce/blog/fire-apparatus-emergency-warning-lights
- Fire Engineering (1978), *How sirens vary as attention getters*: https://www.fireengineering.com/leadership/how-sirens-vary-as-attention-getters/
- Rumbler siren (Wikipedia): https://www.Wikipedia.com/wiki/Rumbler_siren
- Miss. Code §63-7-20 (2018, Justia): https://law.justia.com/codes/mississippi/2018/title-63/chapter-7/general-provisions/section-63-7-20/
- Miss. Code §63-7-19 (FindLaw): https://codes.findlaw.com/ms/title-63-motor-vehicles-and-traffic-regulations/ms-code-sect-63-7-19/
- MS HB 1690 (2024): https://www.legiscan.com/MS/text/HB1690/2024
- MS HB 1403 (2025): https://billstatus.ls.state.ms.us/documents/2025/html/HB/1400-1499/HB1403IN.htm
