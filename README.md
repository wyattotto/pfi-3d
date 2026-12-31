# PFI 3D Form Builder

Interactive 3D model of Pocket Form Isolator forms, used on pocketformisolator.com.

| Page | What it is | Used where |
|---|---|---|
| `index.html` | Full builder: shape (incl. bath tub and half bath tub), base plate sizing, size, depth, views, parts list, build-it-yourself mode | 3D Builder page on the site; trade shows and sales meetings |
| `hero.html` | Compact model with shape chips and build mode | Home page hero (Wix "Embed a site" box) |
| `engine-<hash>.js` | The 3D engine (three.js bundled), shared by both pages. A built file: never edit it by hand | — |
| `pfi-rules.js` | The shared PFI rules, copied from `dist/pfi-rules.js` in `wyattotto/pfi-rules`. Its second line says which version it is. The code is unchanged; people's and customers' names are taken out of the comments | — |

Live at https://wyattotto.github.io/pfi-3d/ (full builder) and https://wyattotto.github.io/pfi-3d/hero.html (hero).

To update the model, add the newly built engine under its own name, point both pages at it (or edit the pages), and push to `main`. GitHub Pages republishes in a minute or two and the Wix site shows the new version on its own; no Wix edits needed.

## Where the rules come from

Depth stacking and base plate sizing come from `pfi-rules.js`, not from this repo. Both pages load it before the engine. To move to a new version of the rules, copy the file in from that version's tag, take any customer or personal names out of its comments (this repo is public), change `?v=` in `index.html` and `hero.html` so browsers fetch the new one, and compare the pages before and after. Never change a rule here.

Share links: the full builder's address keeps up with the settings, e.g. `?shape=sq&a=36&b=36&d=16&plate=16x20&clear=2.5` (plate width × length and clearance at the plate corners, in inches).
