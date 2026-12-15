import json, threading, http.server, functools, os, urllib.parse, time
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8774), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
def v(n, ean): return {"volumeInfo":{"title":f"Dandadan - Tome {n}","authors":["Yukinobu Tatsu"],"publisher":"Crunchyroll","industryIdentifiers":[{"type":"ISBN_13","identifier":ean}]},"saleInfo":{"listPrice":{"amount":7.2,"currencyCode":"EUR"}}}
FEW={"items":[v(n, f"97828203{n:05d}") for n in (1,2,3)]}
ALL={"items":[v(n, f"97828203{n:05d}") for n in range(1,21)]}
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1000,'height':900})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    for h in ['https://fonts.googleapis.com/**','https://catalogue.bnf.fr/**','https://covers.openlibrary.org/**','https://images-na.ssl-images-amazon.com/**','https://books.google.com/**','https://openlibrary.org/**']: pg.route(h, lambda r: r.abort())
    def gapi(r):
        q=urllib.parse.parse_qs(urllib.parse.urlparse(r.request.url).query).get('q',[''])[0]
        if 'startIndex=0' not in r.request.url: return r.fulfill(status=200, body='{}', content_type='application/json')
        if q.startswith('intitle:"'): time.sleep(3); return r.fulfill(status=200, body=json.dumps(ALL), content_type='application/json')
        r.fulfill(status=200, body=json.dumps(FEW), content_type='application/json')
    pg.route('https://www.googleapis.com/**', gapi)
    pg.goto('http://127.0.0.1:8774/index.html'); pg.wait_for_timeout(300)
    pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300); pg.evaluate("location.hash='series'"); pg.wait_for_timeout(200)
    pg.fill('#q','dandadan'); pg.press('#q','Enter'); pg.wait_for_timeout(600)
    pg.click('#res-list .ed >> nth=0'); pg.wait_for_timeout(500)
    print('aperçu immédiat :', pg.inner_text('#sv-status'), '| tuiles:', pg.locator('#sv-grid .tc').count(), '| bouton:', pg.inner_text('#sv-all'), pg.is_disabled('#sv-all'))
    pg.screenshot(path='/home/claude/test/r-preview-early.png')
    pg.wait_for_timeout(3500)
    print('après recherche :', pg.locator('#sv-grid .tc').count(), 'tuiles | bouton:', pg.inner_text('#sv-all'))
    pg.screenshot(path='/home/claude/test/s-preview-full.png')
    pg.click('#sv-follow'); pg.wait_for_timeout(500)
    print('après « sans tome » :', pg.evaluate('location.hash'), '|', pg.inner_text('#sv-stats'))
    pg.click('#sv-back'); pg.wait_for_timeout(300)
    pg.screenshot(path='/home/claude/test/t-list.png')
    print('carte :', pg.inner_text('.serie'))
    pg.fill('#q','danda'); pg.wait_for_timeout(200); print('filtre « danda » :', pg.locator('.serie').count(), 'série(s)')
    pg.fill('#q',''); pg.click('a.head'); pg.wait_for_timeout(300); pg.click('[data-have="1"]'); pg.wait_for_timeout(400)
    print('après Je l\'ai T1 :', pg.inner_text('#sv-stats'))
    d=pg.evaluate("Object.fromEntries(window.__db)")
    print('items:', [(x['serie'],x['tome']) for k,x in d.items() if '/items/' in k], '| catalogue suivie:', [(x.get('suivie'), len(x['tomes']), x.get('type')) for k,x in d.items() if '/catalogue/' in k])
    b.close()
print('ERRORS:', errs)
