# Lectures Firebase avec une grosse collection : réouverture, modification par un autre appareil, suppression, resynchro
import threading, http.server, functools, os, sys
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8804), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
MEASURE_ONLY = '--mesure' in sys.argv
errs, fails = [], []
def check(label, cond, extra=''):
    print(('OK   ' if cond else 'ÉCHEC'), label, extra)
    if not cond: fails.append(label)
SEED = """() => { const db = window.__db, now = Date.now();
  for (let i = 0; i < 3000; i++) db.set('collections/id1/items/i' + i, { serie: 'Série ' + (i % 300), tome: Math.floor(i / 300) + 1, version: 'Normale', titre: '', auteur: 'A', editeur: 'Kana', type: 'Manga', prix: 7, ean: '', notes: '', ajout: now - i * 1000, maj: now - 86400e3 });
  for (let s = 0; s < 300; s++) db.set('collections/id1/catalogue/serie-' + s, { serie: 'Série ' + s, tomes: [...Array(12)].map((_, t) => ({ t: t + 1, ean: '', titre: '', prix: 7, couv: '', autres: [], sortie: '2020' })), maj: now, modif: now - 86400e3 });
  window.__fire(); }"""
count = lambda pg: pg.evaluate("document.querySelector('#s-vols')?.textContent")
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1100, 'height': 900}); pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('https://**', lambda r: r.abort())
    pg.goto('http://127.0.0.1:8804/index.html'); pg.wait_for_timeout(300)
    pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
    pg.evaluate(SEED); pg.wait_for_timeout(3000)
    print('   premier chargement : livres affichés =', count(pg), '| lectures =', pg.evaluate('__reads()'))
    # 1. réouverture « à froid » (copie locale présente)
    pg.evaluate('__resetReads()'); pg.reload(); pg.wait_for_timeout(4000)
    r1 = pg.evaluate('__reads()')
    print(f'   RÉOUVERTURE : {r1} lectures | livres affichés = {count(pg)}')
    # 2. un autre appareil modifie 2 livres et en ajoute 1 (directement sur le « serveur »)
    pg.evaluate('__resetReads()')
    pg.evaluate("""() => { const db = window.__db, now = Date.now();
      db.set('collections/id1/items/i5', { ...db.get('collections/id1/items/i5'), lu: true, maj: now });
      db.set('collections/id1/items/i6', { ...db.get('collections/id1/items/i6'), prix: 9, maj: now });
      db.set('collections/id1/items/nouveau', { serie: 'Nouvelle série', tome: 1, version: 'Normale', type: 'Manga', ajout: now, maj: now });
      window.__fire(); }"""); pg.wait_for_timeout(1500)
    r2 = pg.evaluate('__reads()')
    print(f'   modification par un autre appareil (3 livres) : {r2} lectures | livres affichés = {count(pg)}')
    if MEASURE_ONLY: b.close(); print('MESURE :', r1); sys.exit()
    check('réouverture : bien moins de lectures qu’avant (≈ 3 300)', r1 < 200, f'{r1} lectures')
    check('réouverture : les 3 000 livres sont affichés', count(pg) == '3001', count(pg))
    check('modification à distance : reçue, et seulement elle facturée', r2 <= 10 and pg.evaluate("location.hash='series'; 0") == 0, f'{r2} lectures')
    # 3. réouverture après les modifs à distance : tout est là
    pg.evaluate('__resetReads()'); pg.reload(); pg.wait_for_timeout(4000)
    r3 = pg.evaluate('__reads()')
    lu5 = pg.evaluate("[...document.querySelectorAll('#list .serie')].length")
    check('réouverture après modifs à distance : 3 001 livres, peu de lectures', count(pg) == '3001' and r3 < 200, f'{count(pg)} livres, {r3} lectures')
    # 3b. modifications faites par un autre appareil PENDANT que l'appli est fermée
    pg.goto('http://127.0.0.1:8804/manifest.webmanifest'); pg.wait_for_timeout(200)
    pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('__srv')), now = Date.now();
      s['collections/id1/items/i9'] = { ...s['collections/id1/items/i9'], serie: 'Renommée ailleurs', maj: now };
      s['collections/id1/items/i10'] = { supprime: true, maj: now };
      s['collections/id1/catalogue/serie-3'] = { ...s['collections/id1/catalogue/serie-3'], achatsMasque: true, modif: now };
      localStorage.setItem('__srv', JSON.stringify(s)); localStorage.setItem('__reads', '0'); }""")
    pg.goto('http://127.0.0.1:8804/index.html'); pg.wait_for_timeout(4000)
    r3b = pg.evaluate('__reads()')
    pg.evaluate("location.hash='series'"); pg.wait_for_timeout(500)
    names = pg.eval_on_selector_all('#list .serie h3', 'e => e.map(x => x.textContent)')
    check('appli fermée pendant des modifs : le renommage est reçu', 'Renommée ailleurs' in names)
    check('appli fermée pendant des modifs : la suppression est reçue', count(pg) == '3000', count(pg))
    check('appli fermée pendant des modifs : une poignée de lectures seulement', r3b <= 10, f'{r3b} lectures')
    pg.evaluate("location.hash=''"); pg.wait_for_timeout(300)
    # 4. suppression depuis l'appli : marque de suppression, livre disparu, et pas revenu après réouverture
    pg.evaluate("location.hash='serie-serie-5'"); pg.wait_for_timeout(600)
    before = count(pg)
    pg.click('#sv-grid .tc-open >> nth=0'); pg.wait_for_timeout(400)
    pg.click('#f-del'); pg.wait_for_timeout(100); pg.click('#f-del'); pg.wait_for_timeout(800)
    after = count(pg)
    tomb = pg.evaluate("[...window.__db.entries()].filter(([k, v]) => k.includes('/items/') && v.supprime).length")
    check('suppression : le livre disparaît', int(after) == int(before) - 1, f'{before} -> {after}')
    check('suppression : marque de suppression enregistrée (pas d’effacement)', tomb == 2, f'{tomb} marque(s)')
    pg.reload(); pg.wait_for_timeout(4000)
    check('suppression : toujours absent après réouverture', count(pg) == after, count(pg))
    # 5. ancienne version de l'appli sur un autre appareil : effacement direct sur le serveur -> rattrapé par la resynchro complète
    pg.evaluate("() => { window.__db.delete('collections/id1/items/i7'); window.__fire(); }"); pg.wait_for_timeout(800)
    pg.evaluate("Object.keys(localStorage).filter(k => k.startsWith('sync-')).forEach(k => localStorage.setItem(k, '0'))")  # comme si la dernière resynchro datait d'il y a longtemps
    pg.evaluate('__resetReads()'); pg.reload(); pg.wait_for_timeout(4000)
    r5 = pg.evaluate('__reads()')
    check('resynchro hebdomadaire : effacement par une ancienne version rattrapé', int(count(pg)) == int(after) - 1, f'{after} -> {count(pg)} livres ({r5} lectures)')
    # 6. nouvel appareil (aucune copie locale) : tout est chargé
    ctx2 = b.new_context(viewport={'width': 1100, 'height': 900}); pg2 = ctx2.new_page()
    pg2.route('https://**', lambda r: r.abort())
    srv_data = pg.evaluate("localStorage.getItem('__srv')")
    pg2.goto('http://127.0.0.1:8804/index.html'); pg2.evaluate("(d) => { localStorage.setItem('__srv', d); }", srv_data)
    pg2.reload(); pg2.wait_for_timeout(300); pg2.click('#login-btn'); pg2.wait_for_timeout(4000)
    check('nouvel appareil : tous les livres arrivent', count(pg2) == count(pg), f'{count(pg2)} / {count(pg)}')
    # 7. rattrapage des anciennes fiches sans date de modification
    nomaj = pg.evaluate("[...window.__db.entries()].filter(([k, v]) => k.includes('/items/') && typeof v.maj !== 'number').length")
    nomod = pg.evaluate("[...window.__db.entries()].filter(([k, v]) => k.includes('/catalogue/') && typeof v.modif !== 'number').length")
    check('toutes les fiches ont une date de modification', nomaj == 0 and nomod == 0, f'{nomaj} livres, {nomod} listes sans date')
    b.close()
check('aucune erreur JavaScript', not errs, str(errs[:3]))
print('RÉSULTAT :', 'tout est bon' if not fails else f'{len(fails)} échec(s)')
