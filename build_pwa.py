# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow==11.3.0"]
# ///
"""Build the app from src/: the standalone Trostberg_Schiessbuch_v0_8.html and the installable PWA in docs/.

Edit the code in src/ (index.html, css/, js/, assets/), then build, commit and push:
    uv run build_pwa.py

The GitHub Actions workflow publishes main at the site root and develop at /beta/:
    uv run build_pwa.py --beta --out site/beta
The beta is a separate app: own name and icon badge, own offline cache and own Schießbuch storage,
so testing can never touch the real entries.
"""

import argparse
import base64
import hashlib
import json
import re
import shutil
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).parent
SRC = ROOT / "src"
SOURCE = ROOT / "Trostberg_Schiessbuch_v0_8.html"  # generated standalone file (works offline as a single file)
# Concatenated in this order into one classic <script>; top-level names stay global.
JS_MODULES = (
    "core",
    "photo",
    "camera",
    "holes",
    "target",
    "straighten",
    "holenet-weights",
    "holenet",
    "detection",
    "zoom",
    "schiessbuch",
    "init",
    "club",
    "version",
)
ASSETS = {"logo": "logo.png", "sample22": "sample-22.png"}
LAZY_ASSETS = {"sample22"}  # installed app: separate file, downloaded in the background for offline use
VERSION = json.loads((SRC / "version.json").read_text(encoding="utf-8"))
OUT = ROOT / "docs"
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
// One cache per app location: the main app and the beta share the github.io origin.
const SCOPE=new URL('./',self.location).pathname,PREFIX='schiessbuch:'+SCOPE+':',CACHE=PREFIX+'__VERSION__';
const SUBAPPS=__SUBAPPS__; // apps below this one (beta/) handle their own requests
const FILES=['./','./index.html','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png','./icons/apple-touch-icon.png','./assets/sample-22.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&(k.startsWith(PREFIX)||(SUBAPPS.length&&k.startsWith('schiessbuch-')))).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
 const req=e.request,url=new URL(req.url);if(req.method!=='GET'||url.origin!==location.origin||SUBAPPS.some(p=>url.pathname.startsWith(SCOPE+p)))return;
 // Page: network first so updates arrive, cached copy when offline.
 if(req.mode==='navigate'){e.respondWith(fetch(req).then(r=>{const copy=r.clone();caches.open(CACHE).then(c=>c.put('./index.html',copy));return r;}).catch(()=>caches.match('./index.html')));return;}
 e.respondWith(caches.match(req).then(hit=>hit||fetch(req)));
});
"""

BETA_REPLACEMENTS = (
    ("<title>Trostberg · Schießbuch</title>", "<title>BETA · Trostberg · Schießbuch</title>"),
    ("<h1>Sportschützen Trostberg</h1>", '<h1>Sportschützen Trostberg <span style="color:#f08c00">BETA</span></h1>'),
    ("indexedDB.open('trostberg-schiessbuch-v1'", "indexedDB.open('trostberg-schiessbuch-beta-v1'"),  # separate entries
)


def asset_url(key: str, name: str, pwa: bool) -> str:
    if pwa and key in LAZY_ASSETS:
        return f"assets/{name}"
    return "data:image/png;base64," + base64.b64encode((SRC / "assets" / name).read_bytes()).decode()


def assemble(pwa: bool = False) -> str:
    """HTML from src/: template + inlined CSS, assets and JS modules.

    pwa=False: standalone single file (all assets embedded). pwa=True: large assets stay separate files,
    so the installed app starts faster. The build id is a hash of the page content.
    """
    template = (SRC / "index.html").read_text(encoding="utf-8")
    template = re.sub(r"\A<!--.*?-->\n", "", template, flags=re.DOTALL)  # source-only note
    assets = ",".join(f"{key}:'{asset_url(key, name, pwa)}'" for key, name in ASSETS.items())
    version = f"const APP_VERSION={{version:'{VERSION['version']}',date:'{VERSION['date']}',build:'__BUILD__'}};\n"
    js = (
        "'use strict';\nconst ASSETS={"
        + assets
        + "};\n"
        + version
        + "".join((SRC / "js" / f"{m}.js").read_text(encoding="utf-8") for m in JS_MODULES)
    )
    css = (SRC / "css" / "app.css").read_text(encoding="utf-8")
    html = template.replace("/* @inline css/app.css */", css).replace("// @inline js", js)
    html = html.replace("<!doctype html>", "<!doctype html><!-- Generated from src/ by build_pwa.py - do not edit this file. -->", 1)
    return html.replace("__BUILD__", hashlib.sha256(html.encode()).hexdigest()[:8], 1)


def build_id(html: str) -> str:
    return re.search(r"build:'([0-9a-f]{8})'", html).group(1)


def extract_logo() -> Image.Image:
    return Image.open(SRC / "assets" / "logo.png").convert("RGBA")


def icon(logo: Image.Image, size: int, content_ratio: float, badge: str = "") -> Image.Image:
    canvas = Image.new("RGBA", (size, size), BACKGROUND)
    inner = round(size * content_ratio)
    factor = inner / max(logo.size)  # may upscale: the embedded logo is small
    scaled = logo.resize((round(logo.width * factor), round(logo.height * factor)), Image.Resampling.LANCZOS)
    canvas.alpha_composite(scaled, ((size - scaled.width) // 2, (size - scaled.height) // 2))
    if badge:  # orange band so the beta is easy to tell apart on the home screen
        draw = ImageDraw.Draw(canvas)
        band = round(size * 0.24)
        draw.rectangle((0, size - band, size, size), fill="#f08c00")
        font = ImageFont.load_default(size=round(band * 0.7))
        draw.text((size / 2, size - band / 2), badge, fill="#1a1200", font=font, anchor="mm")
    return canvas.convert("RGB")


def build_html(html: str, beta: bool = False) -> str:
    if beta:
        for old, new in BETA_REPLACEMENTS:
            if html.count(old) != 1:
                raise SystemExit(f"Beta build: expected exactly one {old!r} in the source HTML.")
            html = html.replace(old, new)
    title_end = html.index("</title>") + len("</title>")
    head = HEAD_TAGS.replace('content="Schießbuch"', 'content="Schießbuch Beta"') if beta else HEAD_TAGS
    html = html[:title_end] + head + html[title_end:]
    script_end = html.rindex("</script>")
    return html[:script_end] + SW_REGISTRATION + html[script_end:]


def manifest(beta: bool = False) -> dict[str, object]:
    return {
        "name": "BETA · Trostberg · Schießbuch" if beta else "Trostberg · Schießbuch",
        "short_name": "Schießbuch Beta" if beta else "Schießbuch",
        "description": "Fotoauswertung von Schießscheiben – Teiler und Ringe, offline.",
        "lang": "de",
        "start_url": "./",
        "scope": "./",
        "display": "standalone",
        "background_color": BACKGROUND,
        "theme_color": BACKGROUND,
        "icons": [
            {"src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
            {"src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
            {"src": "icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
        ],
    }


def build(out: Path, beta: bool) -> None:
    if not beta and out == OUT.resolve():
        SOURCE.write_text(assemble(), encoding="utf-8")
    source = assemble(pwa=True)
    if out.exists():
        shutil.rmtree(out)
    icons = out / "icons"
    icons.mkdir(parents=True)

    logo = extract_logo()
    badge = "BETA" if beta else ""
    icon(logo, 192, 0.9, badge).save(icons / "icon-192.png", optimize=True)
    icon(logo, 512, 0.9, badge).save(icons / "icon-512.png", optimize=True)
    icon(logo, 512, 0.7, badge).save(icons / "icon-maskable-512.png", optimize=True)  # Android safe zone
    icon(logo, 180, 0.85, badge).save(icons / "apple-touch-icon.png", optimize=True)

    page = build_html(source, beta)
    (out / "index.html").write_text(page, encoding="utf-8")
    (out / "assets").mkdir()
    for key, name in ASSETS.items():
        if key in LAZY_ASSETS:
            shutil.copyfile(SRC / "assets" / name, out / "assets" / name)
    (out / "version.json").write_text(json.dumps({**VERSION, "build": build_id(source)}), encoding="utf-8")
    (out / "manifest.webmanifest").write_text(json.dumps(manifest(beta), ensure_ascii=False, indent=2), encoding="utf-8")
    version = hashlib.sha256(page.encode()).hexdigest()[:12]
    subapps = "[]" if beta else "['beta/']"
    (out / "sw.js").write_text(SW_TEMPLATE.replace("__VERSION__", version).replace("__SUBAPPS__", subapps), encoding="utf-8")
    (out / ".nojekyll").write_text("", encoding="utf-8")
    print(f"{'Beta ' if beta else ''}PWA {VERSION['version']} (build {build_id(source)}) built in {out} - {len(page) // 1024} KB page")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the installable PWA from the source HTML.")
    parser.add_argument("--beta", action="store_true", help="test version: own name, icon badge, cache and storage")
    parser.add_argument("--out", type=Path, default=OUT, help="output folder (default: docs)")
    args = parser.parse_args()
    build(args.out.resolve(), args.beta)


if __name__ == "__main__":
    main()
