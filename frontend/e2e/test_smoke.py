"""Browser-level smoke tests for the frontend in mock mode.

Run against a local Vite dev server (or another server configured for mock mode):
  VITE_USE_MOCKS=true npm run dev -- --host 127.0.0.1
  FRONTEND_BASE_URL=http://127.0.0.1:5173 pytest -q e2e
"""
import os
import re

import pytest
from playwright.sync_api import Page, sync_playwright

BASE_URL = os.getenv("FRONTEND_BASE_URL", "http://127.0.0.1:4173")
# Pages are loaded once their HTML is in ("domcontentloaded"), and each test then waits for the heading or URL
# it needs. Not "networkidle": a signed-in page keeps its notification stream open, so the network never goes
# idle against the real backend.


@pytest.fixture
def page() -> Page:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context()
        current_page = context.new_page()
        yield current_page
        context.close()
        browser.close()


# The demo person each role signs in as, from the account chooser behind "Sign in with Google" (mocks/seed.ts).
DEMO_PEOPLE = {"Student": "Aarav Sen", "Mentor": "Meera Iyer", "Admin": "Program Admin"}


def sign_in(page: Page, role: str, expected_path: str) -> None:
    response = page.goto(f"{BASE_URL}/login", wait_until="domcontentloaded")
    assert response is not None and response.status == 200
    page.get_by_role("button", name="Sign in with Google").click()
    # Each account reads "<name> · <role>", so match the name at the start of that line.
    person = re.compile(rf"^{re.escape(DEMO_PEOPLE[role])} · ")
    page.get_by_role("list", name="Demo accounts").get_by_text(person).click()
    page.wait_for_url(re.compile(re.escape(expected_path) + r"/?$"))
    assert page.locator("body").inner_text().strip()


def test_student_can_sign_in_and_open_mentor_search(page: Page) -> None:
    sign_in(page, "Student", "/student")
    page.goto(f"{BASE_URL}/mentors", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Find a mentor").wait_for()
    assert page.url.endswith("/mentors")


def test_mentor_can_sign_in_and_open_request_inbox(page: Page) -> None:
    sign_in(page, "Mentor", "/mentor")
    page.goto(f"{BASE_URL}/mentor/requests", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Requests").wait_for()
    assert page.url.endswith("/mentor/requests")


def test_admin_can_sign_in_and_open_insights(page: Page) -> None:
    sign_in(page, "Admin", "/admin")
    page.get_by_role("heading", name=re.compile("Insights")).wait_for()
    page.goto(f"{BASE_URL}/admin/users", wait_until="domcontentloaded")
    page.get_by_role("heading", name="Users").wait_for()
    assert page.url.endswith("/admin/users")


def test_student_is_redirected_from_admin_pages(page: Page) -> None:
    sign_in(page, "Student", "/student")
    page.goto(f"{BASE_URL}/admin/users", wait_until="domcontentloaded")
    page.wait_for_url(re.compile(re.escape("/student") + r"/?$"))
    assert page.url.endswith("/student")


def test_student_session_survives_a_full_page_reload(page: Page) -> None:
    sign_in(page, "Student", "/student")
    page.reload(wait_until="domcontentloaded")
    page.get_by_role("heading", name=re.compile(r"Good (morning|afternoon|evening), Aarav")).wait_for()
    assert page.url.endswith("/student")


def test_mentor_is_redirected_away_from_admin_pages(page: Page) -> None:
    sign_in(page, "Mentor", "/mentor")
    page.goto(f"{BASE_URL}/admin/users", wait_until="domcontentloaded")
    page.wait_for_url(re.compile(re.escape("/mentor") + r"/?$"))
    assert page.url.endswith("/mentor")


def test_guest_is_redirected_to_login_from_protected_pages(page: Page) -> None:
    response = page.goto(f"{BASE_URL}/admin/users", wait_until="domcontentloaded")
    assert response is not None and response.status == 200
    page.wait_for_url(re.compile(re.escape("/login") + r"/?$"))
    page.get_by_role("heading", name="Log in").wait_for()
