import json, threading, http.server, functools, os, urllib.parse
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8773), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
def v(title, ean, prix):
    return {"volumeInfo":{"title":title,"authors":["Chris Metzen"],"publisher":"Panini Books","industryIdentifiers":[{"type":"ISBN_13","identifier":ean}]},"saleInfo":{"listPrice":{"amount":prix,"currencyCode":"EUR"}}}
R={"items":[v("World of Warcraft : chroniques Volume 1","9782809455496",35),v("World of Warcraft : chroniques Volume 2","9782809463095",35),v("World of Warcraft : Illidan","9782809400000",19.9),v("Chroniques de la guerre de Lodoss - Tome 1","9782000000001",7)]}
VOCAB={'world','of','warcraft','chroniques','illidan','lodoss'}
calls=[]; errs=[]
def gapi(r):
    q=urllib.parse.parse_qs(urllib.parse.urlparse(r.request.url).query).get('q',[''])[0].lower()
    toks=[t.replace('intitle:','').strip('"') for t in q.split()]
    ok='startIndex=0' in r.request.url and all(t in VOCAB or t in (':',) for t in toks)
    calls.append((q,ok)); r.fulfill(status=200, body=json.dumps(R if ok else {}), content_type='application/json')
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1000,'height':900})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    for h in ['https://fonts.googleapis.com/**','https://catalogue.bnf.fr/**','https://covers.openlibrary.org/**','https://images-na.ssl-images-amazon.com/**','https://books.google.com/**','https://openlibrary.org/**']: pg.route(h, lambda r: r.abort())
    pg.route('https://www.googleapis.com/**', gapi)
    pg.goto('http://127.0.0.1:8773/index.html'); pg.wait_for_timeout(300)
    pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300); pg.evaluate("location.hash='series'"); pg.wait_for_timeout(200)
    pg.evaluate("""() => { const db=window.__db; db.set('collections/id1/items/a', {serie:'Bakemonogatari', tome:1, version:'Normale', type:'Manga', editeur:'Pika', auteur:'NisiOisiN', prix:7.2, ean:''});
       db.set('collections/id1/items/b', {serie:"Les Carnets de l'apothicaire", tome:1, version:'Normale', type:'Manga', editeur:'Ki-oon', auteur:'Natsu Hyuuga', prix:7.95, ean:''}); window.__fire(); }""")
    pg.wait_for_timeout(200)
    # 1. faute dans la collection
    pg.fill('#q','carnet apoticaire'); pg.wait_for_timeout(200)
    print('1. collection « carnet apoticaire » ->', pg.eval_on_selector_all('.serie h3','e=>e.map(x=>x.textContent)'))
    # 2. faute dans la recherche en ligne
    pg.fill('#q','warcrafft chroniques'); pg.press('#q','Enter'); pg.wait_for_timeout(1000)
    print('2. en ligne « warcrafft chroniques » ->', pg.inner_text('#res-h'), '|', pg.eval_on_selector_all('#res-list .t','e=>e.map(x=>x.textContent)'), '| livres:', pg.eval_on_selector_all('#res-list .res b','e=>e.map(x=>x.textContent)'))
    pg.screenshot(path='/home/claude/test/p-approx.png', full_page=True)
    # 3. tu voulais dire
    pg.click('#res-close'); pg.fill('#q','bakemonogatri'); pg.press('#q','Enter'); pg.wait_for_timeout(800)
    print('3. « bakemonogatri » ->', pg.inner_text('#res-h'), '|', pg.inner_text('.dym') if pg.query_selector('.dym') else 'pas de suggestion')
    pg.screenshot(path='/home/claude/test/q-dym.png')
    pg.click('.dym'); pg.wait_for_timeout(300); print('   clic suggestion -> hash', pg.evaluate('location.hash'))
    # 4. majuscules + mot incomplet
    pg.click('#sv-back'); pg.fill('#q','WORLD OF WARCRAFT CHRONI'); pg.press('#q','Enter'); pg.wait_for_timeout(800)
    print('4. « WORLD OF WARCRAFT CHRONI » ->', pg.inner_text('#res-h'), '|', pg.eval_on_selector_all('#res-list .t','e=>e.map(x=>x.textContent)'))
    b.close()
print('ERRORS:', errs)
