"""The installable PWA in docs/ must match the source HTML and be complete."""

import json

import build_pwa


def test_outputs_are_built_from_current_src() -> None:
    assert build_pwa.SOURCE.read_text(encoding="utf-8") == build_pwa.assemble(), "standalone HTML outdated - run: uv run build_pwa.py"
    built = (build_pwa.OUT / "index.html").read_text(encoding="utf-8")
    assert built == build_pwa.build_html(build_pwa.assemble(pwa=True)), "docs/ is outdated - run: uv run build_pwa.py"


def test_version_and_fast_start() -> None:
    page = (build_pwa.OUT / "index.html").read_text(encoding="utf-8")
    online = json.loads((build_pwa.OUT / "version.json").read_text(encoding="utf-8"))
    assert online["version"] == build_pwa.VERSION["version"]
    assert online["build"] == build_pwa.build_id(page), "version.json must name the build of docs/index.html"
    # The installed app loads the .22 sample only on demand; the standalone file keeps everything embedded.
    assert "sample22:'assets/sample-22.png'" in page and (build_pwa.OUT / "assets" / "sample-22.png").is_file()
    assert len(page) < 400_000
    assert "sample22:'data:image/png;base64," in build_pwa.SOURCE.read_text(encoding="utf-8")


def test_all_js_modules_are_built() -> None:
    on_disk = {f.stem for f in (build_pwa.SRC / "js").glob("*.js")}
    assert on_disk == set(build_pwa.JS_MODULES), "add new src/js modules to JS_MODULES in build_pwa.py"


def test_manifest_and_offline_files() -> None:
    manifest = json.loads((build_pwa.OUT / "manifest.webmanifest").read_text(encoding="utf-8"))
    assert manifest["display"] == "standalone"
    for icon in manifest["icons"]:
        assert (build_pwa.OUT / icon["src"]).is_file()
    sw = (build_pwa.OUT / "sw.js").read_text(encoding="utf-8")
    assert "schiessbuch:" in sw and "__VERSION__" not in sw and "__SUBAPPS__" not in sw
    assert "['beta/']" in sw, "live app must leave /beta/ to the beta app"
    for name in ("index.html", "manifest.webmanifest", "icons/apple-touch-icon.png"):
        assert f"./{name}" in sw


def test_beta_build_is_a_separate_app(tmp_path) -> None:
    build_pwa.build(tmp_path, beta=True)
    page = (tmp_path / "index.html").read_text(encoding="utf-8")
    assert "indexedDB.open('trostberg-schiessbuch-beta-v1'" in page  # never touches the real entries
    assert "<title>BETA" in page
    assert json.loads((tmp_path / "manifest.webmanifest").read_text(encoding="utf-8"))["short_name"] == "Schießbuch Beta"
    assert "const SUBAPPS=[];" in (tmp_path / "sw.js").read_text(encoding="utf-8")
