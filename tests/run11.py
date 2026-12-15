import json, threading, http.server, functools, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8775), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1100,'height':950}, accept_downloads=True)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    for h in ['https://fonts.googleapis.com/**','https://catalogue.bnf.fr/**','https://covers.openlibrary.org/**','https://images-na.ssl-images-amazon.com/**','https://books.google.com/**','https://openlibrary.org/**','https://www.googleapis.com/**']: pg.route(h, lambda r: r.abort())
    pg.goto('http://127.0.0.1:8775/index.html'); pg.wait_for_timeout(300)
    pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300); pg.evaluate("location.hash='series'"); pg.wait_for_timeout(200)
    pg.evaluate("""() => { const db=window.__db; const base={auteur:'Imomushi Narita', editeur:'Ototo', type:'Manga', titre:'', notes:''};
      for (const t of [1,2,3]) db.set('collections/id1/items/k'+t, {...base, serie:'Killing me, killing you', tome:t, prix:8.35, version:'Normale', ean:'97823770000'+t+'0'});
      db.set('collections/id1/catalogue/killing-me-killing-you', {serie:'Killing me, killing you', tomes:[1,2,3,4].map(t=>({t, ean:'', titre:'', prix:8.35, couv:'', autres:[]})), maj:Date.now()}); window.__fire(); }""")
    pg.wait_for_timeout(300); pg.click('a.head'); pg.wait_for_timeout(400)
    # T2 lu (bouton rapide)
    pg.click('[data-lu="2"]'); pg.wait_for_timeout(300)
    # T3 prêté via fiche
    pg.click('[data-id="k3"]'); pg.wait_for_timeout(200); pg.check('#f-prete'); pg.fill('#f-pretA','Paul'); pg.click('#f-save'); pg.wait_for_timeout(300)
    # T1 perdu via fiche + version Broché
    pg.click('[data-id="k1"]'); pg.wait_for_timeout(200); pg.select_option('#f-retire','Perdu'); pg.fill('#f-version','Broché'); pg.click('#f-save'); pg.wait_for_timeout(400)
    print('stats série:', pg.inner_text('#sv-stats'), '| en-tête livres/valeur/prêtés:', pg.inner_text('#s-vols'), pg.inner_text('#s-val'), pg.inner_text('#s-loan'))
    print('T1:', pg.inner_text('#sv-grid .tc >> nth=0').replace('\n',' | '))
    print('T2:', pg.inner_text('#sv-grid .tc >> nth=1').replace('\n',' | '))
    print('T3:', pg.inner_text('#sv-grid .tc >> nth=2').replace('\n',' | '))
    pg.screenshot(path='/home/claude/test/u-suivi.png', full_page=True)
    # fiche du T1 : infos de retrait
    pg.click('[data-id="k1"]'); pg.wait_for_timeout(200); print('fiche T1 :', pg.inner_text('#f-suivi-info'), '| version:', pg.input_value('#f-version'))
    pg.screenshot(path='/home/claude/test/v-form.png'); pg.click('#f-cancel')
    # marquer lus T1→T3 (seuls les présents)
    pg.click('#sv-bulk summary'); pg.fill('#sv-from','1'); pg.fill('#sv-to','3'); pg.click('#sv-read'); pg.wait_for_timeout(300); print('marquer lus :', pg.inner_text('#toast'))
    # prêts
    pg.click('#s-loan-btn'); pg.wait_for_timeout(200); print('panneau prêts :', pg.inner_text('#loans-list').replace('\n',' | '))
    pg.screenshot(path='/home/claude/test/w-loans.png')
    pg.click('[data-back]'); pg.wait_for_timeout(300); print('après Rendu, bouton prêtés visible ?', pg.is_visible('#s-loan-btn'))
    # réglages : nouvelle version
    pg.click('#set-btn'); pg.click('[data-tab="lists"]'); pg.fill('#st-version','Deluxe 2'); pg.click('#st-version-add'); pg.wait_for_timeout(300)
    print('versions :', pg.inner_text('#st-versions').replace('×','').split())
    pg.click('[data-tab="data"]')
    with pg.expect_download() as dl: pg.click('#st-export')
    csv = open(dl.value.path(), encoding='utf-8-sig').read().splitlines()
    print('CSV en-tête:', csv[0]); print('CSV T1:', [l for l in csv if ';"1";' in l][0])
    pg.click('#st-close')
    # scan du code du T1 perdu : ne doit pas dire « déjà possédé »
    pg.fill('#q','9782377000010'); pg.press('#q','Enter'); pg.wait_for_timeout(500)
    print('scan du T1 perdu :', pg.inner_text('#lot-list').split('\n')[0])
    d=pg.evaluate("Object.fromEntries(window.__db)")
    print({k.split('/')[-1]:(x['tome'],x['version'],x.get('lu'),x.get('prete'),x.get('pretA'),x.get('retire'),x.get('retireLe')) for k,x in d.items() if '/items/' in k})
    b.close()
print('ERRORS:', errs)
