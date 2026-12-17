#!/bin/sh
# Downloads a library from npm's registry, checks it against npm's published checksum, and saves
# one file from it here, so the website loads its own copy instead of a third-party CDN.
#   ./vendor/update.sh chart.js 4.4.4 dist/chart.umd.js chart-4.4.4.umd.js
#   ./vendor/update.sh @supabase/supabase-js 2.120.0 dist/umd/supabase.js supabase-js-2.120.0.umd.js
# Then point index.html (or account.js) at the new file, delete the old one, and update README.md.
set -e
package="$1"; version="$2"; inside="$3"; saved="$4"
[ -n "$saved" ] || { echo "Usage: $0 <package> <version> <file in package> <name to save>"; exit 1; }
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -sf "https://registry.npmjs.org/$package/$version" -o "$work/meta.json"
tarball=$(plutil -extract dist.tarball raw "$work/meta.json")
integrity=$(plutil -extract dist.integrity raw "$work/meta.json")
curl -sf "$tarball" -o "$work/package.tgz"
algorithm=${integrity%%-*}
expected=${integrity#*-}
actual=$(openssl dgst -"$algorithm" -binary "$work/package.tgz" | openssl base64 -A)
if [ "$actual" != "$expected" ]; then
  echo "Checksum doesn't match npm's ($integrity). Nothing was saved."
  exit 1
fi
tar -xzf "$work/package.tgz" -C "$work"
cp "$work/package/$inside" "$saved"
echo "Saved $saved from $package@$version ($algorithm checksum matches npm's)."
