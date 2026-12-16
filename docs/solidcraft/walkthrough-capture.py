import asyncio,base64,time,json
from pathlib import Path
from playwright.async_api import async_playwright
out=Path('/Users/amyzhou/Desktop/Code/studio-feedback-shots/solidcraft-workflow/walkthrough-raw')
async def main():
 async with async_playwright() as p:
  b=await p.chromium.connect_over_cdp('http://127.0.0.1:9347');page=next(pg for c in b.contexts for pg in c.pages if pg.url.startswith('t3code-dev:'));s=await page.context.new_cdp_session(page);start=time.time();n=0
  (out/'start').write_text(str(start))
  async def frame(e):
   nonlocal n
   n+=1;(out/f'{n:06}.jpg').write_bytes(base64.b64decode(e['data']))
   with (out/'frames.jsonl').open('a') as f:f.write(json.dumps({'n':n,'t':time.time()-start})+'\n')
   await s.send('Page.screencastFrameAck',{'sessionId':e['sessionId']})
  s.on('Page.screencastFrame',frame)
  await s.send('Page.startScreencast',{'format':'jpeg','quality':85,'maxWidth':1600,'maxHeight':1200,'everyNthFrame':2})
  while not (out/'stop').exists():await asyncio.sleep(.2)
  await s.send('Page.stopScreencast')
asyncio.run(main())
