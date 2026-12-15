import json, threading, http.server, functools, os, urllib.parse, time
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8782), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
COVER=open('/home/claude/test/cover.jpg','rb').read()
def v(n, date): return {"volumeInfo":{"title":f"Dragon Ball Super - Tome {n}","authors":["Akira Toriyama"],"publisher":"Glénat","publishedDate":date,"industryIdentifiers":[{"type":"ISBN_13","identifier":f"97823440518{n:02d}"}]},"saleInfo":{"listPrice":{"amount":6.9,"currencyCode":"EUR"}}}
DBS={"items":[v(n, "2020-01-10") for n in range(1,23)] + [v(23,'2027-02-04'), v(24,'2027-06')]}
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    for vp,nm,cs in [({'width':1100,'height':900},'desk','light'),({'width':390,'height':844},'mob','dark')]:
        pg=b.new_page(viewport=vp, color_scheme=cs); pg.on('pageerror', lambda e: errs.append(str(e)))
        for h in ['https://catalogue.bnf.fr/**','https://covers.openlibrary.org/**','https://books.google.com/**','https://openlibrary.org/**','https://fonts.googleapis.com/**']: pg.route(h, lambda r: r.abort())
        pg.route('https://images-na.ssl-images-amazon.com/**', lambda r: r.fulfill(status=200, body=COVER, content_type='image/jpeg'))
        def gapi(r):
            time.sleep(1.6)
            q=urllib.parse.parse_qs(urllib.parse.urlparse(r.request.url).query).get('q',[''])[0]
            r.fulfill(status=200, body=json.dumps(DBS if 'dragon ball super' in q.lower() and 'startIndex=0' in r.request.url else {}), content_type='application/json')
        pg.route('https://www.googleapis.com/**', gapi)
        pg.goto('http://127.0.0.1:8782/index.html'); pg.wait_for_timeout(300)
        pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
        print(nm, 'accueil vide :', pg.is_visible('#hp-empty'))
        pg.evaluate("""() => { const db=window.__db; const now=Date.now(), D=864e5; const base={notes:'', titre:'', version:'Normale'};
          [14,16,17,20].forEach((t,i)=> db.set('collections/id1/items/d'+t, {...base, serie:'Dragon Ball Super', auteur:'Akira Toriyama', editeur:'Glénat', type:'Manga', tome:t, prix:6.9, ean:'97823440518'+t, lu:t<17, ajout: now - i*D}));
          [1,2,3].forEach((t,i)=> db.set('collections/id1/items/k'+t, {...base, serie:"Les Carnets de l'apothicaire", auteur:'Natsu Hyuuga', editeur:'Ki-oon', type:'Manga', tome:t, prix:7.95, ean:'978237087000'+t, ajout: now - (5+i)*D, prete:t==2, pretA:'Léo'}));
          db.set('collections/id1/items/w1', {...base, serie:'World of Warcraft : chroniques', auteur:'Chris Metzen', editeur:'Panini Books', type:'Artbook', tome:1, prix:35, ean:'9782809455496', ajout: now - 9*D});
          db.set('collections/id1/catalogue/les-carnets-de-l-apothicaire', {serie:"Les Carnets de l'apothicaire", tomes:[...Array(14)].map((_,i)=>({t:i+1,ean:'',titre:'',prix:7.95,couv:'',autres:[], sortie: i==13 ? '2027-01-15':'2023'})), maj: now - 10*D});
          window.__fire(); }""")
        pg.wait_for_timeout(500)
        print(nm, 'accueil :', pg.inner_text('#hp-kpi').replace('\n',' '), '| tuiles :', pg.eval_on_selector_all('.hcard b','e=>e.map(x=>x.textContent)'), '| derniers ajouts :', pg.locator('#hp-recent .rc').count())
        pg.screenshot(path=f'/home/claude/test/hp-{nm}.png', full_page=True)
        if nm=='desk':
            # recherche depuis l'accueil -> liste filtrée
            pg.fill('#q','carnet'); pg.wait_for_timeout(300); print('taper « carnet » -> hash', pg.evaluate('location.hash'), '| séries :', pg.eval_on_selector_all('#list .serie h3','e=>e.map(x=>x.textContent)'))
            pg.fill('#q',''); pg.click('a.head'); pg.wait_for_timeout(300); pg.click('#sv-back'); pg.wait_for_timeout(200); print('← Toutes les séries -> hash', pg.evaluate('location.hash'))
            pg.keyboard.press('Escape'); pg.wait_for_timeout(200); print('Échap sur la liste -> accueil ?', pg.is_visible('#hp'))
            # vérification avec progression
            pg.click('#hp [data-check]'); pg.wait_for_timeout(1500)
            print('progression :', pg.inner_text('#hp [data-check-s]').replace('\n',' '), '| barre :', pg.eval_on_selector_all('#hp .prog','e=>e.map(x=>x.getAttribute("aria-valuenow")+" / "+x.getAttribute("aria-valuemax"))'))
            pg.screenshot(path='/home/claude/test/hp-check.png')
            pg.click('#stats-btn'); pg.wait_for_timeout(300); print('bandeau visible ailleurs :', pg.is_visible('#check-pill'), '|', pg.inner_text('#check-pill-t'))
            pg.screenshot(path='/home/claude/test/hp-pill.png')
            pg.wait_for_timeout(9000); print('fin :', pg.is_visible('#check-pill'))
            pg.click('#home'); pg.wait_for_timeout(300); print('résultat :', pg.inner_text('#hp [data-check-s]'), '| sorties accueil :', pg.inner_text('#hp-up').replace('\n',' | ')[:200])
            # thème
            pg.click('#set-btn'); pg.click('[data-tab="view"]'); pg.check('input[name="theme"][value="dark"]'); pg.wait_for_timeout(300)
            print('thème sombre forcé :', pg.evaluate("getComputedStyle(document.body).backgroundColor"), pg.evaluate("document.documentElement.className"))
            pg.check('input[name="theme"][value="light"]'); pg.wait_for_timeout(200); print('clair :', pg.evaluate("getComputedStyle(document.body).backgroundColor"))
            pg.check('input[name="theme"][value="dark"]'); pg.wait_for_timeout(900); pg.click('#st-close')
            pg.reload(); pg.wait_for_timeout(150); print('après rechargement (avant connexion) :', pg.evaluate("document.documentElement.className"), pg.evaluate("getComputedStyle(document.body).backgroundColor"))
        pg.close()
    b.close()
print('ERRORS:', errs)
