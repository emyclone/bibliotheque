import json, threading, http.server, functools, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8771), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
def v(title, ean, prix, pub="Panini Books", sub=None):
    vi={"title":title,"authors":["Chris Metzen","Matt Burns"],"publisher":pub,"industryIdentifiers":[{"type":"ISBN_13","identifier":ean}]}
    if sub: vi["subtitle"]=sub
    return {"volumeInfo":vi,"saleInfo":{"listPrice":{"amount":prix,"currencyCode":"EUR"}}}
R={"items":[v("World of Warcraft : chroniques. Vol. I","9782809455496",35),v("World of Warcraft : chroniques","9782809463095",35,sub="Volume 2"),
  v("World of Warcraft : chroniques Volume 3","9782809470031",35),v("World of Warcraft : chroniques - Volume 4","9791039129756",39),
  v("World of Warcraft : Illidan","9782809400000",19.9),v("World of Warcraft : chroniques - Coffret","9782809480000",99)]}
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1100,'height':900})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    for h in ['https://fonts.googleapis.com/**','https://catalogue.bnf.fr/**','https://covers.openlibrary.org/**','https://images-na.ssl-images-amazon.com/**','https://books.google.com/**','https://openlibrary.org/**']: pg.route(h, lambda r: r.abort())
    pg.route('https://www.googleapis.com/**', lambda r: r.fulfill(status=200, body=json.dumps(R if 'startIndex=0' in r.request.url else {}), content_type='application/json'))
    pg.goto('http://127.0.0.1:8771/index.html'); pg.wait_for_timeout(300)
    pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300); pg.evaluate("location.hash='series'"); pg.wait_for_timeout(200)
    pg.evaluate("""() => { window.__db.set('collections/id1/items/x', {serie:'Bakemonogatari', tome:1, version:'Normale', type:'Manga', editeur:'Pika', auteur:'', prix:7.2, ean:'9782811650019'}); window.__fire(); }""")
    pg.fill('#q','World of warcraft chroni'); pg.press('#q','Enter'); pg.wait_for_timeout(800)
    pg.screenshot(path='/home/claude/test/m-search.png', full_page=True)
    pg.click('#res-list .ed >> nth=0'); pg.wait_for_timeout(1000)
    pg.screenshot(path='/home/claude/test/n-preview.png', full_page=True)
    pg.select_option('#sv-type','Artbook'); pg.fill('#sv-from','1'); pg.fill('#sv-to','4'); pg.click('#sv-range'); pg.wait_for_timeout(600)
    pg.screenshot(path='/home/claude/test/o-created.png', full_page=True)
    print('hash:', pg.evaluate('location.hash'))
    d=pg.evaluate("Object.fromEntries(window.__db)")
    print(json.dumps({k:(x['serie'],x['tome'],x['ean'],x['prix'],x['type']) for k,x in d.items() if '/items/' in k}, ensure_ascii=False))
    print('catalogue:', [(k, [(t['t'],t['ean']) for t in x['tomes']]) for k,x in d.items() if '/catalogue/' in k])
    b.close()
print('ERRORS:', errs)
