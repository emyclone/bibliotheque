# Page « À acheter » → Manquants : filtre par type (Manga, Jeunesse…)
import threading, http.server, functools, os
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8808), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
errs, fails = [], []
def check(label, cond, extra=''):
    print(('OK   ' if cond else 'ÉCHEC'), label, extra)
    if not cond: fails.append(label)
with sync_playwright() as p:
    b = p.chromium.launch()
    for w in (1100, 390):
        pg = b.new_page(viewport={'width': w, 'height': 900})
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.route('https://**', lambda r: r.abort())
        pg.goto('http://127.0.0.1:8808/index.html'); pg.wait_for_timeout(300); pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
        pg.evaluate("""() => { const db = window.__db, now = Date.now(); let n = 0;
          const add = (serie, type, tomes) => tomes.forEach(t => db.set('collections/id1/items/i' + (n++), { serie, tome: t, version: 'Normale', type, editeur: 'Ed', prix: 7, maj: now, ajout: now }));
          add('Naruto', 'Manga', [1, 2, 5]); add('One Piece', 'Manga', [1, 4]); add('Je lis avec Splat', 'Jeunesse', [1, 3]); add('Blacksad', 'BD', [1, 2]);
          window.__fire(); }"""); pg.wait_for_timeout(600)
        pg.evaluate("location.hash='achats'"); pg.wait_for_timeout(400); pg.click('#ach-tabs [data-at="miss"]'); pg.wait_for_timeout(400)
        chips = pg.eval_on_selector_all('#ach-types .chip', 'e => e.map(x => x.innerText.replace(/\\s+/g, " "))')
        print('   ', w, chips)
        check(f'[{w}] pastilles : Tous + types ayant des manquants (pas BD, complète)', chips == ['Tous 5', 'Jeunesse 1', 'Manga 4'], str(chips))
        pg.click('#ach-types [data-achtype="Jeunesse"]'); pg.wait_for_timeout(400)
        names = pg.eval_on_selector_all('#ach-miss-list .mb-h b', 'e => e.map(x => x.innerText)')
        check(f'[{w}] filtre Jeunesse : seulement Splat', names == ['Je lis avec Splat'], str(names))
        check(f'[{w}] ligne de résumé du filtre', 'Jeunesse : 1 manquant dans 1 série' in pg.inner_text('#ach-filtre'), pg.inner_text('#ach-filtre'))
        check(f'[{w}] chiffres du haut inchangés (toute la collection)', 'Manquants (5)' in pg.inner_text('#ach-tabs'))
        pg.click('#ach-types [data-achtype="Manga"]'); pg.wait_for_timeout(400)
        names = pg.eval_on_selector_all('#ach-miss-list .mb-h b', 'e => e.map(x => x.innerText)')
        check(f'[{w}] filtre Manga : Naruto et One Piece', sorted(names) == ['Naruto', 'One Piece'], str(names))
        pg.screenshot(path=f'/home/claude/test/manquants-{w}.png', full_page=False)
        pg.evaluate("() => { navigator.clipboard.writeText = () => Promise.reject(new Error('non')); }"); pg.click('#ach-copy'); pg.wait_for_timeout(300)
        txt = pg.input_value('#ach-copy-t')
        check(f'[{w}] « Copier la liste » suit le filtre', 'Manquants (Manga uniquement)' in txt and 'Splat' not in txt and 'Naruto' in txt, txt.replace('\n', ' | ')[:160])
        pg.wait_for_timeout(1500)  # la préférence part au serveur après un court délai
        pg.reload(); pg.wait_for_timeout(1500); pg.evaluate("location.hash='achats'"); pg.wait_for_timeout(800)
        print('    après rechargement :', pg.inner_text('#ach-tabs'), '|', pg.is_visible('#ach-miss'), '|', pg.locator('#ach-miss-list .mb').count())
        check(f'[{w}] filtre gardé après rechargement', pg.get_attribute('#ach-types [data-achtype="Manga"]', 'aria-pressed') == 'true')
        pg.click('#ach-types [data-achtype="Tous"]'); pg.wait_for_timeout(400)
        check(f'[{w}] Tous : 3 séries', pg.locator('#ach-miss-list .mb').count() == 3)
        pg.close()
check('aucune erreur JavaScript', not errs, str(errs[:3]))
print('RÉSULTAT :', 'tout est bon' if not fails else f'{len(fails)} échec(s)')
