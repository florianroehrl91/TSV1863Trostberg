"""Club app: today's dates, calendar periods, navigation and club news (published and drafts)."""

import json

from conftest import go, type_text
from playwright.sync_api import Browser, Page, Route, expect

NEWS_URL = "https://raw.githubusercontent.com/florianroehrl91/TSV1863Trostberg/main/aktuelles.json"


def open_app(browser: Browser, app_url: str, when: str, news: list[dict] | None = None) -> Page:
    """App at a fixed local time (Europe/Berlin); news requests answered locally instead of from GitHub."""
    context = browser.new_context(timezone_id="Europe/Berlin")
    page = context.new_page()
    page.clock.set_fixed_time(when)

    def answer(route: Route) -> None:
        if news is None:
            route.abort()
        else:
            route.fulfill(status=200, content_type="application/json", body=json.dumps(news))

    page.route(NEWS_URL, answer)
    page.goto(app_url)
    return page


def test_today_and_next_date(browser: Browser, app_url: str) -> None:
    page = open_app(browser, app_url, "2026-12-11T10:00:00+01:00")
    expect(page.locator("#scheduleTitle")).to_have_text("Heute im Verein")
    expect(page.locator("#clubList")).to_contain_text("Gaumeisterschaft KK-Standard")
    # A day without dates shows the next one.
    page.context.close()
    page = open_app(browser, app_url, "2027-01-07T10:00:00+01:00")
    expect(page.locator("#clubList")).to_contain_text("Heute keine Termine.")
    expect(page.locator("#clubList .nextClubDate")).to_contain_text("Training Sportschützen")
    page.context.close()


def test_dates_view_week_and_month(browser: Browser, app_url: str) -> None:
    page = open_app(browser, app_url, "2026-12-11T10:00:00+01:00")
    go(page, "dates")
    expect(page.locator("#scheduleTitle")).to_have_text("Vereinstermine")
    expect(page.locator("#clubList h3").first).to_contain_text("Montag, 7. Dezember 2026")
    page.click("[data-period=month]")
    expect(page.locator("#clubList")).to_contain_text("Weihnachtsschießen")
    expect(page.locator("#clubList")).to_contain_text("Schießstand geschlossen")
    page.context.close()


def test_published_news_and_offline_copy(browser: Browser, app_url: str) -> None:
    news = [
        {"title": "Weihnachtsfeier", "body": "Am Samstag ab 19 Uhr.", "start": "2026-12-01T00:00", "end": "2026-12-31T23:59"},
        {"title": "Abgelaufen", "body": "Nicht mehr zeigen.", "start": "2026-11-01T00:00", "end": "2026-11-30T23:59"},
    ]
    page = open_app(browser, app_url, "2026-12-11T10:00:00+01:00", news)
    expect(page.locator("#publishedNews article")).to_have_count(1)
    expect(page.locator("#publishedNews")).to_contain_text("Weihnachtsfeier")
    # Next start without network: the last loaded list is still shown.
    page.unroute(NEWS_URL)
    page.route(NEWS_URL, lambda route: route.abort())
    page.reload()
    expect(page.locator("#publishedNews")).to_contain_text("Weihnachtsfeier")
    page.context.close()


def test_news_draft_preview(page: Page) -> None:
    go(page, "profile")
    page.click("#homeAdministration summary")
    type_text(page, "#newsTitle", "Testmeldung")
    type_text(page, "#newsBody", "Nur ein Test.")
    type_text(page, "#newsStart", "2026-12-01T08:00")
    type_text(page, "#newsEnd", "2026-12-31T20:00")
    page.click("#newsSave")
    expect(page.locator("#announcementStatus")).to_contain_text("Entwurf gespeichert")
    page.click("#newsShowPreview")
    expect(page.locator("#newsStartPreview")).to_be_visible()
    expect(page.locator("#newsStartPreviewCards")).to_contain_text("Testmeldung")
    go(page, "profile")
    page.locator("#newsExport").evaluate("e => e.scrollIntoView({block: 'center'})")  # not under the bottom bar
    # Chromium in this test environment (WSL) crashes when selecting text in a multi-line textarea, even on an
    # empty page; select/focus are therefore stubbed. The copy logic itself is tested.
    page.evaluate(
        "HTMLTextAreaElement.prototype.select = () => {}; HTMLTextAreaElement.prototype.focus = () => {};"
        " navigator.clipboard.writeText = async () => {}"
    )
    page.click("#newsExport")
    assert json.loads(page.input_value("#newsPublishText"))[0]["title"] == "Testmeldung"
