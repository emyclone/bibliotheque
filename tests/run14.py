import json, threading, http.server, functools, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8778), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
errs=[]
names = lambda pg: pg.eval_on_selector_all('#list .serie h3','e=>e.map(x=>x.textContent)')
with sync_playwright() as p:
    b=p.chromium.launch()
    for vp,nm in [({'width':1100,'height':900},'desk'),({'width':390,'height':844},'mob')]:
        pg=b.new_page(viewport=vp); pg.on('pageerror', lambda e: errs.append(str(e)))
        for h in ['https://fonts.googleapis.com/**','https://catalogue.bnf.fr/**','https://covers.openlibrary.org/**','https://images-na.ssl-images-amazon.com/**','https://books.google.com/**','https://openlibrary.org/**','https://www.googleapis.com/**']: pg.route(h, lambda r: r.abort())
        pg.goto('http://127.0.0.1:8778/index.html'); pg.wait_for_timeout(300)
        pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300); pg.evaluate("location.hash='series'"); pg.wait_for_timeout(200)
        pg.evaluate("""() => { const db=window.__db; const base={auteur:'A', editeur:'E', type:'Manga', titre:'', notes:'', ean:'', version:'Normale'};
          // Alpha : 3 tomes tous lus, ajoutée il y a longtemps
          for (const t of [1,2,3]) db.set('collections/id1/items/a'+t, {...base, serie:'Alpha', tome:t, prix:7, lu:true, ajout:1000});
          // Bravo : 5 tomes dont 1 lu, manque T6-T9 (catalogue), récente
          for (const t of [1,2,3,4,5]) db.set('collections/id1/items/b'+t, {...base, serie:'Bravo', tome:t, prix:8, lu:t===1, ajout:5000+t});
          db.set('collections/id1/items/b3c', {...base, serie:'Bravo', tome:3, prix:20, version:'Collector', ajout:5000});
          db.set('collections/id1/catalogue/bravo', {serie:'Bravo', tomes:[1,2,3,4,5,6,7,8,9].map(t=>({t,ean:'',titre:'',prix:8,couv:'',autres:[]})), maj:1});
          // Charlie : 2 tomes non lus, valeur la plus haute
          for (const t of [1,2]) db.set('collections/id1/items/c'+t, {...base, serie:'Charlie', tome:t, prix:60, ajout:3000});
          window.__fire(); }""")
        pg.wait_for_timeout(300)
        if nm=='desk':
            print('A→Z :', names(pg))
            for v in ['recent','manque','valeur','alire']:
                pg.select_option('#sort', v); pg.wait_for_timeout(150); print(v, ':', names(pg))
            pg.select_option('#sort','az'); pg.click('#only-unread'); pg.wait_for_timeout(150); print('À lire seulement :', names(pg), '|', pg.inner_text('#list-count'))
            print('progression :', pg.eval_on_selector_all('#list .readl','e=>e.map(x=>x.textContent)'))
            pg.click('#only-unread'); pg.select_option('#sort','valeur'); pg.wait_for_timeout(1000)
            d=pg.evaluate("Object.fromEntries(window.__db)"); print('tri enregistré :', [v['view'] for k,v in d.items() if '/prefs/' in k])
            pg.screenshot(path='/home/claude/test/zd-list.png')
            # série suivante / précédente
            pg.click('a.head[href="#serie-bravo"]'); pg.wait_for_timeout(300)
            print('Bravo -> précédente/suivante :', pg.get_attribute('#sv-prev-s','title'), '|', pg.get_attribute('#sv-next-s','title'))
            pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(300); print('→ :', pg.inner_text('#sv-title'))
            pg.keyboard.press('ArrowLeft'); pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(300); print('← ← :', pg.inner_text('#sv-title'), '| bouton précédent caché ?', pg.is_hidden('#sv-prev-s'))
            pg.click('#sv-next-s'); pg.wait_for_timeout(300); print('clic suivant :', pg.inner_text('#sv-title'), '| stats :', pg.inner_text('#sv-stats'))
            pg.screenshot(path='/home/claude/test/ze-serie.png')
            # fiche suivante avec modification -> enregistrée
            pg.click('[data-open="2"]'); pg.wait_for_timeout(200); print('fiche :', pg.inner_text('#f-pos'))
            pg.check('#f-lu'); pg.click('#f-next'); pg.wait_for_timeout(300)
            print('après › : tome', pg.input_value('#f-tome'), pg.input_value('#f-version'), '| pos', pg.inner_text('#f-pos'), '| note :', pg.inner_text('#f-note'))
            pg.click('#f-next'); pg.wait_for_timeout(200); print('› sans modif : tome', pg.input_value('#f-tome'), pg.input_value('#f-version'), '| note :', repr(pg.inner_text('#f-note')))
            pg.screenshot(path='/home/claude/test/zf-form.png')
            pg.click('#f-prev'); pg.click('#f-prev'); pg.wait_for_timeout(200); print('‹ ‹ : tome', pg.input_value('#f-tome'), '| T2 lu enregistré ?', pg.evaluate("window.__db.get('collections/id1/items/b2').lu"))
        else:
            pg.screenshot(path='/home/claude/test/zg-mob-list.png')
            pg.click('a.head[href="#serie-bravo"]'); pg.wait_for_timeout(300); pg.screenshot(path='/home/claude/test/zh-mob-serie.png')
            pg.click('[data-open="1"]'); pg.wait_for_timeout(200); pg.screenshot(path='/home/claude/test/zi-mob-form.png')
        pg.close()
    b.close()
print('ERRORS:', errs)
