#!/usr/bin/env python3
"""Writes each page's Content Security Policy (a <meta> tag right after <meta charset>).

The policy tells browsers to run only scripts from this site, plus the page's own inline scripts by
their SHA-256 fingerprint, and to connect only to this site and Observation Hub's Supabase project.
An inline script's fingerprint changes whenever its text does (index.html's import map changes with
every release), so bump-version.sh runs this after raising the version. Run it by hand after editing
any page's inline script: python3 update-csp.py
"""
import base64
import hashlib
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent
SUPABASE = "isjohcfvjgxvcacdvswk.supabase.co"  # config.supabaseURL

APP = [
    "default-src 'self'",
    "script-src 'self' {hashes}",
    # Styles set by code (charts, column widths) and the pages' own <style> blocks.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    f"connect-src 'self' https://{SUPABASE} wss://{SUPABASE}",
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "upgrade-insecure-requests",
]
STATIC = [
    "default-src 'self'",
    "script-src 'self' {hashes}",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self'",
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "upgrade-insecure-requests",
]
PAGES = {
    "index.html": APP,
    "404.html": STATIC,
    "sample/index.html": STATIC,
    "privacy/index.html": STATIC,
    "plans/index.html": STATIC,
}

INLINE_SCRIPT = re.compile(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", re.S)
EXISTING = re.compile(r'\n\s*<meta http-equiv="Content-Security-Policy"[^>]*>')
CHARSET = re.compile(r'<meta charset="utf-8">')


def update(path, policy):
    html = path.read_text()
    hashes = []
    for body in INLINE_SCRIPT.findall(html):
        digest = base64.b64encode(hashlib.sha256(body.encode()).digest()).decode()
        hashes.append(f"'sha256-{digest}'")
    content = "; ".join(directive.format(hashes=" ".join(hashes)).strip() for directive in policy)
    tag = f'<meta http-equiv="Content-Security-Policy" content="{content}">'
    html = EXISTING.sub("", html)
    if not CHARSET.search(html):
        raise SystemExit(f"{path}: no <meta charset> to put the policy after")
    html = CHARSET.sub(lambda m: f"{m.group(0)}\n  {tag}", html, count=1)
    path.write_text(html)
    print(f"{path.relative_to(ROOT)}: {len(hashes)} inline script(s)")


for name, policy in PAGES.items():
    update(ROOT / name, policy)
