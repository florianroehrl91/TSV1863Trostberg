# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow==11.3.0"]
# ///
"""Build the installable PWA in ./docs from the standalone Schießbuch HTML file.

The source HTML stays untouched. GitHub Pages serves ./docs.
Re-run after every change to the HTML, then commit and push:
    uv run build_pwa.py
"""

import base64
import hashlib
import io
import json
import re
import shutil
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).parent
SOURCE = ROOT / "Trostberg_Schiessbuch_v0_8.html"
OUT = ROOT / "docs"
ICONS = OUT / "icons"
BACKGROUND = "#0b1420"

HEAD_TAGS = (
    '<link rel="manifest" href="manifest.webmanifest">'
    f'<meta name="theme-color" content="{BACKGROUND}">'
    '<link rel="icon" type="image/png" href="icons/icon-192.png">'
    '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">'
    '<meta name="mobile-web-app-capable" content="yes">'
    '<meta name="apple-mobile-web-app-capable" content="yes">'
    '<meta name="apple-mobile-web-app-status-bar-style" content="black">'
    '<meta name="apple-mobile-web-app-title" content="Schießbuch">'
)

# Offline cache + ask the browser not to evict IndexedDB (important on iOS).
SW_REGISTRATION = (
    "if('serviceWorker' in navigator)addEventListener('load',()=>"
    "navigator.serviceWorker.register('sw.js').catch(e=>console.warn('Service Worker:',e)));"
    "if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});\n"
)

SW_TEMPLATE = """'use strict';
const CACHE='schiessbuch-__VERSION__';
const FILES=['./','./index.html','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png','./icons/apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
 const req=e.request;if(req.method!=='GET'||new URL(req.url).origin!==location.origin)return;
 // Page: network first so updates arrive, cached copy when offline.
 if(req.mode==='navigate'){e.respondWith(fetch(req).then(r=>{const copy=r.clone();caches.open(CACHE).then(c=>c.put('./index.html',copy));return r;}).catch(()=>caches.match('./index.html')));return;}
 e.respondWith(caches.match(req).then(hit=>hit||fetch(req)));
});
"""


def extract_logo(html: str) -> Image.Image:
    match = re.search(
        r"\$\('logo'\)\.src='data:image/png;base64,([A-Za-z0-9+/=]+)'", html
    )
    if not match:
        raise SystemExit("Logo not found in source HTML.")
    return Image.open(io.BytesIO(base64.b64decode(match.group(1)))).convert("RGBA")


def icon(logo: Image.Image, size: int, content_ratio: float) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), BACKGROUND)
    inner = round(size * content_ratio)
    factor = inner / max(logo.size)  # may upscale: the embedded logo is small
    scaled = logo.resize(
        (round(logo.width * factor), round(logo.height * factor)),
        Image.Resampling.LANCZOS,
    )
    canvas.alpha_composite(
        scaled, ((size - scaled.width) // 2, (size - scaled.height) // 2)
    )
    return canvas.convert("RGB")


def build_html(html: str) -> str:
    title_end = html.index("</title>") + len("</title>")
    html = html[:title_end] + HEAD_TAGS + html[title_end:]
    script_end = html.rindex("</script>")
    return html[:script_end] + SW_REGISTRATION + html[script_end:]


def manifest() -> dict[str, object]:
    return {
        "name": "Trostberg · Schießbuch",
        "short_name": "Schießbuch",
        "description": "Fotoauswertung von Schießscheiben – Teiler und Ringe, offline.",
        "lang": "de",
        "start_url": "./",
        "scope": "./",
        "display": "standalone",
        "background_color": BACKGROUND,
        "theme_color": BACKGROUND,
        "icons": [
            {
                "src": "icons/icon-192.png",
                "sizes": "192x192",
                "type": "image/png",
                "purpose": "any",
            },
            {
                "src": "icons/icon-512.png",
                "sizes": "512x512",
                "type": "image/png",
                "purpose": "any",
            },
            {
                "src": "icons/icon-maskable-512.png",
                "sizes": "512x512",
                "type": "image/png",
                "purpose": "maskable",
            },
        ],
    }


def main() -> None:
    source = SOURCE.read_text(encoding="utf-8")
    if OUT.exists():
        shutil.rmtree(OUT)
    ICONS.mkdir(parents=True)

    logo = extract_logo(source)
    icon(logo, 192, 0.9).save(ICONS / "icon-192.png", optimize=True)
    icon(logo, 512, 0.9).save(ICONS / "icon-512.png", optimize=True)
    icon(logo, 512, 0.7).save(
        ICONS / "icon-maskable-512.png", optimize=True
    )  # Android safe zone
    icon(logo, 180, 0.85).save(ICONS / "apple-touch-icon.png", optimize=True)

    page = build_html(source)
    (OUT / "index.html").write_text(page, encoding="utf-8")
    (OUT / "manifest.webmanifest").write_text(
        json.dumps(manifest(), ensure_ascii=False, indent=2), encoding="utf-8"
    )
    version = hashlib.sha256(page.encode()).hexdigest()[:12]
    (OUT / "sw.js").write_text(
        SW_TEMPLATE.replace("__VERSION__", version), encoding="utf-8"
    )
    (OUT / ".nojekyll").write_text("", encoding="utf-8")
    print(f"PWA built in {OUT} (cache version {version})")


if __name__ == "__main__":
    main()
