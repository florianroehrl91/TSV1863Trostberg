# Sportschützen Trostberg · Vereins-App

Web app for the shooting section (Sportschützen) of TSV 1863 Trostberg:

- **Club**: today's and upcoming club dates, club news, navigation for the club app.
- **Target evaluation**: photograph a paper target with a phone, let the app find the target and the hits, check and
  correct them, and keep the results in a personal *Schießbuch* (shooting log).

The evaluation runs entirely on the phone; photos and results never leave the device.

| | Link | Branch |
|---|---|---|
| **Live app** | https://florianroehrl91.github.io/TSV1863Trostberg/ | `main` |
| **Beta (test version)** | https://florianroehrl91.github.io/TSV1863Trostberg/beta/ | `develop` |

> Measurements are estimates. Always check centre, scale and hits against the original target before saving.
> Own development, no connection to Blackhole. Target dimensions: DSB Nr. 4 / Nr. 10 (DSB Sportordnung).

---

## Contents

1. [Features](#features)
2. [Installing on a phone](#installing-on-a-phone)
3. [Using the app](#using-the-app)
4. [Data and privacy](#data-and-privacy)
5. [How the evaluation works](#how-the-evaluation-works)
6. [Offline AI (optional)](#offline-ai-optional)
7. [Development](#development)
8. [Branches, beta and releases](#branches-beta-and-releases)
9. [Project history](#project-history)
10. [Known limitations and open items](#known-limitations-and-open-items)

---

## Features

- **Club app** (bottom navigation: *Start · Termine · Auswertung · Schießbuch · Profil*)
  - *Start*: today's club dates („Heute im Verein“) or the next date, current club news.
  - *Termine*: club calendar by day, week or month; links to the live calendar on the club website and to Google Calendar.
  - *Profil*: example profile and *Startseite verwalten* for club news (drafts, preview, publishing via GitHub).
  - *Gaumeisterschaften* registration: demo only (no data is sent).
- **Two evaluation modes**
  - *Teilermessung*: best Teiler (distance of the best hit from the centre, `mm × 100`).
  - *Ringauswertung*: rings per hit and total for 2.53 · 9 mm precision (150 s) and duel (20 s). The calibre
    field (`Geschossdurchmesser`) decides whether a hole touching a ring line scores the higher ring.
  - Both modes work for .22 and 9 mm holes; hole detection does not depend on the calibre setting.
- **Automatic evaluation** (`Scheibe + Treffer automatisch erkennen`)
  - finds the black aiming mark, even with light gradients, shadows, glare or dark surroundings,
  - confirms the centre with the printed inner ring lines and refines it on the full-resolution photo,
  - straightens angled photos (perspective correction),
  - detects holes in the black, on the black edge, on printed digits and on the cream rings 6–5,
  - splits overlapping holes.
- **Manual correction**: add, move and remove hits, undo, magnifier with arrow keys for centre and scale.
- **Camera with aiming guide** (`Kamera mit Zielhilfe`): live hints (closer, centre, hold parallel,
  "Scheibe erkannt"), optional torch. `Foto aufnehmen` (normal phone camera) and `Foto auswählen` remain.
- **Schießbuch**: save results with photo, reopen them, delete; backup export and import (JSON).
- **Offline**: installable as an app (PWA), works without internet after the first start.

## Installing on a phone

1. Open the link above (live app or beta).
   - **Android (Chrome)**: menu ⋮ → *App installieren*.
   - **iPhone (Safari only)**: Share → *Zum Home-Bildschirm*.
2. Open the app once while online; afterwards it starts offline.
3. If the icon is not on the home screen: Android → app drawer; iPhone → last home-screen page or App Library.

**Updates** arrive automatically: when the app starts with internet it loads the newest version
(GitHub Pages may cache for up to ~10 minutes). While the app is open it checks every 30 minutes and whenever it comes
back to the foreground; if a newer version is online it shows *„Neue Version verfügbar – Neu laden“*.
The current version is shown under *Profil* and in the footer of *Auswertung* (e.g. *Version 0.9.0 · 08.12.2026 · Build 873cfb64*).

The beta is a separate app (orange *BETA* band on the icon) with **its own, separate Schießbuch** – testing can never
touch the real entries. To test with real data, export a backup in the live app and import it into the beta.

## Using the app

1. Choose *Teilermessung* or *Ringauswertung*.
2. Take or load a photo. Tips for reliable results:
   - the **whole black circle and a bright border around it** must be visible,
   - hold the phone **parallel** to the target, avoid strong reflections,
   - **light background behind the target** (e.g. a sheet of white paper) makes every hole bright – the most
     reliable case for the detection.
3. Check the status line: *„Mitte anhand von 4 inneren Ringlinien geprüft“* = centre confirmed.
   *„Nur Außenrand erkannt“* = check the centre with the magnifier.
4. Check the blue circle, the ring overlay and every hit; correct under *Messung korrigieren*.
5. Enter the shooter's name, tick *geprüft*, save.

## Club dates and news

- **Dates** are built into the app (works offline). The status line shows the date of the data („Kalenderstand“);
  for later dates the app points to the live calendar. To update: replace the `events` list in `src/js/club.js`.
- **News** come from [`aktuelles.json`](aktuelles.json) on the `main` branch. Each entry has `title`, `body`, `start`
  and `end` (local time Trostberg, `YYYY-MM-DDTHH:MM`); the app shows entries whose time window includes now.
  Publishing: *Profil → Startseite verwalten* → write drafts → *Meldungsliste kopieren* → paste into `aktuelles.json`
  on GitHub (link in the app) and commit. Requires write access to the repository; news are public.
- Drafts stay in the browser of the device until they are published.

## Data and privacy

- Photos and results are stored **only in the browser of the device** (IndexedDB). Nothing is uploaded.
- **Internet use**: on start and when coming back online the app loads `aktuelles.json` from
  `raw.githubusercontent.com` (GitHub sees the IP address, as with any website). The last list is kept for offline use.
  *Live-Kalender öffnen* and *In Google Kalender öffnen* are plain links; nothing from Google is loaded inside the app.
- The built-in calendar contains the names of the range supervisors (*Aufsicht*) as published on the club website; the
  app and its source code are public.
- Browsers can delete website data (iPhone in particular if the app is not on the home screen):
  **export a backup regularly** (*Schießbuch → Sicherung exportieren*).
- The app pages are public (GitHub Pages), the Schießbuch data is not.

## How the evaluation works

The code lives in `src/js/` (one module per topic, see [Repository layout](#repository-layout)).

| Step | Module | Idea |
|---|---|---|
| Find the black mark | `target.js` | Brightness threshold (Otsu) and round dark blob; fallback for difficult light: dark→light edges vote for the centre along their gradient, confirmed per ray by local contrast. |
| Centre and scale | `target.js` | Circle fit of the black edge, then the printed inner ring lines (X, 10, 9, 8) are fitted with sub-pixel accuracy; second pass on the full-resolution photo. |
| Angled photos | `straighten.js` | Black edge and 8-ring line fitted as ellipses; the degenerate conic of their pencil is the vanishing line → full perspective correction. Also triggered when the edge looks round but the 9- and 8-ring lines are shifted against each other (slightly tilted phone). |
| Holes | `holes.js` | In the black: brighter than the *local* black level (robust to glare). On the cream rings 6–5: dark, compact, round blobs (handwriting is ignored). Hole size learned from the photo, not from the calibre. Thin printed lines removed by erosion. Holes on digits: parts much thicker than the digit stroke. Overlaps split by area when the blob is elongated or has several centres. |
| Scoring | `core.js` | Distance from the centre in mm via the reference ring (7-ring edge = Ø 200 mm); Teiler = mm × 100; ring rule with the bullet radius. |
| Camera guide | `camera.js` | Live analysis of the video frame ~3× per second with the same target search. |
| Schießbuch | `schiessbuch.js` | IndexedDB, backup export/import with validation. |

Measured on the test photos (`target/`), see the tests in `tests/test_detection.py`:

| Case | Result |
|---|---|
| Target Test 1 / 2 / 3 (real 9 mm holes) | 10/10, 10/10, 15/15 hits, no false hits |
| Same photos tilted 18–25° | recognised, straightened, same score |
| 28 difficult variants (gradients, shadow, dim, blur/noise, dark background) | 28/28 recognised, centre error ≤ 0.2 mm |
| Synthetic targets with known centre | median centre error 0.15 mm |
| Phone photo with glare, 9 **hand-made** holes | centre confirmed, 5/9 hits |

## Offline AI (optional)

A small neural network (*HoleNet*, 42 k parameters, runs in plain JavaScript in the app) can replace the rule-based
hole detection. **No model is included yet** – it is trained only on the club's own photos:

1. Evaluate targets in the app, correct every hit, save. Each saved result is a training example.
2. *Sicherung exportieren* → backup JSON.
3. Train and embed:

   ```zsh
   uv run ai/train.py stats --data Sicherung.json      # how much data is there? aim for 30–50 targets
   task train -- --data Sicherung.json                # trains ai/runs/holenet.pt (PyTorch, CPU)
   task export-model                                  # writes src/js/holenet-weights.js and rebuilds
   ```

Once weights are embedded, a *Treffererkennung: Regeln / KI* switch appears in the app. The JS inference is tested
against a NumPy reference (`tests/test_ai.py`).

## Development

### Requirements

- [uv](https://docs.astral.sh/uv/) (Python tooling), [Task](https://taskfile.dev/) (task runner), git
- Node.js only for formatting the app sources (`task format`, uses Prettier 3.6.2)

### Commands

```zsh
task setup          # install test dependencies and the headless browser (once)
task build          # build the standalone HTML and the PWA in docs/ from src/
task test           # build, then run all smoke tests (pytest + Playwright)
task lint           # ruff check + format check
task format         # Prettier for src/js, src/css, src/index.html
task lint-js        # Prettier check of src/ (Node.js)
task check-built    # committed standalone HTML and docs/ match src/
task ci             # everything CI runs: lint, lint-js, check-built, tests
```

Edit only files in `src/`, then `task build`. The app version is set in `src/version.json` (`version`, `date`); the
build adds a build id (content hash) and writes `docs/version.json`, which the update notice compares against. `Trostberg_Schiessbuch_v0_8.html` (standalone single file that can be opened
directly in a browser) and `docs/` are generated. `tests/test_build.py` fails if they are out of date.

### Repository layout

```
src/
  index.html            page template (markup)
  css/app.css           styles
  js/                   app code, concatenated in this order (build_pwa.py → JS_MODULES):
    core.js             state, scoring, drawing, layout
    photo.js            loading photos, marking hits on the canvas
    camera.js           live camera with aiming guide
    holes.js            hole detection
    target.js           finding the black mark, centre, inner rings
    straighten.js       ellipse fit and perspective correction
    holenet-weights.js  trained AI weights (null = no model)
    holenet.js          AI inference
    detection.js        automatic evaluation (orchestration)
    zoom.js             zoom, magnifier, fine adjustment
    schiessbuch.js      saving, history, backup
    init.js             start-up
    club.js             club app: dates, navigation between views, club news
  assets/               logo, .22 sample photo (separate file in the installed app, embedded in the standalone file)
  version.json          app version and release date
build_pwa.py            builds the standalone HTML and docs/ (--beta for the test version)
docs/                   built PWA (index.html, manifest, service worker, icons)
Trostberg_Schiessbuch_v0_8.html   built standalone file
aktuelles.json          club news shown in the app (read from the main branch)
ai/train.py             AI training and export
tests/                  smoke tests (35): app flows, club app, detection, camera, AI inference, update, build
target/                 test photos used by the tests
.github/workflows/pages.yml   deployment of main (/) and develop (/beta/)
.github/workflows/tests.yml   task ci on every pull request and push to develop / feat/**
Taskfile.yml, pyproject.toml, uv.lock, .prettierrc.json
```

### Tests

`task test` serves `docs/` on localhost and drives a headless Chromium:

- `test_app.py`: start page, navigation and tabs, built-in sample, save, Schießbuch, backup export/import, reopening a straightened result
- `test_club.py`: today's dates and next date, week and month view, published news incl. offline copy, news drafts and preview
- `test_detection.py`: real test photos, angled versions, difficult light, phone photo with glare
- `test_camera.py`: camera guide with Chromium's fake camera playing a target photo
- `test_ai.py`: JS neural-network inference vs. NumPy reference
- `test_build.py`: `docs/` and the standalone HTML match `src/`, version file, small start page, manifest and offline files, separate beta build
- `test_update.py`: update notice for a newer build, no notice for the current one, .22 sample offline from the cache

New test photos: put them into `target/`, add the hand-marked hole positions and the expected minimum to
`tests/test_detection.py` (raise expectations when detection improves, never lower them silently).

## Branches, beta and releases

| Branch | Purpose | Published |
|---|---|---|
| `main` | stable, what club members use | live app (`/`) |
| `develop` | integration / test | beta (`/beta/`) |
| `feat/…` | feature work | not published (preview: `https://raw.githack.com/florianroehrl91/TSV1863Trostberg/<branch>/docs/index.html`) |

Flow: work on a feature branch → merge into `develop` → test the beta on the phone → pull request
`develop` → `main` (https://github.com/florianroehrl91/TSV1863Trostberg/compare/main...develop).

Deployment (`.github/workflows/pages.yml`) runs on every push to `main` or `develop` and builds both into one Pages
site. Requirements in the GitHub settings: *Pages → Source: GitHub Actions*; *Environments → github-pages →
deployment branches*: `main` and `develop`.

**Tests on GitHub** (`.github/workflows/tests.yml`) run `task ci` on every pull request and on pushes to `develop` and
`feat/**`. A pull request to `main` should only be merged when the *Tests* check is green; optionally make it required
(*Settings → Rules → Rulesets*: require a pull request and the status check *test*).

Commits use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `test:`, `refactor:`, `ci:`, `docs:`).

## Project history

The app started as a single HTML file (v0.8) developed in a ChatGPT conversation: photo evaluation with rule-based
image processing, Teiler and ring modes, Schießbuch with backup. In that conversation the centre was found to be
slightly off, cloud AI (roughly < 1 cent per photo) and an offline AI model were discussed; the decision was to
pursue offline AI. Development then continued in this repository (all on 2026-12-04):

| Step | What and why | Commit |
|---|---|---|
| PWA | v0.8 turned into an installable offline app (manifest, service worker, icons from the club logo), published with GitHub Pages | `c161fa0` |
| Test photos | `target/` folder, three 25 m test photos uploaded by ZiererFlo | `1188aeb`, `d22a286` |
| Hole detection | grey holes were missed (fixed brightness threshold), overlaps merged: adaptive threshold, hole size learned from the photo, overlap splitting | `8de901c` |
| Centre | second refinement on the full-resolution photo, sub-pixel ring lines (0.33 → 0.15 mm) | `db2b31c` |
| Angled photos | perspective correction from the black edge and the 8-ring line (4/16 → 16/16 recognised) | `19a774b` |
| Camera guide | live camera with guide ring and hints | `827df4d` |
| Offline AI | training from the club's own app backups (deliberately no generated training data), JS inference, no model shipped yet | `9c572ec` |
| Tests | 18 → 26 smoke tests for the whole app, Taskfile | `89ef709` |
| Beta | GitHub Actions: `main` live, `develop` as separate beta with its own data | `703c1bb` |
| Readable code | single file split into `src/` modules, formatted; behaviour verified pixel-identical | `2c4b9b6` |
| Difficult photos | edge-voting fallback for gradients, shadows, dark surroundings (19/28 → 28/28) | `6ba7ba8` |
| Holes on digits | stroke-width based core detection (Test 1: 9/10 → 10/10) | `d23c574` |
| Phone photo | real phone photo with glare and slight tilt failed („Nur Außenrand erkannt“, 1/9): ring-shift straightening, local black level, holes on cream and edge, calibre-independent sizes (5/9 with hand-made holes) | `c332167` |
| Release prep | version 0.9.0 with build id and update notice; installed app starts with a 257 KB page instead of 1.6 MB (.22 sample loaded on demand, cached for offline); tests on every pull request | this branch |
| Club app | by ZiererFlo (11 commits created with ChatGPT/Codex, applied from a patch on `feat/adjustment`): club dates, start page, navigation, club news with drafts; moved into `src/js/club.js`, news read from `main`, tests and privacy notes added | `821b6cc`…`dccabde`, merge |

Decisions worth knowing:

- **Calibre is not used to find holes** – paper closes up behind the bullet, visible holes are often smaller.
- **AI only from own photos**, so it learns the club's real targets, light and holes.
- **Beta has separate storage** to protect real Schießbuch entries.
- **The standalone HTML file is kept** next to the PWA.

## Known limitations and open items

Limitations:

- Tuned and tested for the 25 m precision target (DSB 2.53). Other targets (duel 5-ring, 10 m air rifle/pistol)
  need their own test photos.
- Hand-made or torn holes with a dark backing are only partly detected; holes with a torn flap can be counted twice.
- The camera guide is tested with a simulated camera only.

Open items:

- 10 m air rifle and air pistol targets; checks for the duel target
- Schießbuch: progress chart per shooter, filter and CSV export, share a result as an image
- smaller stored photos
- camera hint: light paper behind the target
- protecting `main` (require pull request and the *Tests* check)
- club dates: load from the club calendar instead of the built-in list (currently until February 2027)
- AI training once 30–50 corrected targets are saved
- test photo with real bullet holes from the club
