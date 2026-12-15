# Relevé du style calculé de chaque élément, sur plusieurs écrans, pour vérifier qu'un
# réarrangement des styles ne change rien à l'affichage.  Usage : python3 cssnap.py sortie.json
import json, sys, threading, http.server, functools, os, hashlib
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8795), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
COVER = open('/home/claude/test/cover.jpg', 'rb').read()
SEED = """() => { const db=window.__db, now=Date.now(), D=864e5, base={notes:'', titre:'', version:'Normale'};
  [1,2,3,4,6].forEach((t,i)=> db.set('collections/id1/items/d'+t, {...base, serie:'Dragon Ball Super', auteur:'Akira Toriyama', editeur:'Glénat', type:'Manga', tome:t, prix:6.9, ean:'97823440518'+String(t).padStart(2,'0'), lu:t<3, ajout: now - i*D, version: t==3?'Collector':'Normale'}));
  [1,2,3].forEach((t,i)=> db.set('collections/id1/items/k'+t, {...base, serie:"Les Carnets de l'apothicaire", auteur:'Natsu Hyuuga', editeur:'Ki-oon', type:'Manga', tome:t, prix:7.95, ean:'978237087000'+t, ajout: now - (5+i)*D, prete:t==2, pretA:'Léo', pretLe:'2026-11-02'}));
  db.set('collections/id1/items/k9', {...base, serie:"Les Carnets de l'apothicaire", tome:4, prix:7.95, ean:'9782370870004', retire:'Perdu', retireLe:'2026-10-01', type:'Manga', ajout: now-20*D});
  db.set('collections/id1/items/w1', {...base, serie:'World of Warcraft : chroniques', auteur:'Chris Metzen', editeur:'Panini Books', type:'Artbook', tome:1, prix:35, ean:'9782809455496', ajout: now - 9*D});
  db.set('collections/id1/items/f1', {...base, serie:'Frieren', type:'Manga', tome:1, prix:6.95, ean:'9782809400001', ajout: now - 3*D});
  db.set('collections/id1/items/f2', {...base, serie:'Frieeren', type:'Manga', tome:2, prix:6.95, ean:'9782809400002', ajout: now - 3*D});
  db.set('collections/id1/catalogue/les-carnets-de-l-apothicaire', {serie:"Les Carnets de l'apothicaire", tomes:[...Array(14)].map((_,i)=>({t:i+1,ean:'',titre:'',prix:7.95,couv:'',autres:[], sortie: i==13 ? '2027-01-15':'2023'})), maj: now - 2*D});
  db.set('collections/id1/catalogue/dragon-ball-super', {serie:'Dragon Ball Super', tomes:[...Array(24)].map((_,i)=>({t:i+1,ean:'',titre:'',prix:6.9,couv:'',autres:[], sortie: i>=22 ? '2027-0'+(i-20)+'-04':'2020'})), maj: now - 2*D});
  db.set('collections/id1/catalogue/dandadan', {serie:'Dandadan', suivie:true, type:'Manga', tomes:[...Array(5)].map((_,i)=>({t:i+1,ean:'',titre:'',prix:6.9,couv:'',autres:[], sortie:'2024'})), maj: now - 2*D});
  window.__fire(); }"""
DUMP = """() => {
  const out = {};
  const path = el => { const p = []; while (el && el !== document.documentElement) { const sib = [...el.parentElement.children].filter(x => !['STYLE','LINK','SCRIPT'].includes(x.tagName)); p.unshift(el.tagName + (el.id ? '#' + el.id : '') + ':' + sib.indexOf(el)); el = el.parentElement; } return p.join('>'); };
  const props = s => { const o = {}; for (let i = 0; i < s.length; i++) { const k = s[i]; o[k] = s.getPropertyValue(k); } return o; };
  for (const el of [document.documentElement, ...document.querySelectorAll('body, body *')]) {
    if (['STYLE','LINK','SCRIPT'].includes(el.tagName)) continue;
    const k = path(el);
    out[k] = props(getComputedStyle(el));
    for (const pe of ['::before', '::after', '::placeholder']) { const s = getComputedStyle(el, pe); if (s.content && s.content !== 'none' && s.content !== 'normal' || pe === '::placeholder' && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) out[k + pe] = props(s); }
  }
  return out; }"""
res = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    for vp, nm, cs in [({'width': 1100, 'height': 900}, 'pc-clair', 'light'), ({'width': 390, 'height': 844}, 'mobile-sombre', 'dark')]:
        pg = b.new_page(viewport=vp, color_scheme=cs)
        pg.route('https://images-na.ssl-images-amazon.com/**', lambda r: r.fulfill(status=200, body=COVER, content_type='image/jpeg'))
        pg.route('https://**', lambda r: r.abort())
        pg.goto('http://127.0.0.1:8795/index.html'); pg.wait_for_timeout(300)
        res[nm + '/connexion'] = pg.evaluate(DUMP)
        pg.click('#login-btn'); pg.wait_for_timeout(200)
        res[nm + '/creation'] = pg.evaluate(DUMP)
        pg.click('#setup-btn'); pg.wait_for_timeout(300); pg.evaluate(SEED); pg.wait_for_timeout(700)
        def snap(label, js=None, wait=500):
            if js: pg.evaluate(js)
            pg.wait_for_timeout(wait); res[nm + '/' + label] = pg.evaluate(DUMP)
        snap('accueil')
        snap('liste', "location.hash='series'")
        snap('serie', "location.hash='serie-dragon-ball-super'")
        snap('serie-suivie', "location.hash='serie-dandadan'")
        if nm == 'mobile-sombre': pg.click('#sv-more-btn'); snap('serie-menu')
        snap('stats', "location.hash='stats'")
        snap('achats', "location.hash='achats'")
        pg.evaluate("location.hash='serie-dragon-ball-super'"); pg.wait_for_timeout(400)
        pg.click('#sv-grid .tc-open >> nth=0'); snap('fiche')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        pg.evaluate("document.querySelector('#sv-edit').click()"); snap('modifier-serie')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        pg.click('#set-btn'); snap('reglages-collection')
        for t in ['lists', 'view', 'data']: pg.click(f'[data-tab="{t}"]'); snap('reglages-' + t)
        pg.click('#st-close'); pg.wait_for_timeout(200)
        pg.evaluate("location.hash='series'"); pg.wait_for_timeout(300)
        pg.fill('#q', '9782811650019'); pg.press('#q', 'Enter'); snap('lot', wait=1500)
        pg.fill('#q', 'carnet'); snap('filtre', wait=400)
        pg.press('#q', 'Enter'); snap('recherche', wait=2500)
        pg.close()
    b.close()
json.dump(res, open(sys.argv[1], 'w'))
print(len(res), 'écrans,', sum(len(v) for v in res.values()), 'éléments relevés')
