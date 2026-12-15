# Scénarios du lot 1 : renommage / fusion de séries (liste des tomes conservée)
import json, threading, http.server, functools, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8793), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
errs = []; fails = []
if not os.path.exists('/home/claude/test/bigphoto.jpg'):  # photo de 3 Mo pour tester la réduction de l'icône
    from PIL import Image; Image.effect_noise((2000, 1500), 80).convert('RGB').save('/home/claude/test/bigphoto.jpg', quality=95)
def check(label, cond, extra=''):
    print(('OK   ' if cond else 'ÉCHEC'), label, extra)
    if not cond: fails.append(label)
SEED = """() => { const db=window.__db, now=Date.now(), base={notes:'', titre:'', version:'Normale', prix:7, type:'Manga', editeur:'Kana', auteur:'X'};
  [1,2].forEach(t => db.set('collections/id1/items/a'+t, {...base, serie:'Killng me', tome:t, ean:'97800000000'+t}));
  db.set('collections/id1/catalogue/killng-me', {serie:'Killng me', tomes:[1,2,3,4].map(t=>({t, ean:'', titre:'', prix:7, couv:'', autres:[], sortie: t==4?'2027-05-01':'2022'})), maj: now, achatsMasque: true});
  [1].forEach(t => db.set('collections/id1/items/b'+t, {...base, serie:'Frieren', tome:t}));
  db.set('collections/id1/catalogue/frieren', {serie:'Frieren', tomes:[1,2,3].map(t=>({t, ean:'', titre:'', prix:7, couv:'', autres:[], sortie:'2021'})), maj: now});
  [3].forEach(t => db.set('collections/id1/items/c'+t, {...base, serie:'Frieeren', tome:t}));
  db.set('collections/id1/catalogue/frieeren', {serie:'Frieeren', tomes:[3,4,5].map(t=>({t, ean:'97811111111'+t, titre:'', prix:7, couv:'', autres:[], sortie:'2023'})), maj: now, suivie: true});
  window.__fire(); }"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1100, 'height': 900})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('https://**', lambda r: r.abort())
    pg.goto('http://127.0.0.1:8793/index.html'); pg.wait_for_timeout(300)
    pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
    pg.evaluate(SEED); pg.wait_for_timeout(500)
    # une liste supprimée est désormais une marque de suppression ({supprime: true}) : on la traite comme absente
    cat = lambda sl: (lambda d: None if (d is None or d.get('supprime')) else d)(pg.evaluate(f"window.__db.get('collections/id1/catalogue/{sl}')"))
    # 1) renommer une série qui a des livres
    pg.evaluate("location.hash='serie-killng-me'"); pg.wait_for_timeout(400)
    pg.click('#sv-edit'); pg.wait_for_timeout(200)
    pg.fill('#sr-serie', 'Killing me killing you'); pg.click('#sr-form button[type=submit]'); pg.wait_for_timeout(600)
    c = cat('killing-me-killing-you')
    check('renommage : liste des tomes déplacée', bool(c) and [x['t'] for x in c['tomes']] == [1,2,3,4], str(c and [x['t'] for x in c['tomes']]))
    check('renommage : masquage « À acheter » conservé', bool(c) and c.get('achatsMasque') is True)
    check('renommage : ancienne liste supprimée', cat('killng-me') is None)
    check('renommage : livres renommés', pg.evaluate("window.__db.get('collections/id1/items/a1').serie") == 'Killing me killing you')
    check('renommage : page de la série affiche 4 tomes', pg.locator('#sv-grid .tc').count() >= 4, str(pg.locator('#sv-grid .tc').count()))
    check('renommage : adresse mise à jour', pg.evaluate('location.hash') == '#serie-killing-me-killing-you', pg.evaluate('location.hash'))
    # 2) fusion via le bandeau des doublons (Frieeren -> Frieren)
    pg.evaluate("location.hash='series'"); pg.wait_for_timeout(400)
    check('doublon détecté', pg.is_visible('#dups'))
    pg.click('#dups-list [data-merge]'); pg.wait_for_timeout(600)
    keep, gone = ('frieren', 'frieeren') if cat('frieren') else ('frieeren', 'frieren')
    print('   série gardée :', keep)
    c = cat(keep)
    check('fusion : tomes réunis 1 à 5', bool(c) and [x['t'] for x in c['tomes']] == [1,2,3,4,5], str(c and [x['t'] for x in c['tomes']]))
    check('fusion : EAN de la série absorbée gardés', bool(c) and c['tomes'][3]['ean'] == '978111111114' and c['tomes'][2]['ean'] == '978111111113', str(c and [x['ean'] for x in c['tomes']]))
    check('fusion : « suivie » conservé', bool(c) and c.get('suivie') is True)
    check('fusion : liste absorbée supprimée', cat(gone) is None)
    check('fusion : plus de doublon', not pg.is_visible('#dups'))
    pg.screenshot(path='/home/claude/test/lot1-merge.png')
    b.close()
    # 3) icône : ancien emplacement recopié à part, puis champ vidé
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1100, 'height': 900})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('https://**', lambda r: r.abort())
    pg.add_init_script("window.__preset = true")
    pg.goto('http://127.0.0.1:8793/index.html'); pg.wait_for_timeout(300)
    pg.evaluate("window.__db.set('collections/id9', {nom:'Ancienne', owner:'autre-uid', members:['test@example.com','proprio@example.com'], types:['Manga'], icone:{mode:'texte', texte:'猫', fond:'#2d6a4f'}})")
    pg.click('#login-btn'); pg.wait_for_timeout(800)
    hdr = pg.inner_text('header .hanko')
    check('icône : ancienne icône affichée', hdr == '猫', hdr)
    m = pg.evaluate("window.__db.get('collections/id9/meta/icone')")
    check('icône : recopiée dans meta/icone', bool(m) and m['cfg']['texte'] == '猫', str(m))
    check('icône : ancien champ vidé', pg.evaluate("window.__db.get('collections/id9').icone") is None)
    pg.evaluate("window.__fire()"); pg.wait_for_timeout(300)
    check('icône : toujours affichée après migration', pg.inner_text('header .hanko') == '猫')
    # 4) membres : quelqu'un qui n'a pas créé la collection ne peut pas les gérer
    pg.click('#set-btn'); pg.wait_for_timeout(300)
    check('membres : pas de bouton « retirer » pour un non-propriétaire', pg.locator('#st-members [data-unmail]').count() == 0)
    check('membres : champ « Ajouter » masqué', not pg.is_visible('#st-mail'))
    check('membres : explication affichée', 'Seule la personne' in pg.inner_text('#st-mem-hint'))
    # changer l'icône depuis les réglages
    pg.fill('#ic-txt', '本'); pg.dispatch_event('#ic-txt', 'change'); pg.wait_for_timeout(400)
    m = pg.evaluate("window.__db.get('collections/id9/meta/icone')")
    check('icône : modification enregistrée à part', bool(m) and m['cfg']['texte'] == '本' and 'icone' not in [k for k, v in pg.evaluate("window.__db.get('collections/id9')").items() if v])
    check('icône : en-tête mis à jour', pg.inner_text('header .hanko') == '本', pg.inner_text('header .hanko'))
    pg.set_input_files('#ic-file', '/home/claude/test/bigphoto.jpg'); pg.wait_for_timeout(1500)
    m = pg.evaluate("window.__db.get('collections/id9/meta/icone')")
    n = len(m['cfg'].get('img', '')) if m else 0
    check('icône image : enregistrée et sous 150 Ko', m and m['cfg']['mode'] == 'image' and 0 < n <= 150000, f'{n} octets')
    pg.screenshot(path='/home/claude/test/lot1-membres.png')
    pg.evaluate("window.__db.set('collections/id9', {...window.__db.get('collections/id9'), owner:'u1'}); window.__fire()"); pg.wait_for_timeout(400)
    check('membres : le propriétaire voit « retirer » et « Ajouter »', pg.locator('#st-members [data-unmail]').count() == 1 and pg.is_visible('#st-mail'))
    b.close()
check('aucune erreur JavaScript', not errs, str(errs))
print('RÉSULTAT :', 'tout est bon' if not fails else f'{len(fails)} échec(s)')
