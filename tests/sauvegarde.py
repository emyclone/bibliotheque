# Rappel de sauvegarde + aller-retour CSV (export puis import) sur 3 000 livres
import threading, http.server, functools, os, time, json
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8803), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
errs, fails = [], []
def check(label, cond, extra=''):
    print(('OK   ' if cond else 'ÉCHEC'), label, extra)
    if not cond: fails.append(label)
SEED = """() => { const db = window.__db, now = Date.now();
  const pieges = ['Les Carnets de l\\'apothicaire', 'Spy×Family', 'Série "spéciale" ; avec point-virgule', 'Ça, c\\'est Noël', 'Jojo\\'s Bizarre Adventure – Partie 5'];
  for (let i = 0; i < 3000; i++) {
    const s = i < 50 ? pieges[i % 5] : 'Série ' + (i % 300), t = Math.floor(i / 300) + 1 + (i < 50 ? i : 0);
    db.set('collections/id1/items/i' + i, { serie: s, tome: t, version: i % 17 === 0 ? 'Collector' : 'Normale', titre: i % 7 === 0 ? 'Titre « ' + i + ' » ; "cité"' : '',
      auteur: 'Auteur ' + (i % 40) + (i % 9 === 0 ? ', Co-Auteur' : ''), editeur: ['Ki-oon', 'Glénat', 'Pika édition', 'Kana'][i % 4], type: ['Manga', 'BD'][i % 2],
      prix: i % 5 === 0 ? null : 6.9 + (i % 3) * 0.55, ean: i % 6 === 0 ? '' : String(9782000000000 + i), notes: i % 11 === 0 ? 'Dédicace\\nsur deux lignes' : '',
      lu: i % 3 === 0, prete: i % 50 === 0, pretA: i % 50 === 0 ? 'Léo' : '', pretLe: i % 50 === 0 ? '2026-11-02' : '',
      retire: i % 97 === 0 ? 'Perdu' : '', retireLe: i % 97 === 0 ? '2026-10-01' : '', ajout: now - i * 1000, maj: now });
  }
  window.__fire(); }"""
FIELDS = ['ajout', 'serie', 'tome', 'version', 'titre', 'auteur', 'editeur', 'type', 'prix', 'ean', 'notes', 'lu', 'prete', 'pretA', 'pretLe', 'retire', 'retireLe']
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(accept_downloads=True, viewport={'width': 1100, 'height': 900}); pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('https://**', lambda r: r.abort())
    pg.goto('http://127.0.0.1:8803/index.html'); pg.wait_for_timeout(300)
    pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
    # 1. petite collection : pas de rappel
    pg.evaluate("() => { for (let i = 0; i < 5; i++) window.__db.set('collections/id1/items/p' + i, {serie:'Petit', tome:i+1, version:'Normale', type:'Manga'}); window.__fire(); }"); pg.wait_for_timeout(400)
    check('moins de 20 livres : pas de rappel', not pg.is_visible('#hp-save'))
    pg.evaluate("() => { for (let i = 0; i < 5; i++) window.__db.delete('collections/id1/items/p' + i); window.__fire(); }")
    # 2. grosse collection jamais sauvegardée : rappel
    pg.evaluate(SEED); pg.wait_for_timeout(2500)
    check('3 000 livres sans sauvegarde : rappel affiché', pg.is_visible('#hp-save'), pg.inner_text('#hp-save-t') if pg.is_visible('#hp-save') else '')
    pg.screenshot(path='/home/claude/test/save-rappel.png')
    # 3. « Plus tard »
    pg.click('#hp-save-later'); pg.wait_for_timeout(200)
    pg.evaluate("location.hash='series'"); pg.wait_for_timeout(300); pg.evaluate("history.pushState(null,'',location.pathname); dispatchEvent(new HashChangeEvent('hashchange'))"); pg.wait_for_timeout(400)
    check('« Plus tard » : rappel masqué', not pg.is_visible('#hp-save'))
    pg.evaluate("Object.keys(localStorage).filter(k => k.includes('save-later')).forEach(k => localStorage.removeItem(k))")
    pg.evaluate("location.hash='series'"); pg.wait_for_timeout(300); pg.evaluate("history.pushState(null,'',location.pathname); dispatchEvent(new HashChangeEvent('hashchange'))"); pg.wait_for_timeout(400)
    # 4. export depuis le rappel
    with pg.expect_download() as dl: pg.click('#hp-save-go')
    path = dl.value.path(); csv = open(path, encoding='utf-8').read()
    pg.wait_for_timeout(500)
    meta = pg.evaluate("window.__db.get('collections/id1/meta/sauvegarde')")
    check('export : fichier téléchargé', len(csv) > 100000, f'{len(csv)} caractères, nom {dl.value.suggested_filename}')
    check('export : date enregistrée dans la collection', bool(meta) and meta.get('livres') == 3000, str(meta))
    check('export : rappel disparu', not pg.is_visible('#hp-save'))
    # 5. import dans une nouvelle collection vide
    pg.click('#set-btn'); pg.wait_for_timeout(300); pg.click('#st-new-col'); pg.wait_for_timeout(1200)
    cid = pg.evaluate("Object.keys(Object.fromEntries(window.__db)).filter(k => /^collections\\/[^/]+$/.test(k) && k !== 'collections/id1')[0].split('/')[1]")
    pg.click('#set-btn') if not pg.is_visible('#st-close') else None; pg.wait_for_timeout(200)
    pg.click('[data-tab="data"]'); pg.click('#st-import-show'); pg.set_input_files('#imp-file', path); pg.wait_for_timeout(1500)
    t0 = time.time(); pg.click('#imp-go'); pg.wait_for_function("document.querySelector('#st-note')?.textContent.includes('importés') || document.querySelector('#st-note')?.textContent.includes('interrompu')", timeout=60000); t1 = time.time()
    print('   import :', pg.inner_text('#st-note'), f'({t1 - t0:.1f} s)')
    src = pg.evaluate("Object.entries(Object.fromEntries(window.__db)).filter(([k]) => k.startsWith('collections/id1/items/')).map(([k, v]) => v)")
    dst = pg.evaluate(f"Object.entries(Object.fromEntries(window.__db)).filter(([k]) => k.startsWith('collections/{cid}/items/')).map(([k, v]) => v)")
    check('import : 3 000 livres recréés', len(dst) == 3000, f'{len(dst)} livres')
    key = lambda o: (o['serie'], o['tome'], o['version'], o.get('ean') or '', o.get('titre') or '', o.get('notes') or '')
    A = sorted(src, key=key); B = sorted(dst, key=key)
    diffs = []
    for a, b2 in zip(A, B):
        for f in FIELDS:
            va, vb = a.get(f), b2.get(f)
            if f == 'prix' and va is not None and vb is not None: va, vb = round(va, 2), round(vb, 2)
            if (va or None) != (vb or None) and not (va in ('', None, False) and vb in ('', None, False)): diffs.append((f, va, vb))
    check('aller-retour : tous les champs identiques', not diffs, str(diffs[:5]))
    check('aller-retour : accents, guillemets et points-virgules conservés', any(o['serie'] == 'Série "spéciale" ; avec point-virgule' for o in dst) and any('« ' in (o.get('titre') or '') for o in dst))
    check('aller-retour : notes sur deux lignes conservées', any('\n' in (o.get('notes') or '') for o in dst))
    b.close()
check('aucune erreur JavaScript', not errs, str(errs[:3]))
print('RÉSULTAT :', 'tout est bon' if not fails else f'{len(fails)} échec(s)')
