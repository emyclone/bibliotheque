import json, threading, http.server, functools, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8780), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
COVER=open('/home/claude/test/cover.jpg','rb').read()
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    for vp,nm in [({'width':390,'height':844},'mob'),({'width':1100,'height':900},'desk')]:
        pg=b.new_page(viewport=vp, has_touch=(nm=='mob')); pg.on('pageerror', lambda e: errs.append(str(e)))
        for h in ['https://catalogue.bnf.fr/**','https://covers.openlibrary.org/**','https://books.google.com/**','https://openlibrary.org/**','https://www.googleapis.com/**','https://fonts.googleapis.com/**']: pg.route(h, lambda r: r.abort())
        pg.route('https://images-na.ssl-images-amazon.com/**', lambda r: r.fulfill(status=200, body=COVER, content_type='image/jpeg'))
        pg.goto('http://127.0.0.1:8780/index.html'); pg.wait_for_timeout(300)
        pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300); pg.evaluate("location.hash='series'"); pg.wait_for_timeout(200)
        pg.evaluate("""() => { const db=window.__db; const base={auteur:'Akira Toriyama, Toyotarô', editeur:'Glénat', type:'Manga', notes:'', titre:''};
          for (const t of [14,16,17]) db.set('collections/id1/items/d'+t, {...base, serie:'Dragon Ball Super', tome:t, prix:6.9, version:'Normale', ean:'97823440518'+t, lu: t==14});
          db.set('collections/id1/items/d17c', {...base, serie:'Dragon Ball Super', tome:17, prix:14.9, version:'Collector', ean:'9782344051899'});
          db.set('collections/id1/catalogue/dragon-ball-super', {serie:'Dragon Ball Super', tomes:Array.from({length:22},(_,i)=>({t:i+1, ean:'97823440518'+String(i+1).padStart(2,'0'), titre:'', prix:6.9, couv:'', autres:[]})), maj:Date.now()});
          for (const t of [1,2,3]) db.set('collections/id1/items/k'+t, {...base, serie:'Les Carnets de l’apothicaire, une série au nom vraiment long', auteur:'Natsu Hyuuga, Nekokurage, Itsuki Nanao', editeur:'Ki-oon', tome:t, prix:7.95, version:'Normale', ean:'978237087'+t+'000', lu:true});
          db.set('collections/id1/catalogue/dandadan', {serie:'Dandadan', auteur:'Yukinobu Tatsu', editeur:'Crunchyroll', type:'Manga', suivie:true, tomes:[1,2,3].map(t=>({t,ean:'',titre:'',prix:7.2,couv:'',autres:[]})), maj:Date.now()});
          window.__fire(); }""")
        pg.wait_for_timeout(500); pg.screenshot(path=f'/home/claude/test/sl-{nm}-list.png')
        pg.click('a.head[href="#serie-dragon-ball-super"]'); pg.wait_for_timeout(600)
        top = pg.eval_on_selector('#sv-grid .tc', 'e=>Math.round(e.getBoundingClientRect().top)')
        print(nm, '→ haut de la 1re couverture :', top, 'px sur', vp['height'])
        pg.screenshot(path=f'/home/claude/test/sp-{nm}.png')
        if nm=='mob':
            pg.click('#sv-more-btn'); pg.wait_for_timeout(200); pg.screenshot(path='/home/claude/test/sp-mob-menu.png')
            print('menu ⋯ ouvert :', pg.is_visible('#sv-edit')); pg.mouse.click(20, 600); print('fermé au clic ailleurs :', not pg.is_visible('#sv-edit'))
            pg.evaluate("document.querySelector('#sv-bulk').open = true"); pg.wait_for_timeout(200); pg.screenshot(path='/home/claude/test/sp-mob-bulk.png')
            print('bouton d’aide visible :', pg.is_visible('#sv-help'))
        pg.close()
    b.close()
print('ERRORS:', errs)
