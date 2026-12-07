# Observation Hub on the Web

The website for Observation Hub, at https://hub.r6tsl.org. It started as a copy of the
Observation Insights website (https://dashboard.r6tsl.org), which keeps going on its own.

**Status:** Observation Hub is moving from iCloud (CloudKit) to a **Supabase** backend. Until
that's connected, `config.containerIdentifier` is `null`, sign-in is off, and every visit opens
the public sample (`/?sample`). The notes below describe the copied CloudKit version and will be
rewritten as the Supabase version is built. The privacy policy (`privacy/`) still describes
iCloud and must be rewritten before launch.

Plain HTML, CSS, and JavaScript with no build step: edit the files and push.

## Plan (view-only; one step at a time)

1. **Done:** proof of concept (sign in, accept invitations, read the app's campus shares).
2. **Done: loading and filters:** the data is kept in the browser (IndexedDB) and only
   changes are fetched after the first visit; cleared on sign out. Filters like the app's:
   Campus, Observer, Teacher, Grade, Subject (each narrowed by the others), dates (All Dates,
   This School Year, This Month, Last 30 Days, custom), Hide Unscored (on by default).
   Shared With You: accept (an invitation code or the pasted message) + what's shared.
3. **Done: Trends:** tiles for the latest period with changes, This School Year vs. Last,
   Metrics by <Group By> (collapsed to its Grand Total), and the charts. At a Glance comes last,
   once the pages its cards open exist. Then move to Production (`?env=dev` keeps development).
4. **Done: Look-Fors; Data Table part 1** (views, Group By, sorting, column choices per view,
   heatmap, compact columns, CSV, click a row to filter). Part 2 done: formatting rules,
   Compare with Previous Period (Selected vs. Previous, Three-Period Trend).
5. **Done: Campus Profile** (observations part; its T-TESS section comes with step 6) and the
   **Leader Board** (viewer version: ranks for all, leaders and goals for your campuses).
6. **Done: T-TESS Trends, T-TESS Dimensions, T-TESS Data Table** (the Data Table's code with
   T-TESS columns, its own settings, a 1–5 heatmap, and T-TESS Compare).
   **Done: Document Status and T-TESS Document Status; Campus Profile's T-TESS section.**
   **Done: Feedback Cycles** and the profile's Feedback Follow-Through.
7. **Done: At a Glance** (the first page). **Done: Teacher Profile, Observer Profile / My Profile, Coverage, Action Steps.**
   Every page a viewer sees in the app is now on the website.
8. **Done:** the app's other filters (Teacher Tier, New Teacher, Grade Band, Day of Week,
   Document Status, school years and PM Routines in the date menu), Settings (Display: Hide
   Unscored, Hide Unreleased, Shown Campuses, District Colors; Your Name and Goal), Help and the
   first-visit welcome, the weekly goal card, and the app's chart colors (`theme.js`).
9. **Done:** phone layout (☰ Menu drawer, swipeable filter row, two tiles across, cards fit the
   screen); bolder sidebar section headings; invitations accepted 10 at a time with plain
   wording for the wrong Apple Account; **invitation codes** (`?code=K7Q4MP2X` links fill the
   code in after sign-in; the code's `InvitationCode` record in the **public database** holds
   the share links); Leader Board card for several campuses; teacher-only shares match the app
   (named by teacher, only Teacher Profile, no Observations and T-TESS card for one teacher).

10. **Done: the public sample** at https://hub.r6tsl.org/sample (no sign-in): the app's
    fictional Sample District as a district leader would see it (every campus, the Leader Board
    with numbers, Observer Profiles). See "The public sample" below.

11. **Done: All Districts** (like the app): with campuses from two or more of the owner's
    districts, a District menu in the sidebar shows one district on its own (its own settings,
    calendar, PM Routines, Leader Board, profiles) or All Districts (grouped by District, a
    District filter, same-named campuses labeled with their district, each item's own district
    holidays, Week and Month only, no profiles or Leader Board). `districtOfZone` in `data.js`
    reads the district from the zone name; copies from newer app builds carry `districtName`.

**Not on the website yet:** PDF export, Copy as Image, Saved Views, Data Table column dragging,
full-screen cards, and the richer chart callouts.

## The public sample

`/sample` (`sample/index.html`) opens `/?sample`, which loads `sample/sample-data.json` instead of
iCloud (`sample.js`): no sign-in, a banner with a Sign In link, and its own filters and settings
(`storage.js` keeps them under `sample:` keys). Every date moves forward by whole weeks so the
newest week is always this week, and the Leader Board's ranks are worked out in the browser.

**Updating it** (after the app's sample data changes): in the app project, run
`bitrig test -scheme "Observation Hub" -destination "platform=iOS Simulator,name=iPhone 17" -only-testing:"Observation Hub Tests/WebSampleExportTests"`,
copy the `web-sample.json` path it prints to `sample/sample-data.json`, then release as usual.

## Files

- `app.js`: sign-in, pages, filter bar, charts.
- `data.js`: loading from iCloud, the browser cache, and turning records into data.
- `filters.js`: the shared filters (the app's ObservationFilter).
- `metrics.js`: the app's calculations (metrics, periods, school days, tiers, grade bands).
- `ui.js`: tiles, cards, charts, sortable tables.
- `trends.js`, `lookfors.js`, `datatable.js`, `leaderboard.js`, `campusprofile.js`, `ttess.js`, `docstatus.js`, `cycles.js`, `glance.js`, `teacherprofile.js`, `observerprofile.js`, `coverage.js`, `actionsteps.js`: the pages
  (`ttess.js` also has the T-TESS calculations).
- `guides.js`: the Action Step Guides' categories, generated from the app's
  `ActionStepCategoryMap.swift` (regenerate, don't hand-edit).
- `theme.js`: district colors and the chart palette (the app's ThemeColors and ChartPalette).
- `settings.js`, `help.js`: Settings, the weekly goal card, Help, and the welcome.
- `sample.js`, `storage.js`, `sample/`: the public sample (see above).
- `names.js`: how names are shown (the app's NameStyle and Name Corrections).
- `config.js`: container, environment, web key, and the plans switch (`requiresLicense`, public key).
- `licensing.js`: plans and signed licenses (the app's `App/Licensing`).
- `plans/`: the public Plans page (https://hub.r6tsl.org/plans), not linked from the site yet.
- `privacy/`: the privacy policy.

**Releasing:** run `./bump-version.sh` before committing, so browsers fetch the new files instead of a saved copy (GitHub Pages lets browsers keep files 10 minutes). A new `.js` file must also be added to the import map in `index.html`.

Calculations copy the app's rules; when a rule changes in the app, change it here too.

## The admin's own data

Signed in with the Apple Account that owns districts in the app, the website also reads that
account's **private database** (read only): each district's `Lookups` zone (full settings, read
as the district's settings) and its campus zones. Notes zones and the copies made for sharing
(teacher, Leader Board, person zones) are skipped (`isOwnDataZone`), so nothing is counted twice
and notes never reach the browser. Cached separately (`<key>:own`) and combined with what's
shared (`combineCaches`); the admin's own district gets every Observer Profile and Leader Board
ranks worked out in the browser (`sampleRanking`).

## Plans and licenses

Switched off (`config.requiresLicense = false`, like the app's `BuildFeatures.requiresLicense`).
When on, the website needs the chosen district's **Complete** plan (or its 30-day grace
period); otherwise it shows **District Plan** plus Shared With You, Settings, and Help. The
license travels in each district's shared settings copies (`license`), and its Ed25519
signature is checked with the public key in `config.js`. All Districts uses the lowest plan
among its districts. The public sample is never locked. Turn it on here when it's turned on in
the app.

## Environments

The site uses **Production** (data shared from TestFlight or App Store builds). Add `?env=dev`
to the address (https://hub.r6tsl.org/?env=dev) for **Development** (data shared from
builds run in Bitrig). Invitations and codes only work in the environment they were made in
(the app adds `env=dev` to the website link in builds from Bitrig). The `InvitationCode`
record type must be deployed to Production for codes from TestFlight builds. Each
environment has its own web key in `config.js` (`apiTokens`).
