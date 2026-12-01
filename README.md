# Observation Insights on the Web

A browser version of Observation Insights for people without an Apple device. It reads the
same iCloud data the app shares (CloudKit JS, the shared database), so a person sees only what
the admin shared with their Apple Account. Notes are never shared. Read-only.

Hosted on GitHub Pages at https://dashboard.r6tsl.org. Plain HTML, CSS, and JavaScript with
no build step: edit the files and push.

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

**Not on the website yet:** PDF export, Copy as Image, Saved Views, Data Table column dragging,
full-screen cards, and the richer chart callouts.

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
- `names.js`: how names are shown (the app's NameStyle and Name Corrections).
- `config.js`: container, environment, and web key.

**Releasing:** run `./bump-version.sh` before committing, so browsers fetch the new files instead of a saved copy (GitHub Pages lets browsers keep files 10 minutes). A new `.js` file must also be added to the import map in `index.html`.

Calculations copy the app's rules; when a rule changes in the app, change it here too.

## One-time setup

1. **CloudKit web token** (CloudKit Console › the Observation Insights container ›
   Development › Tokens & Keys › API Tokens › +):
   - Name: Website
   - Sign In Callback: Post Message
   - Allowed Origins: `https://dashboard.r6tsl.org`
   - Copy the token into `config.js` (`apiToken`).
2. **GitHub repository**: a new public repository (for example `observation-insights-web`),
   with this folder pushed to its `main` branch.
3. **GitHub Pages**: repository Settings › Pages › Deploy from a branch › `main` / root.
   Custom domain: `dashboard.r6tsl.org`, then Enforce HTTPS once it's offered.
4. **DNS** (where r6tsl.org is managed): a CNAME record `dashboard` → `<github-user>.github.io`.

## Testing phase 1

1. In a build of the app from Bitrig (iCloud Development), share a test district's campus with
   the second Apple Account and copy the invitation.
2. Open the website link in the invitation (or https://dashboard.r6tsl.org/?env=dev), sign in
   with the second Apple Account, and choose Accept Invitation (the code is filled in; or paste
   the invitation).
3. The campus should be listed with its counts, and the weekly chart should match the app's
   Trends counts by week.

## Environments

The site uses **Production** (data shared from TestFlight or App Store builds). Add `?env=dev`
to the address (https://dashboard.r6tsl.org/?env=dev) for **Development** (data shared from
builds run in Bitrig). Invitations and codes only work in the environment they were made in
(the app adds `env=dev` to the website link in builds from Bitrig). The `InvitationCode`
record type must be deployed to Production for codes from TestFlight builds. Each
environment has its own web key in `config.js` (`apiTokens`).
