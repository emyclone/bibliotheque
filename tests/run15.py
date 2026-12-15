import json, threading, http.server, functools, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8779), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
COVER=open('/home/claude/test/cover.jpg','rb').read()
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    for vp,nm in [({'width':1100,'height':900},'desk'),({'width':390,'height':844},'mob')]:
        pg=b.new_page(viewport=vp); pg.on('pageerror', lambda e: errs.append(str(e)))
        for h in ['https://catalogue.bnf.fr/**','https://covers.openlibrary.org/**','https://books.google.com/**','https://openlibrary.org/**','https://www.googleapis.com/**']: pg.route(h, lambda r: r.abort())
        pg.route('https://fonts.googleapis.com/**', lambda r: r.abort())
        pg.route('https://images-na.ssl-images-amazon.com/**', lambda r: r.fulfill(status=200, body=COVER, content_type='image/jpeg'))
        pg.goto('http://127.0.0.1:8779/index.html'); pg.wait_for_timeout(300)
        pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
        pg.evaluate("""() => { const db=window.__db; const base={auteur:'Akira Toriyama, Toyotarô', editeur:'Glénat', type:'Manga', notes:''};
          db.set('collections/id1/items/d16', {...base, serie:'Dragon Ball Super', tome:16, prix:6.9, version:'Normale', ean:'9782344051860', titre:"Le meilleur guerrier de l'univers"});
          db.set('collections/id1/items/d17', {...base, serie:'Dragon Ball Super', tome:17, prix:6.9, version:'Normale', ean:'9782344051877', titre:'', lu:true});
          db.set('collections/id1/items/d17c', {...base, serie:'Dragon Ball Super', tome:17, prix:14.9, version:'Collector', ean:'9782344051884', titre:''});
          db.set('collections/id1/items/d14', {...base, serie:'Dragon Ball Super', tome:14, prix:6.9, version:'Normale', ean:'9782344051846', titre:'', prete:true, pretA:'Léo'});
          db.set('collections/id1/catalogue/dragon-ball-super', {serie:'Dragon Ball Super', tomes:[13,14,15,16,17,18].map(t=>({t, ean:'97823440518'+String(t).padStart(2,'0'), titre: t==15?"Moro l'astrophage":t==17?'Le pouvoir du dieu de la destruction':t==18?'Un titre vraiment très long pour vérifier la coupure':'', prix:6.9, couv:'', autres: t==18?['Collector']:[]})), maj:Date.now()});
          window.__fire(); }""")
        pg.wait_for_timeout(300); pg.evaluate("location.hash='series'"); pg.wait_for_timeout(300); pg.click('a.head'); pg.wait_for_timeout(800)  # depuis la page d'accueil : passer par la liste
        for sz in ['m','s','l']:
            pg.click(f'#cvsize [data-cvs="{sz}"]'); pg.wait_for_timeout(500)
            pg.screenshot(path=f'/home/claude/test/sz-{nm}-{sz}.png', full_page=True)
        if nm=='desk':
            pg.click('#cvsize [data-cvs="m"]')
            h = pg.eval_on_selector('#sv-grid .tc', 'e=>[Math.round(e.querySelector(".cv").getBoundingClientRect().height), Math.round(e.getBoundingClientRect().height)]')
            print('hauteur couverture / tuile entière (moyennes) :', h)
            # icône : texte + couleur
            pg.click('#set-btn'); pg.click('[data-tab="col"]'); pg.fill('#ic-txt','MC'); pg.press('#ic-txt','Tab'); pg.wait_for_timeout(300)
            pg.click('[data-col="#0f766e"]'); pg.wait_for_timeout(800)
            pg.screenshot(path='/home/claude/test/ic-settings.png')
            print('icône texte :', pg.inner_text('#ic-prev'), '| entête :', pg.eval_on_selector('header .hanko','e=>[e.textContent, getComputedStyle(e).backgroundColor]'), '| favicon data ?', pg.get_attribute('#fav','href')[:22], '| manifest :', pg.get_attribute('#manifest','href')[:5])
            pg.set_input_files('#ic-file', '/home/claude/test/logo.png'); pg.wait_for_timeout(1000)
            print('icône image : img dans l’en-tête ?', pg.eval_on_selector('header .hanko','e=>!!e.querySelector("img")'))
            pg.click('#st-close'); pg.screenshot(path='/home/claude/test/ic-header.png', clip={'x':0,'y':0,'width':1100,'height':90})
            # rechargement : icône reprise avant connexion
            pg.reload(); pg.wait_for_timeout(600); print('après rechargement (écran de connexion) : img ?', pg.eval_on_selector('#login .hanko','e=>!!e.querySelector("img")'))
            pg.click('#ic-reset') if pg.is_visible('#ic-reset') else None
        pg.close()
    b.close()
print('ERRORS:', errs)
