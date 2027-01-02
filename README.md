# Observation Hub on the Web

The website for Observation Hub, at https://observationhub.app. Plain HTML, CSS, and JavaScript
with no build step: edit the files, run `./bump-version.sh`, commit, and push (GitHub Pages).
New `.js` files must be added to the import map in `index.html`.

## How it works

- **Sign-in** (`account.js`): a work email on the district's user list gets a 6-digit code
  (or a link) from Observation Hub's Supabase project; there are no passwords. Signed out after
  30 minutes without use (`idle.js`), which clears this browser's copy of the data.
- **Data** (`remote.js`): every district the person's roles cover is downloaded from Supabase.
  The database's row level security decides what arrives; the website holds only the public
  (publishable) key. Later visits fetch only what changed. Records keep the app's own JSON, so
  the pages read exactly what the app imports.
- **Pages by role** (`roles.js`): the same rules as the app's `RoleAccess` (teachers their own
  Teacher Profile; observers, campus users, coaches, district users, and admins more).
- **Calculations** (`metrics.js`, `ttess.js`, `cycles.js`, …) are re-implemented from the app:
  a rule changed in the app must be changed here too. `guides.js` is generated from the app's
  `ActionStepCategoryMap.swift`.
- **Public sample** (`/sample`, `sample.js`): fictional data from the app's `WebSampleExportTests`,
  opened with a shared 6-digit access code (`config.sampleAccessCodeHash`), no sign-in.
- **Changing data:** observations, feedback cycles, people, uploads, and settings can be changed here too, through
  the same database functions and rules as the app.

## Files

- `index.html`, `styles.css`: the page, sign-in, and layout (phone layout with a Menu drawer).
- `app.js`: start-up, pages, sidebar, filter bar, district menu.
- `account.js`, `remote.js`, `roles.js`: sign-in, downloading, role rules.
- `data.js`: the browser cache (IndexedDB) and turning records into the pages' data.
- `config.js`: the Supabase project URL and publishable key, idle minutes.
- Pages: `glance.js`, `leaderboard.js`, `trends.js`, `lookfors.js`, `datatable.js`,
  `docstatus.js`, `actionsteps.js`, `cycles.js`, `coverage.js`, `ttess.js`, profiles,
  `settings.js`, `help.js`.
- `privacy/`: the privacy policy.
