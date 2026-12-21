from playwright.sync_api import sync_playwright
from pathlib import Path
import time, os
base=Path('scratch')
with sync_playwright() as p:
 b=p.chromium.launch(headless=False,executable_path=str(next((Path(os.environ["LOCALAPPDATA"])/"ms-playwright"/"chromium-1259").rglob("chrome.exe"))))
 page=b.new_page(viewport=None)
 page.goto('http://127.0.0.1:18103',wait_until='domcontentloaded',timeout=200000)
 def report():
  (base/'browser-dialog3.txt').write_text(page.url+'\n'+page.locator('body').inner_text()[:750]+'\n'+str(page.locator('input').evaluate_all("els=>els.map(e=>[e.placeholder,e.type])")),encoding='utf8')
 for i in range(180):
  page.wait_for_timeout(1000)
  if i%4==0:
   report()
   page.screenshot(path='scratch/dialog-screen.png')
  if page.get_by_text('Đăng nhập',exact=True).count() and not page.locator('input').count():
   page.get_by_text('Đăng nhập',exact=True).last.click(timeout=5000)
   continue
  if page.locator('input[type=password]').count():
   page.locator('input').first.fill('smoke.trainer@example.com')
   page.locator('input[type=password]').first.fill(os.environ['GYM_TEST_PASS'])
   page.locator('input[type=password]').first.press('Enter')
   page.wait_for_timeout(2000)
   if page.locator('input[type=password]').count() and 'sai' not in page.locator('body').inner_text():page.get_by_text('Đăng nhập',exact=True).last.click(timeout=6000)
   page.wait_for_timeout(4500)
   report()
   break
 for i in range(120):
  page.wait_for_timeout(1000)
  report()
  if page.get_by_text('Tiếp tục mà chưa nhập thông tin',exact=True).count():
   page.get_by_text('Tiếp tục mà chưa nhập thông tin',exact=True).first.click()
   page.wait_for_timeout(3500)
  page.screenshot(path='scratch/coach-view.png')
  action=base/'coach-action.txt'
  if action.exists():
   v=action.read_text(encoding='utf-8-sig').strip()
   action.unlink()
   if v.startswith('click '):
    x,y=map(int,v.split()[1:])
    page.mouse.click(x,y)
   if v=='done':break
 while b.is_connected() and not page.is_closed():page.wait_for_timeout(5000)

