"""Basic app flows: start, navigation, built-in sample, saving, backup export and import."""

import json
from pathlib import Path

from conftest import TARGETS, evaluate_photo, go, type_text
from playwright.sync_api import Page, expect


def test_start_page(page: Page) -> None:
    expect(page).to_have_title("Trostberg · Schießbuch")
    expect(page.locator("#clubSchedule")).to_be_visible()
    expect(page.locator("#measure")).to_be_hidden()
    expect(page.locator("#status")).to_have_text("Bereit für ein Foto.")
    expect(page.locator("#detectorRow")).to_be_hidden()  # no trained AI model embedded


def test_navigation_and_tabs(page: Page) -> None:
    go(page, "history")
    expect(page.locator("#history")).to_be_visible()
    expect(page.locator("#measure")).to_be_hidden()
    go(page, "measure")
    expect(page.locator("#measure")).to_be_visible()
    page.click("#tabPhoto")
    expect(page.locator("#measure")).to_be_visible()
    assert page.input_value("#profile") == "precision"
    page.click("#tabTeiler")
    assert page.input_value("#profile") == "teiler"


def test_builtin_sample(page: Page) -> None:
    go(page, "measure")
    page.evaluate("document.getElementById('sample').click()")
    page.wait_for_function("() => img && center && hits.length > 0", timeout=30000)
    assert page.evaluate("hits.length") == 4
    expect(page.locator("#total")).to_contain_text("T")


def test_save_export_and_import(page: Page, tmp_path: Path) -> None:
    go(page, "measure")
    evaluation = evaluate_photo(page, TARGETS / "Target Test 2.webp")
    assert len(evaluation.hits) == 10
    type_text(page, "#name", "Test Schütze")
    page.check("#confirmed")
    expect(page.locator("#save")).to_be_enabled()
    page.click("#save")
    expect(page.locator("#saveMessage")).to_contain_text("gespeichert")

    go(page, "history")
    expect(page.locator(".entry")).to_have_count(1)
    expect(page.locator(".entry strong")).to_contain_text("Test Schütze")
    with page.expect_download() as download:
        page.click("#export")
    backup = tmp_path / "backup.json"
    download.value.save_as(backup)
    data = json.loads(backup.read_text(encoding="utf-8"))
    assert data["format"] == "trostberg-schiessbuch" and len(data["records"]) == 1
    assert len(data["records"][0]["hits"]) == 10

    # Import into a fresh browser profile (empty IndexedDB).
    fresh = page.context.browser.new_context().new_page()
    fresh.goto(page.url)
    go(fresh, "history")
    fresh.set_input_files("#restore", backup)
    expect(fresh.locator("#historyStatus")).to_contain_text("1 neue Trainings importiert")
    expect(fresh.locator(".entry")).to_have_count(1)
    fresh.context.close()


def test_reopen_saved_result_keeps_marks(page: Page) -> None:
    go(page, "measure")
    evaluation = evaluate_photo(page, TARGETS / "Target Test 3.webp")  # this photo gets straightened
    type_text(page, "#name", "Reopen")
    page.check("#confirmed")
    page.click("#save")
    expect(page.locator("#saveMessage")).to_contain_text("gespeichert")
    go(page, "history")
    page.click(".entry button:has-text('Foto und Auswertung öffnen')")
    page.wait_for_function("() => document.getElementById('status').textContent.includes('Gespeicherte Auswertung')")
    reopened = page.evaluate("() => ({c: [center.x, center.y], n: hits.length})")
    assert reopened["n"] == len(evaluation.hits)
    expect(page.locator("#measure")).to_be_visible()
    assert abs(reopened["c"][0] - evaluation.center[0]) < 0.01 and abs(reopened["c"][1] - evaluation.center[1]) < 0.01


def test_version_shown(page: Page) -> None:
    go(page, "profile")
    expect(page.locator("#appVersion")).to_contain_text("Version 0.9")
    expect(page.locator("#appVersion")).to_contain_text("Build ")
