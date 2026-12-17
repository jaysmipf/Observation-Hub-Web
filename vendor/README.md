# Third-party libraries

The website loads these from its own site, not a CDN, so a compromised CDN or package can't run code
in a signed-in person's browser. Each was downloaded from npm's registry and checked against npm's
published checksum (`update.sh` does both).

| File | Package | License |
|---|---|---|
| `chart-4.4.4.umd.js` | chart.js 4.4.4, `dist/chart.umd.js` | MIT (`chart-LICENSE.md`) |
| `supabase-js-2.120.0.umd.js` | @supabase/supabase-js 2.120.0, `dist/umd/supabase.js` (one file, sets the `supabase` global) | MIT (`supabase-js-LICENSE`) |

To update one: run `update.sh` (see its first lines), point `index.html` at the new file, delete the
old one, update this table, then `./bump-version.sh` and commit. File names carry the version, so
browsers fetch the new file without a cache-busting number.
