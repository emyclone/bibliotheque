# Livres sans numéro de tome (jeux de rôle, hors-séries) : une case par titre, plus de fausses « versions »
import threading, http.server, functools, os, sys
sys.path.insert(0, '/home/claude/test')
import searchmock
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8807), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
errs, fails = [], []
def check(label, cond, extra=''):
    print(('OK   ' if cond else 'ÉCHEC'), label, extra)
    if not cond: fails.append(label)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1100, 'height': 900})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('https://**', lambda r: r.abort())
    pg.goto('http://127.0.0.1:8807/index.html'); pg.wait_for_timeout(300); pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
    pg.evaluate("""() => { const db = window.__db, now = Date.now(), base = { serie: 'Chroniques oubliées Fantasy', auteur: 'Laurent Bernasconi', editeur: 'Black Book', type: 'Jeu de rôle', notes: '', prix: 40, maj: now, ajout: now };
      db.set('collections/id1/items/a', { ...base, titre: 'Livre de base', ean: '9782362280001', version: 'Normale' });
      db.set('collections/id1/items/c', { ...base, titre: 'Livre de base', ean: '9782362280002', version: 'Collector' });
      db.set('collections/id1/items/b', { ...base, titre: "L'écran du meneur", ean: '9782362280003', version: 'Normale' });
      db.set('collections/id1/items/d', { ...base, titre: '', ean: '9782362280004', version: 'Normale' });
      db.set('collections/id1/items/n1', { serie: 'Naruto', tome: 1, version: 'Normale', type: 'Manga', maj: now, ajout: now });
      window.__fire(); }"""); pg.wait_for_timeout(600)
    pg.evaluate("location.hash='serie-chroniques-oubliees-fantasy'"); pg.wait_for_timeout(600)
    tiles = pg.eval_on_selector_all('#sv-grid .tc', 'e => e.map(x => x.innerText.replace(/\\n+/g, " | "))')
    for t in tiles: print('   ', t[:110])
    check('3 cases : livre de base, écran, supplément sans titre', len(tiles) == 3, str(len(tiles)))
    check('le livre de base garde ses 2 versions (normale + collector)', any('Livre de base' in t and 'Collector' in t for t in tiles))
    check('l’écran est une case à part', any('écran' in t and 'Collector' not in t for t in tiles))
    pg.click('#sv-grid .tc-open[data-open^="x:l ecran"]'); pg.wait_for_timeout(400)
    check('clic sur l’écran : ouvre sa fiche', pg.input_value('#f-titre') == "L'écran du meneur", pg.input_value('#f-titre'))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    pg.evaluate("location.hash='series'"); pg.wait_for_timeout(400)
    card = pg.inner_text('#list .serie:has-text("Chroniques")')
    check('carte de la série : 3 livres distincts comptés', '3 tome' in card, card.replace('\n', ' | ')[:140])
    pg.evaluate("location.hash='serie-naruto'"); pg.wait_for_timeout(500)
    check('séries numérotées inchangées (Naruto T1)', pg.locator('#sv-grid [data-open="1"]').count() >= 1)
    b.close()
    # scan : le type vient du livre (sujet BnF, éditeur, ta collection), plus du dernier type choisi à la main
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1100, 'height': 900})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('https://**', lambda r: r.abort()); searchmock.install(pg)
    pg.goto('http://127.0.0.1:8807/index.html'); pg.wait_for_timeout(300); pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
    pg.evaluate("""() => { for (let i = 0; i < 5; i++) window.__db.set('collections/id1/items/m' + i, { serie: 'Naruto', tome: i + 1, version: 'Normale', type: 'Manga', editeur: 'Kana', maj: Date.now() });
      window.__db.set('collections/id1/items/r1', { serie: 'Vampire', tome: 1, version: 'Normale', type: 'Roman', editeur: 'Pocket', maj: Date.now() });
      window.__fire(); localStorage.setItem('last-type', JSON.stringify('Roman')); }"""); pg.wait_for_timeout(500)
    for ean in ['9782918000017', '9782918000024', '9782493994001', '9782999000013']:
        pg.fill('#q', ean); pg.press('#q', 'Enter'); pg.wait_for_timeout(900)
    pg.wait_for_timeout(1500)
    rows = pg.eval_on_selector_all('#lot-list .lrow', 'e => e.map(x => x.innerText.replace(/\\n+/g, " | "))')
    for r in rows: print('   ', r[:120])
    find = lambda ean: next((r for r in rows if ean in r), '')
    check('scan jeu de rôle (sujet BnF « Jeux de rôle ») : type Jeu de rôle', 'Jeu de rôle' in find('9782918000017') and 'Jeu de rôle' in find('9782918000024'))
    check('scan manhwa Kmics (éditeur connu) : type Manga', 'Manga' in find('9782493994001') and 'à vérifier' not in find('9782493994001'))
    check('livre sans indice : type le plus courant (Manga), signalé « à vérifier »', 'Manga (type à vérifier)' in find('9782999000013'), find('9782999000013'))
    check('le dernier type choisi à la main (Roman) n’est plus repris', not any('Roman' in r for r in rows))
    pg.click('#lot-save'); pg.wait_for_timeout(800)
    saved = pg.evaluate("[...window.__db.values()].filter(v => v.ean === '9782999000013')")
    check('« à vérifier » n’est pas enregistré dans la fiche', saved and 'typeGuess' not in saved[0], str(saved[:1]))
    b.close()
check('aucune erreur JavaScript', not errs, str(errs[:3]))
print('RÉSULTAT :', 'tout est bon' if not fails else f'{len(fails)} échec(s)')
