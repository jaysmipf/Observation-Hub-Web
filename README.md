# Observation Insights on the Web

A browser version of Observation Insights for people without an Apple device. It reads the
same iCloud data the app shares (CloudKit JS, the shared database), so a person sees only what
the admin shared with their Apple Account. Notes are never shared. Read-only.

Hosted on GitHub Pages at https://dashboard.r6tsl.org. Plain HTML, CSS, and JavaScript with
no build step: edit the files and push.

## Phase 1: proof of concept (current)

Sign in, accept an invitation, list what's shared with counts, and chart observations per week.
It answers one question before more is built: can the website read the app's campus shares?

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
2. Open https://dashboard.r6tsl.org, sign in with the second Apple Account, paste the
   invitation, and choose Accept Invitation.
3. The campus should be listed with its counts, and the weekly chart should match the app's
   Trends counts by week.

## Moving to real data

Make a Production token with the same settings, put it in `config.js`, and set `environment`
to `"production"`. Production needs the app's schema deployed there (already done).
