import json, threading, http.server, functools, os, urllib.parse, time
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8781), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
COVER=open('/home/claude/test/cover.jpg','rb').read()
def v(n, date, prix=6.9): return {"volumeInfo":{"title":f"Dragon Ball Super - Tome {n}","authors":["Akira Toriyama"],"publisher":"Glénat","publishedDate":date,"industryIdentifiers":[{"type":"ISBN_13","identifier":f"97823440518{n:02d}"}]},"saleInfo":{"listPrice":{"amount":prix,"currencyCode":"EUR"}}}
DBS={"items":[v(n, f"20{18+n//4}-0{1+n%9}-1{n%9}") for n in range(1,23)] + [v(23,'2027-02-04'), v(24,'2027-06')]}
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    for vp,nm in [({'width':1100,'height':900},'desk'),({'width':390,'height':844},'mob')]:
        pg=b.new_page(viewport=vp); pg.on('pageerror', lambda e: errs.append(str(e)))
        for h in ['https://catalogue.bnf.fr/**','https://covers.openlibrary.org/**','https://books.google.com/**','https://openlibrary.org/**','https://fonts.googleapis.com/**']: pg.route(h, lambda r: r.abort())
        pg.route('https://images-na.ssl-images-amazon.com/**', lambda r: r.fulfill(status=200, body=COVER, content_type='image/jpeg'))
        def gapi(r):
            q=urllib.parse.parse_qs(urllib.parse.urlparse(r.request.url).query).get('q',[''])[0]
            r.fulfill(status=200, body=json.dumps(DBS if 'dragon ball super' in q.lower() and 'startIndex=0' in r.request.url else {}), content_type='application/json')
        pg.route('https://www.googleapis.com/**', gapi)
        pg.goto('http://127.0.0.1:8781/index.html'); pg.wait_for_timeout(300)
        pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
        pg.evaluate("""() => { const db=window.__db; const now=Date.now(), M=30*864e5;
          const base={notes:'', titre:'', version:'Normale'};
          [14,16,17,20,21,22].forEach((t,i)=> db.set('collections/id1/items/d'+t, {...base, serie:'Dragon Ball Super', auteur:'Akira Toriyama, Toyotarô', editeur:'Glénat', type:'Manga', tome:t, prix:6.9, ean:'97823440518'+t, lu: t<20, ajout: now - i*M}));
          db.set('collections/id1/items/d17c', {...base, serie:'Dragon Ball Super', auteur:'Akira Toriyama', editeur:'Glénat', type:'Manga', tome:17, prix:14.9, version:'Collector', ean:'x', ajout: now - 2*M});
          [1,2,3,4,5].forEach((t,i)=> db.set('collections/id1/items/k'+t, {...base, serie:"Les Carnets de l'apothicaire", auteur:'Natsu Hyuuga', editeur:'Ki-oon', type:'Manga', tome:t, prix:7.95, ean:'k'+t, lu:t<3, ajout: now - (3+i)*M}));
          [1,2,3].forEach((t,i)=> db.set('collections/id1/items/w'+t, {...base, serie:'World of Warcraft : chroniques', auteur:'Chris Metzen', editeur:'Panini Books', type:'Artbook', tome:t, prix:35, ean:'w'+t, ajout: now - 8*M, prete: t==2, pretA:'Léo'}));
          db.set('collections/id1/catalogue/les-carnets-de-l-apothicaire', {serie:"Les Carnets de l'apothicaire", tomes:[...Array(14)].map((_,i)=>({t:i+1,ean:'',titre:'',prix:7.95,couv:'',autres:[], sortie: i==13 ? '2027-01-15':'2023'})), maj: now - 10*864e5});
          db.set('collections/id1/catalogue/dandadan', {serie:'Dandadan', auteur:'Yukinobu Tatsu', editeur:'Crunchyroll', type:'Manga', suivie:true, tomes:[1,2,3].map(t=>({t,ean:'',titre:'',prix:7.2,couv:'',autres:[], sortie: t==3?'2026-12':'2024'})), maj: now});
          window.__fire(); }""")
        pg.wait_for_timeout(400)
        if nm=='desk':
            pg.click('#achats-btn'); pg.wait_for_timeout(400)   # la vérification des nouveautés est désormais sur « À acheter »
            pg.click('#ach [data-check]'); pg.wait_for_timeout(4000)
            print('vérification :', pg.inner_text('#ach [data-check-s]'))
            pg.click('#stats-btn'); pg.wait_for_timeout(400)   # les prochaines sorties ne sont plus sur la page Statistiques
            print('prochaines sorties (stats) :', pg.inner_text('#stp-next-s').replace('\n',' | ') if pg.is_visible('#stp-next-s') else '(déplacées sur « À acheter » et l’accueil)')
            print('chiffres :', pg.inner_text('#stp-kpi').replace('\n',' | '))
            pg.screenshot(path='/home/claude/test/st-desk.png', full_page=True)
            pg.click('#stp-back'); pg.wait_for_timeout(300); print('cartes :', pg.eval_on_selector_all('.soonl','e=>e.map(x=>x.textContent)'))
            pg.click('a.head[href="#serie-dragon-ball-super"]'); pg.wait_for_timeout(500)
            print('tuiles à paraître :', pg.eval_on_selector_all('.tc.soon .tc-num','e=>e.map(x=>x.textContent)'), '|', pg.eval_on_selector_all('.tc.soon .tc-t','e=>e.map(x=>x.textContent)'))
            pg.screenshot(path='/home/claude/test/st-serie.png', full_page=True)
        else:
            d=pg.evaluate("Object.fromEntries(window.__db)")
            pg.click('#stats-btn'); pg.wait_for_timeout(400); pg.screenshot(path='/home/claude/test/st-mob.png', full_page=True)
        pg.close()
    b.close()
print('ERRORS:', errs)
