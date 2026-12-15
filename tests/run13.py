import json, threading, http.server, functools, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8777), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1000,'height':700})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    for h in ['https://fonts.googleapis.com/**','https://catalogue.bnf.fr/**','https://covers.openlibrary.org/**','https://images-na.ssl-images-amazon.com/**','https://books.google.com/**','https://openlibrary.org/**','https://www.googleapis.com/**']: pg.route(h, lambda r: r.abort())
    pg.goto('http://127.0.0.1:8777/index.html'); pg.wait_for_timeout(300)
    pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300); pg.evaluate("location.hash='series'"); pg.wait_for_timeout(200)
    pg.evaluate("""() => { const db=window.__db; const base={auteur:'A', editeur:'E', type:'Manga', titre:'', notes:'', ean:'', version:'Normale', prix:7};
      for (let i=0;i<14;i++) db.set('collections/id1/items/s'+i, {...base, serie:'Série '+String.fromCharCode(65+i), tome:1});
      db.set('collections/id1/items/z1', {...base, serie:'Zzz dernière', tome:1}); db.set('collections/id1/items/z2', {...base, serie:'Zzz dernière', tome:2, version:'Collector', prix:15});
      db.set('collections/id1/items/z2n', {...base, serie:'Zzz dernière', tome:2});
      db.set('collections/id1/catalogue/zzz-derniere', {serie:'Zzz dernière', tomes:[1,2,3].map(t=>({t, ean: t==3?'9782000000033':'', titre: t==3?'Le titre du 3':'', prix:7, couv:'', autres:[]})), maj:Date.now()}); window.__fire(); }""")
    pg.wait_for_timeout(300)
    pg.mouse.wheel(0, 3000); pg.wait_for_timeout(300); y0 = pg.evaluate('scrollY'); print('position dans la liste :', y0)
    pg.click('a.head[href="#serie-zzz-derniere"]'); pg.wait_for_timeout(300)
    pg.click('[data-open="2"]'); pg.wait_for_timeout(200)
    print('clic tuile T2 possédé ->', pg.inner_text('#f-h'), '| version:', pg.input_value('#f-version'), '| note:', pg.inner_text('#f-note'))
    pg.click('#dlg [data-close]'); pg.wait_for_timeout(150); print('croix -> fiche fermée ?', not pg.is_visible('#dlg'))
    pg.click('[data-open="3"]'); pg.wait_for_timeout(200)
    print('clic tuile T3 non possédé ->', pg.inner_text('#f-h'), '| tome', pg.input_value('#f-tome'), '| titre', pg.input_value('#f-titre'), '| ean', pg.input_value('#f-ean'))
    pg.mouse.click(5, 5); pg.wait_for_timeout(150); print('clic à côté -> fiche fermée ?', not pg.is_visible('#dlg'))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    print('Échap sur la série -> hash:', repr(pg.evaluate('location.hash')), '| position retrouvée :', pg.evaluate('scrollY'), '(attendu', y0, ')')
    pg.click('a.head[href="#serie-zzz-derniere"]'); pg.wait_for_timeout(300)
    pg.click('#home'); pg.wait_for_timeout(300); print('clic logo -> hash:', repr(pg.evaluate('location.hash')), '| en haut :', pg.evaluate('scrollY'))
    pg.keyboard.press('/'); print('touche / -> champ actif :', pg.evaluate('document.activeElement.id'))
    pg.keyboard.type('xyz'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500); print('panneau résultats ouvert :', pg.is_visible('#results'))
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape'); pg.wait_for_timeout(200); print('Échap ×2 -> résultats fermés :', not pg.is_visible('#results'))
    pg.click('#set-btn'); pg.wait_for_timeout(150); pg.mouse.click(5, 690); pg.wait_for_timeout(150); print('réglages fermés par clic à côté :', not pg.is_visible('#settings'))
    pg.evaluate("document.querySelector('#toast').hidden=false; document.querySelector('#toast-t').textContent='Test'"); pg.click('#toast-x'); print('message fermé par × :', not pg.is_visible('#toast'))
    pg.screenshot(path='/home/claude/test/zb-home.png')
    pg.click('a.head[href="#serie-zzz-derniere"]'); pg.wait_for_timeout(300); pg.hover('[data-open="1"]'); pg.screenshot(path='/home/claude/test/zc-hover.png')
    b.close()
print('ERRORS:', errs)
