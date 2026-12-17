#!/bin/sh
# Raises the version number on every file index.html loads, so browsers fetch the new files
# after a change instead of a saved copy. Run before committing a release: ./bump-version.sh
cd "$(dirname "$0")"
current=$(grep -o 'app.js?v=[0-9]*' index.html | head -1 | sed 's/.*v=//')
next=$((current + 1))
sed -i '' "s/?v=$current\"/?v=$next\"/g" index.html
echo "Version $current → $next"
# The import map is an inline script: its fingerprint in the pages' Content Security Policy changes too.
python3 update-csp.py
