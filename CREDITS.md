# Credits

## Reference

- Before writing our own rules we reviewed and benchmarked an open-source fire rescue simulation ([`docs/upstream-review.md`](docs/upstream-review.md)). It has no license, so no code or assets from it are used here.

## Inspiration

- *Flash Point: Fire Rescue*, the cooperative board game that inspired the reference project. No rules text, art or assets from the game are used.

## Built by

- Sodaro Holdings, Pearl River County, Mississippi: https://sodaro.com/ps/fire/

## Audio

- All sounds in `prototype/` are synthesized in the browser (Web Audio). No recordings are used. Any recording added later must be CC0 or explicitly licensed, and listed here with its source and license.

## Third-party code

- **Three.js** r188 (0.188.0), MIT license, copyright the three.js authors: [`game/3d/vendor/three-r188/`](game/3d/vendor/three-r188/). The files are the minified build that jsDelivr makes with Terser from the official npm package; the license is in [`LICENSE`](game/3d/vendor/three-r188/LICENSE) next to them. Self-hosted: the game loads nothing from other sites.

## 3D figures and models

- Every building, firefighter, occupant, pet, tool and truck in the 3D view is built in code from simple shapes ([`game/3d/figures3d.js`](game/3d/figures3d.js), [`game/3d/house3d.js`](game/3d/house3d.js)). No model files, scans or AI-generated assets are used, and the trucks carry no maker logos. Any model added later must be CC0 or explicitly licensed for a public MIT repo, and listed here with its source and license.

## License

Fireground's own code and docs are under the [MIT license](LICENSE). That license doesn't cover the reference project or the board game.
