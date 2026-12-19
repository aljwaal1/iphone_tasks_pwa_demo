from playwright.sync_api import sync_playwright, expect
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from datetime import datetime, timedelta
import threading, os, sys
app=sys.argv[1]
with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=sys.argv[2])) as srv:
 threading.Thread(target=srv.serve_forever,daemon=True).start()
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_BIN','/tmp/chromium'),args=['--no-sandbox'])
  for width in (320,390):
   ctx=browser.new_context(viewport={'width':width,'height':780},is_mobile=True,has_touch=True,timezone_id='Asia/Amman')
   page=ctx.new_page(); errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(f'http://127.0.0.1:{srv.server_port}/')
   for _ in range(80):
    if page.evaluate('() => Boolean(navigator.serviceWorker.controller)'): break
    page.wait_for_timeout(100)
   else: raise AssertionError('Worker did not control page')
   ctx.set_offline(True); page.reload()
   if app=='shop':
    page.locator('#batchItems summary').click()
    expect(page.locator('#batchSubmit')).to_be_disabled()
    page.locator('#batchInput').fill('• حليب\n- موز\nموز\n')
    expect(page.locator('#batchPreview li')).to_have_text(['حليب','موز'])
    page.locator('#batchSubmit').click()
    expect(page.locator('#batchStatus')).to_contain_text('2')
    state=page.evaluate("() => JSON.parse(localStorage.getItem('smart_shopping_pwa_v2')).items")
    assert len(state)==2 and all(i['priceKnown']==False and i['qty']==1 for i in state)
    page.locator('#batchInput').fill('حليب')
    expect(page.locator('#batchSubmit')).to_be_disabled()
    page.reload(); expect(page.locator('#itemsList')).to_contain_text('موز')
   if app=='task':
    page.locator('#searchInput').fill('شيء آخر')
    page.locator('#quickTaskTitle').fill('اتصل بالمحاسب')
    page.locator('#saveQuickTask').click()
    expect(page.locator('#quickTaskTitle')).to_have_value('')
    expect(page.locator('#searchInput')).to_have_value('شيء آخر')
    expect(page.locator('#quickTaskStatus')).to_contain_text('الفلاتر')
    page.locator('#showQuickTask').click()
    expect(page.locator('#tasksList')).to_contain_text('اتصل بالمحاسب')
    page.reload(); expect(page.locator('#tasksList')).to_contain_text('اتصل بالمحاسب')
   if app=='walk':
    today=page.evaluate("() => { const d=new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-'); }")
    yesterday=(datetime.fromisoformat(today)-timedelta(days=1)).strftime('%Y-%m-%d')
    page.locator('[data-tab=log]').click()
    expect(page.locator('#manualDate')).to_have_value(today)
    page.locator('#manualYesterday').click()
    expect(page.locator('#manualDate')).to_have_value(yesterday)
    page.locator('#manualMinutes').fill('21')
    page.locator('#saveManual').click()
    expect(page.locator('#historyList')).to_contain_text(yesterday)
    saved=page.evaluate("() => JSON.parse(localStorage.getItem('walking_pwa_v2')).sessions")
    assert len(saved)==1 and saved[0]['date']==yesterday and saved[0]['minutes']==21 and saved[0]['km']==0
    page.locator('[data-tab=home]').click(); expect(page.locator('#todayMin')).to_have_text('0')
   assert not errors, errors
   assert page.evaluate('() => document.documentElement.scrollWidth <= window.innerWidth')
   print(app,width,'passed')
   ctx.close()
