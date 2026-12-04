"""The installable PWA in docs/ must match the source HTML and be complete."""

import json

import build_pwa


def test_docs_are_built_from_current_source() -> None:
    source = build_pwa.SOURCE.read_text(encoding="utf-8")
    built = (build_pwa.OUT / "index.html").read_text(encoding="utf-8")
    assert built == build_pwa.build_html(source), "docs/ is outdated - run: uv run build_pwa.py"


def test_manifest_and_offline_files() -> None:
    manifest = json.loads((build_pwa.OUT / "manifest.webmanifest").read_text(encoding="utf-8"))
    assert manifest["display"] == "standalone"
    for icon in manifest["icons"]:
        assert (build_pwa.OUT / icon["src"]).is_file()
    sw = (build_pwa.OUT / "sw.js").read_text(encoding="utf-8")
    assert "schiessbuch-" in sw and "__VERSION__" not in sw
    for name in ("index.html", "manifest.webmanifest", "icons/apple-touch-icon.png"):
        assert f"./{name}" in sw
