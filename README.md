# PFI 3D Form Builder

Interactive 3D model of Pocket Form Isolator forms, used on pocketformisolator.com.

| Page | What it is | Used where |
|---|---|---|
| `index.html` | Full builder: shape (incl. bath tub and half bath tub), base plate sizing, size, depth, views, parts list, build-it-yourself mode | 3D Builder page on the site; trade shows and sales meetings |
| `hero.html` | Compact model with shape chips and build mode | Home page hero (Wix "Embed a site" box) |
| `engine.js` | The 3D engine (three.js bundled), shared by both pages | — |

Live at https://wyattotto.github.io/pfi-3d/ (full builder) and https://wyattotto.github.io/pfi-3d/hero.html (hero).

To update the model, replace `engine.js` (or edit the pages) and push to `main`. GitHub Pages republishes in a minute or two and the Wix site shows the new version on its own; no Wix edits needed.

Share links: the full builder's address keeps up with the settings, e.g. `?shape=sq&a=36&b=36&d=16&plate=16x20&clear=2.5` (plate width × length and clearance at the plate corners, in inches).
