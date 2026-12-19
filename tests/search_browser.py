"""Offline mobile check for task search; set CHROMIUM_EXEC for Chromium."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect

repo = Path(__file__).resolve().parent.parent
server = ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=repo))
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'
tasks=[
 {'id':'one','title':'مُراجَعَة إقفال الربع ٤','note':'نسخة التَّقرير ۱۲','category':'المحاسبة','priority':'high'},
 {'id':'two','title':'متابعة المحاسبة ٤','note':'دفتر','category':'عام','priority':'normal'},
 {'id':'three','title':'مراجعة إقفال الربع ٤','category':'عام','done':True},
]
with sync_playwright() as p:
 executable=os.environ.get('CHROMIUM_EXEC')
 browser=p.chromium.launch(executable_path=executable,args=['--no-sandbox']) if executable else p.webkit.launch()
 for width in (320,390):
  c=browser.new_context(viewport={'width':width,'height':760},is_mobile=True,has_touch=True)
  page=c.new_page()
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(url)
  for i in range(100):
   if page.evaluate('() => Boolean(navigator.serviceWorker.controller)'):break
   page.wait_for_timeout(100)
  else:raise AssertionError('No service worker control')
  page.evaluate("tasks=>localStorage.setItem('iphone_tasks_local_v15',JSON.stringify(tasks))",tasks)
  c.set_offline(True)
  page.reload()
  search=page.locator('#searchInput')
  listing=page.locator('#tasksList')
  search.fill('اقفال 4 محاسبة')
  expect(listing).to_contain_text('مُراجَعَة إقفال الربع ٤')
  expect(listing).not_to_contain_text('متابعة المحاسبة')
  search.fill('التقرير 12')
  expect(listing).to_contain_text('مُراجَعَة إقفال الربع ٤')
  search.fill('محاسبة 4')
  expect(listing).to_contain_text('متابعة المحاسبة')
  page.locator('#filterSelect').select_option('high')
  expect(listing).not_to_contain_text('متابعة المحاسبة')
  expect(listing).to_contain_text('مُراجَعَة إقفال الربع ٤')
  search.fill('مهمة غير موجودة')
  expect(listing).to_contain_text('لا توجد مهام مطابقة')
  assert not errors,errors
  c.close()
 browser.close()
server.shutdown()
print('Arabic task search works offline at 320px/390px with multiple terms and priority intersection.')
