# Scénarios du lot 3 : recherche par édition, fautes, auteur, numéro de tome, homonymes
import threading, http.server, functools, os, sys
sys.path.insert(0, '/home/claude/test')
from playwright.sync_api import sync_playwright
import searchmock
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8799), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
COVER = open('/home/claude/test/cover.jpg', 'rb').read()
errs, fails = [], []
def check(label, cond, extra=''):
    print(('OK   ' if cond else 'ÉCHEC'), label, extra)
    if not cond: fails.append(label)
EDS = "() => [...document.querySelectorAll('#res-list .ed')].map(e => e.querySelector('.ed-t').textContent.trim() + ' | ' + [...e.querySelectorAll('.ed-s')].map(x => x.textContent.trim()).join(' | '))"
def start(p, vp={'width': 1100, 'height': 900}, scheme='light', seed=True):
    b = p.chromium.launch(); pg = b.new_page(viewport=vp, color_scheme=scheme)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('https://**', lambda r: r.abort())
    pg.route('https://images-na.ssl-images-amazon.com/**', lambda r: r.fulfill(status=200, body=COVER, content_type='image/jpeg'))
    searchmock.install(pg, delay_bnf=0.8)
    pg.goto('http://127.0.0.1:8799/index.html'); pg.wait_for_timeout(300)
    pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
    if seed:
        pg.evaluate("""() => { const db=window.__db, now=Date.now(), base={notes:'', titre:'', version:'Normale', type:'Manga'};
          db.set('collections/id1/items/k1', {...base, serie:'Leviathan', editeur:'Kmics', auteur:'Gyungtak Lee, Miyoung Noh', tome:1, prix:8.5, ean:'9782493994001', ajout: now});
          db.set('collections/id1/catalogue/leviathan', {serie:'Leviathan', tomes:[1,2,3,4,5,6,7].map(t=>({t, ean:'978249399400'+t, titre:'', prix:8.5, couv:'', autres:[], sortie:'2022'})), maj: now});
          window.__fire(); }""")
        pg.wait_for_timeout(400)
    return b, pg
def typ(pg, text, wait=4200):
    pg.fill('#q', ''); pg.type('#q', text, delay=40); pg.wait_for_timeout(wait)

with sync_playwright() as p:
    b, pg = start(p)
    # 1. recherche en direct, sans Entrée
    typ(pg, 'leviathan')
    eds = pg.evaluate(EDS)
    print('   éditions :'); [print('     ', e) for e in eds]
    check('recherche lancée pendant la frappe (sans Entrée)', not pg.is_hidden('#results') and len(eds) > 0)
    kmics = [e for e in eds if 'Kmics' in e]
    check('Kmics : une seule ligne, avec ses 7 tomes', len(kmics) == 1 and '7 tomes' in kmics[0], str(kmics))
    check('Kmics : marquée « Dans ma collection »', bool(kmics) and 'Dans ma collection' in kmics[0])
    check('Kmics : pas mélangé avec le livre de 1979 d’un autre « Lee »', bool(kmics) and 'Kmics' in kmics[0] and '1979' not in kmics[0], str(kmics))
    check('Kmics : en tête des résultats', bool(eds) and 'Kmics' in eds[0])
    kioon = [e for e in eds if 'Ki-oon' in e and 'Kuroi' in e]
    check('Ki-oon (Shiro Kuroi) : ligne à part, 3 tomes', len(kioon) == 1 and '3 tomes' in kioon[0], str(kioon))
    check('Asuka : ligne à part', any('Asuka' in e for e in eds))
    check('roman de Davoust : « Livre unique », pas mélangé', any('Don Quichotte' in e and 'Livre unique' in e for e in eds) and not any('Don Quichotte' in e and 'tome' in e for e in eds))
    check('homonyme sans éditeur (Stan Lee 1979) pas marqué « Dans ma collection »', not any('Stan Lee' in e and 'Dans ma collection' in e for e in eds))
    check('BD dont seul un tome s’appelle Léviathan (Special Branch) écartée', not any('Special' in e for e in eds))
    check('fiche sans auteur ni éditeur pas marquée « Dans ma collection »', not any(' |  |' in e and 'Dans ma collection' in e for e in eds))
    check('Frieren absent', not any('Frieren' in e for e in eds))
    check('pas de livre ancien ou étranger de la BnF (Loudun 1634, Leviatano)', not any('Loudun' in e or 'Leviatano' in e for e in eds))
    check('aucun livre édité hors de France (Hobbes, Brill, Behemoth, Guanda, Planeta)', not any(x in e for e in eds for x in ('Hobbes', 'Brill', 'Behemoth', 'Guanda', 'Planeta')), str([e for e in eds if 'Hobbes' in e or 'Guanda' in e]))
    hob = [i for i, e in enumerate(eds) if 'Hobbes' in e]
    check('Hobbes (Google) classé après les trois mangas', not hob or hob[0] >= 3, str(hob))
    check('aucun livre sans éditeur marqué « Manga » à tort', not any('·' not in e.split(' | ')[1] and e.split(' | ')[2].endswith('Manga') for e in eds), str([e for e in eds if '·' not in e.split(' | ')[1]]))
    check('plus de liste « livres un par un »', pg.locator('#res-list .res[data-res]').count() == 0)
    chips = pg.eval_on_selector_all('#res-list [data-kind]', 'e => e.map(x => x.textContent.trim())')
    check('pastilles de type affichées', len(chips) >= 3, str(chips))
    pg.screenshot(path='/home/claude/test/r-leviathan.png')
    pg.click('#res-list [data-kind="Roman"]'); pg.wait_for_timeout(200)
    eds2 = pg.evaluate(EDS)
    check('pastille Roman : seulement les romans', len(eds2) >= 1 and all('Roman' in e for e in eds2), str(eds2))
    pg.click('#res-list [data-kind="Tout"]'); pg.wait_for_timeout(200)
    # 2. fautes de frappe
    for faute in ['leviatan', 'léviathn', 'LEVIATHAN']:
        typ(pg, faute, 4200)
        e3 = pg.evaluate(EDS)
        check(f'faute « {faute} » : rien d’étranger', not any('Guanda' in e or 'Planeta' in e for e in e3))
        check(f'faute « {faute} » : les éditions sont retrouvées', any('Kmics' in e for e in e3) and any('Kuroi' in e for e in e3), str(len(e3)) + ' éditions')
    # 3. auteur
    typ(pg, 'kuroi')
    e4 = pg.evaluate(EDS)
    check('auteur « kuroi » : trouve le Léviathan de Ki-oon', bool(e4) and 'Kuroi' in e4[0], str(e4[:2]))
    # 8f. « Leviathan Ki-oon » : l'éditeur écrit avec un tiret est reconnu
    typ(pg, 'Leviathan Ki-oon', 4500)
    e12 = pg.evaluate(EDS)
    check('« Leviathan Ki-oon » : le Léviathan de Ki-oon en tête', bool(e12) and 'Kuroi' in e12[0] and 'Ki-oon' in e12[0], str(e12[:2]))
    # 4. numéro de tome
    typ(pg, 'leviathan 5', 3000)
    e5 = pg.evaluate(EDS)
    check('« leviathan 5 » : résultats trouvés (pas de « Rien trouvé »)', len(e5) > 0)
    check('« leviathan 5 » : T5 signalé sur Kmics', any('Kmics' in e and 'T5 trouvé' in e for e in e5), str([e for e in e5 if 'Kmics' in e]))
    pg.click('#res-list .ed:has-text("Kmics")'); pg.wait_for_timeout(1500)
    check('clic : ouvre ma série Kmics', pg.evaluate('location.hash') == '#serie-leviathan', pg.evaluate('location.hash'))
    check('le T5 est mis en évidence', pg.locator('#sv-grid .tc.flash').count() == 1)
    pg.screenshot(path='/home/claude/test/r-flash.png')
    # 5. homonyme dans l'aperçu
    typ(pg, 'leviathan')
    pg.click('#res-list .ed:has-text("Kuroi")'); pg.wait_for_timeout(1800)
    title = pg.inner_text('#sv-title')
    check('aperçu Ki-oon : nom « Léviathan (Ki-oon) »', 'Léviathan (Ki-oon)' in title, title)
    check('aperçu Ki-oon : bandeau d’explication', pg.is_visible('#sv-hom') and 'Kmics' in pg.inner_text('#sv-hom'))
    pg.screenshot(path='/home/claude/test/r-homonyme.png')
    pg.click('#sv-all'); pg.wait_for_timeout(1200)
    its = pg.evaluate("[...window.__db.entries()].filter(([k]) => k.includes('/items/')).map(([k, v]) => v.serie + ' T' + v.tome + ' ' + v.editeur)")
    check('ajout : livres Ki-oon sous « Léviathan (Ki-oon) »', sum(1 for i in its if i.startswith('Léviathan (Ki-oon)')) == 3, str(its))
    kc = pg.evaluate("window.__db.get('collections/id1/catalogue/leviathan')")
    check('la liste des tomes Kmics n’est pas touchée', kc and len(kc['tomes']) == 7 and kc['tomes'][0]['ean'] == '9782493994001')
    check('deux séries distinctes dans la liste', pg.evaluate("location.hash='series'; 0") == 0 and (pg.wait_for_timeout(500) or True) and pg.locator('#list .serie').count() == 2, str(pg.locator('#list .serie').count()))
    # 6. fiche à la main : même nom, autre éditeur -> question
    pg.click('#new-btn'); pg.wait_for_timeout(300)
    pg.fill('#f-serie', 'Leviathan'); pg.press('#f-serie', 'Tab'); pg.wait_for_timeout(300)
    print('   éditeur proposé automatiquement :', pg.input_value('#f-editeur'))
    pg.fill('#f-editeur', 'Asuka'); pg.fill('#f-tome', '1')
    pg.click('#form button[type=submit]'); pg.wait_for_timeout(400)
    check('fiche : la question « Même série ? » s’affiche', pg.is_visible('#ed-dlg'), pg.inner_text('#ed-txt') if pg.is_visible('#ed-dlg') else '')
    pg.screenshot(path='/home/claude/test/r-question.png')
    pg.click('#ed-other'); pg.wait_for_timeout(500)
    its = pg.evaluate("[...window.__db.values()].filter(v => v.editeur === 'Asuka').map(v => v.serie)")
    check('fiche : « Autre édition » enregistre « Leviathan (Asuka) »', its == ['Leviathan (Asuka)'], str(its))
    pg.click('#new-btn'); pg.wait_for_timeout(300)
    pg.fill('#f-serie', 'Leviathan'); pg.press('#f-serie', 'Tab'); pg.wait_for_timeout(300)
    pg.fill('#f-editeur', 'Kmics Éditions'); pg.fill('#f-tome', '2')
    pg.click('#form button[type=submit]'); pg.wait_for_timeout(400)
    check('fiche : même éditeur écrit autrement → pas de question', not pg.is_visible('#ed-dlg'))
    # 7. « Chercher d'autres éditions » depuis la page d'une série
    pg.evaluate("location.hash='serie-leviathan'"); pg.wait_for_timeout(500)
    pg.evaluate("document.querySelector('#sv-other').click()"); pg.wait_for_timeout(2500)
    check('« Chercher d’autres éditions » lance la recherche', len(pg.evaluate(EDS)) >= 3)
    # 8. rien trouvé
    typ(pg, 'zzqxwvut', 4500)
    check('rien trouvé : message d’aide', 'Rien trouvé' in pg.inner_text('#res-h') and pg.locator('.res-empty').count() == 1, pg.inner_text('#res-h'))
    # 8b. Google refuse (quota) : la BnF seule, avec un message discret
    searchmock.QUOTA['google'] = True
    typ(pg, 'frieren', 3500)
    e8 = pg.evaluate(EDS)
    check('quota Google : résultats BnF quand même', any('Frieren' in e for e in e8), str(e8[:1]))
    check('quota Google : message discret dans le panneau', pg.locator('.res-note').count() == 1)
    n0 = sum(1 for k, q in searchmock.LOG if k == 'google')
    typ(pg, 'frieren ki', 3000)
    check('quota Google : on ne réessaie pas Google tout de suite', sum(1 for k, q in searchmock.LOG if k == 'google') == n0)
    searchmock.QUOTA['google'] = False
    print('   requêtes envoyées :', len(searchmock.LOG))
    b.close()
    # 8d. clé Google Books enregistrée dans les réglages, puis utilisée
    b, pg = start(p)
    pg.click('#set-btn'); pg.wait_for_timeout(200)
    pg.fill('#st-gkey', 'AIzaSyTEST0123456789abcdefghijklmnopqrs'); pg.click('#st-gkey-save'); pg.wait_for_timeout(300)
    check('clé Google : enregistrée dans la collection', (pg.evaluate("window.__db.get('collections/id1/meta/cles')") or {}).get('googleBooks', '').startswith('AIza'))
    pg.click('#st-close'); pg.wait_for_timeout(200)
    urls = []
    pg.on('request', lambda r: urls.append(r.url) if 'googleapis.com/books' in r.url else None)
    typ(pg, 'frieren', 2500)
    check('clé Google : envoyée avec les recherches', bool(urls) and all('key=AIza' in u for u in urls), str(len(urls)))
    b.close()
    # 8e. sans Kmics dans la collection : jamais un faux éditeur, et Dacres reste à part
    b, pg = start(p, seed=False)
    typ(pg, 'leviathan', 3000)
    e11 = pg.evaluate(EDS)
    km = [e for e in e11 if 'Gyungtak' in e]
    check('hors collection : Kmics sur une seule ligne, sans éditeur faux', len(km) == 1 and 'Dacres' not in km[0] and 'Leviathan ·' not in km[0], str(km))
    check('hors collection : Dacres (Destremau) sur sa propre ligne', any('Dacres' in e and 'Destremau' in e and 'Gyungtak' not in e for e in e11))
    b.close()
    # 8g. la BnF ne répond pas : message clair, et pas de résultats incomplets gardés en mémoire
    b, pg = start(p)
    searchmock.QUOTA['bnf_down'] = True
    n0 = sum(1 for k, q in searchmock.LOG if k == 'bnf')
    typ(pg, 'asuka leviathan', 6000)
    n1 = sum(1 for k, q in searchmock.LOG if k == 'bnf')
    note = pg.inner_text('#res-list .res-note') if pg.locator('#res-list .res-note').count() else ''
    check('BnF muette : message « n’a pas répondu »', 'BnF' in note and 'pas répondu' in note, note)
    check('BnF muette : un second essai a été fait', n1 - n0 >= 4, str(n1 - n0))
    searchmock.QUOTA['bnf_down'] = False
    pg.press('#q', 'Enter'); pg.wait_for_timeout(5000)
    check('après relance : résultats BnF présents, message disparu', pg.locator('#res-list .res-note').count() == 0 and any('Asuka' in e for e in pg.evaluate(EDS)))
    b.close()
    # 8h. scan sans réseau : « Problème de réseau », puis nouvel essai au retour du réseau
    b, pg = start(p, seed=False)
    searchmock.QUOTA['bnf_down'] = searchmock.QUOTA['google_down'] = True
    pg.fill('#q', '9791032700001'); pg.press('#q', 'Enter'); pg.wait_for_timeout(5000)
    lot = pg.inner_text('#lot-list') if pg.is_visible('#lot') else ''
    check('scan sans réseau : « Problème de réseau » (et pas « non trouvé »)', 'réseau' in lot and 'non trouvé' not in lot, lot.replace('\n', ' | ')[:150])
    searchmock.QUOTA['bnf_down'] = searchmock.QUOTA['google_down'] = False
    pg.evaluate("dispatchEvent(new Event('online'))"); pg.wait_for_timeout(5000)
    lot = pg.inner_text('#lot-list')
    check('retour du réseau : le livre est retrouvé', 'Léviathan' in lot or 'Leviathan' in lot, lot.replace('\n', ' | ')[:150])
    b.close()
    # 8c. « pika roman » : mots-filtres
    b, pg = start(p)
    typ(pg, 'gyungtak kmics', 3000)
    e9 = pg.evaluate(EDS)
    check('« gyungtak kmics » : l’éditeur sert au classement, pas de « Rien trouvé »', bool(e9) and 'Kmics' in e9[0], str(e9[:1]))
    typ(pg, 'davoust roman', 3000)
    e10 = pg.evaluate(EDS)
    check('« davoust roman » : le roman de Davoust en tête', bool(e10) and 'Davoust' in e10[0] and 'Roman' in e10[0], str(e10[:2]))
    b.close()
    # 9. mobile, sombre
    b, pg = start(p, {'width': 390, 'height': 844}, 'dark')
    typ(pg, 'leviathan')
    pg.screenshot(path='/home/claude/test/r-mobile.png')
    w = pg.evaluate("Math.max(...[...document.querySelectorAll('#res-list .ed')].map(e => e.scrollWidth - e.clientWidth))")
    check('mobile : pas de débordement horizontal', w <= 1, str(w))
    b.close()
check('aucune erreur JavaScript', not errs, str(errs[:3]))
print('RÉSULTAT :', 'tout est bon' if not fails else f'{len(fails)} échec(s)')
