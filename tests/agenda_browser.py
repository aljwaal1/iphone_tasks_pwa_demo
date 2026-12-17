"""Optional integration: pip install playwright, then set CHROMIUM_EXEC or install Chromium."""
from datetime import date
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

repo = Path(__file__).resolve().parent.parent
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=repo))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/"
override = os.environ.get("CHROMIUM_EXEC")
opts = {"executable_path": override} if override else {}
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(**opts, args=["--no-sandbox"])
    for width in (320, 390):
        ctx = browser.new_context(viewport={"width": width, "height": 800}, is_mobile=True,
                                  has_touch=True, timezone_id="America/New_York")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        for _ in range(100):
            if page.evaluate("() => Boolean(navigator.serviceWorker.controller)"):
                break
            page.wait_for_timeout(100)
        else:
            raise AssertionError("Service worker did not control the page")
        dates = page.evaluate("""() => {
          const get = (offset) => {
            const d = new Date();
            d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + offset);
            return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
          };
          localStorage.setItem('iphone_tasks_local_v15', JSON.stringify([
            {id:'due-existing',title:'تقرير شهري',due:get(0)+'T09:40',repeat:'monthly',remindBefore:15},
            {id:'not-yet-planned',title:'ملف غير مجدول',due:''},
            {id:'ancient-repeat',title:'مراجعة يومية مؤرشفة',due:'1970-01-01T02:30',repeat:'daily',remindBefore:15}
          ]));
          return [get(0),get(1),get(7)];
        }""")
        page.reload()
        page.locator('[data-view="agenda"]').click()
        today, tomorrow, following = dates
        today_group = page.locator(f'[data-agenda-day="{today}"]')
        tomorrow_group = page.locator(f'[data-agenda-day="{tomorrow}"]')
        expect(page.locator('[data-agenda-day]')).to_have_count(7)
        expect(today_group).to_contain_text("تقرير شهري")
        expect(page.locator('#tasksList')).to_contain_text("مهام بلا موعد")
        page.locator('[data-agenda-nav="1"]').click()
        expect(page.locator(f'[data-agenda-day="{following}"]')).to_be_visible()
        expect(page.locator('#tasksList')).not_to_contain_text("تقرير شهري")
        page.locator('[data-agenda-nav="-1"]').click()
        expect(today_group).to_contain_text("تقرير شهري")
        tomorrow_group.locator('.agenda-add').click()
        expect(page.locator('#taskDateInput')).to_have_value(tomorrow)
        page.locator('#taskTimeInput').fill("11:20")
        page.locator('#taskTitleInput').fill("مراجعة الغد")
        page.locator('#taskForm button[type="submit"]').click()
        expect(tomorrow_group).to_contain_text("مراجعة الغد")
        expect(page.locator('[data-view="agenda"]')).to_have_attribute("aria-pressed", "true")
        today_group.locator('.task-menu-button').click()
        today_group.get_by_role('button', name='تغيير الموعد', exact=True).click()
        expect(page.locator('#taskDateInput')).to_have_value(today)
        page.locator('#taskDateInput').fill(tomorrow)
        page.locator('#taskForm button[type="submit"]').click()
        expect(tomorrow_group).to_contain_text("تقرير شهري")
        actual = page.evaluate("""() => JSON.parse(localStorage.getItem('iphone_tasks_local_v15'))
                                        .find((task) => task.id === 'due-existing')""")
        assert actual['due'] == tomorrow + 'T09:40' and actual['repeat'] == 'monthly'
        assert actual['remindBefore'] == 15 and actual['repeatAnchorDay'] == date.fromisoformat(tomorrow).day
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        ctx.set_offline(True)
        page.reload()
        page.locator('[data-view="agenda"]').click()
        expect(tomorrow_group).to_contain_text("تقرير شهري")
        expect(tomorrow_group).to_contain_text("مراجعة الغد")
        page.locator('[data-view="active"]').click()
        page.locator('[data-id="ancient-repeat"] .complete-button').click()
        resumed=page.evaluate("""() => {
          const tasks=JSON.parse(localStorage.getItem('iphone_tasks_local_v15'));
          const next=tasks.find(x=>x.id==='ancient-repeat');
          const finished=tasks.filter(x=>x.occurrenceOf==='ancient-repeat'&&x.done);
          return [next.due.endsWith('T02:30'),new Date(next.due)>new Date(),next.remindBefore,finished.length,finished[0]?.due];
        }""")
        assert resumed==[True,True,15,1,'1970-01-01T02:30'],resumed
        page.reload()
        expect(page.locator('[data-id="ancient-repeat"]')).to_be_visible()
        assert not errors, errors
        ctx.close()
        print(f"Agenda {width}px: grouping, week navigation, planned add, retains repeat hour, old-series catch-up and completion history, offline reload PASS")
    browser.close()
server.shutdown()
