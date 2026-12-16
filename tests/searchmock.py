# Simulateur BnF (SRU Unimarc) et Google Books pour tester la recherche, sans réseau.
import json, re, unicodedata, urllib.parse, html

def norm(s):
    s = unicodedata.normalize('NFD', str(s or '')); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9]+', ' ', s.lower()).strip()

# jeu de données : (titre série, tome ou None, éditeur BnF, éditeur Google, auteurs, ean, année, prix, catégorie Google, dans la BnF ?, dans Google ?)
BOOKS = []
def add(serie, tome, pub_bnf, pub_g, auteurs, ean, an, prix, cat, bnf=True, goo=True, titre_bnf=None, titre_g=None, lang='fre', sujet=''):
    BOOKS.append(dict(serie=serie, tome=tome, pub_bnf=pub_bnf, pub_g=pub_g, auteurs=auteurs, ean=ean, an=an, prix=prix, cat=cat, bnf=bnf, goo=goo, titre_bnf=titre_bnf, titre_g=titre_g, lang=lang, sujet=sujet))
# Léviathan – Deep Water (Kmics) : à la BnF sans éditeur, chez Google avec
for t in range(1, 8): add('Leviathan', t, '', 'Leviathan' if t == 2 else ('' if t == 3 else 'Kmics'), ['Gyungtak Lee', 'Miyoung Noh'], f'97824939940{t:02d}'[:13], 2021 + t // 3, 8.5, 'Comics & Graphic Novels', goo=t <= 3, titre_g=f'Léviathan - Deep Water - Tome {t}')
# Léviathan (Ki-oon, Shiro Kuroi) : à la BnF sans numéro de tome, chez Google avec
for t in range(1, 4): add('Léviathan', t, 'Ki-oon', 'Ki-oon', ['Shiro Kuroi'], f'979103270{t:04d}', 2022 + t // 2, 7.9, 'Comics & Graphic Novels', bnf=t == 1, titre_bnf='Léviathan', titre_g=f'Léviathan T0{t}')
# Leviathan (Asuka, 1999)
for t in (1, 2): add('Leviathan', t, 'Asuka', '', ['Yû Kinutani', 'Eiji Ôtsuka'], f'978284965{t:04d}', 2005, 6.95, '', goo=False)
# romans et autres
add('Léviathan', None, 'Don Quichotte éd.', 'Don Quichotte', ['Lionel Davoust'], '9782359490001', 2011, 22, 'Fiction')
add('Le mystère Léviathan', None, 'Points', 'Points', ['Lionel Davoust'], '9782757830002', 2013, 8.2, 'Fiction')
add('"Leviathan"', None, 'Pocket jeunesse', 'Pocket Jeunesse', ['Scott Westerfeld'], '9782266200003', 2010, 7.5, 'Juvenile Fiction')
add('Leviathan & Behemoth', None, 'Editoriale Scientifica', '', ['A. Rossi'], '9788893910004', 2019, 30, '', goo=False)
# bruit réel vu sur la vraie BnF / Google : Hobbes (anglais), vieux livres, italien
add('Leviathan', None, 'Thoemmes continuum', 'Thoemmes Continuum', ['Thomas Hobbes'], '9781855060001', 2003, 90, 'Philosophy', lang='eng')
add("Lettre escrite à Monseigneur l'évesque de Poictiers par un des Pères jésuistes qui exorcisent à Loudun . Contenant un brief récit de la sortie de Léviatan", None, '', '', ['Jean-Joseph Surin'], '', 1634, None, '', goo=False)
add('Leviatano', None, '', '', ['Giovanni Bovio'], '', 1910, None, '', goo=False, lang='ita')
add('Playing with Leviathan', None, 'Brill', 'Brill', ['Anne Kornhauser'], '9789004000005', 2017, 120, 'History', lang='eng')
add('Leviatan', None, '', 'Ugo Guanda Editore', ['Julien Green'], '9788823500001', 2021, 18, 'Fiction', bnf=False, lang='ita')
add('Leviatán', None, '', 'Planeta', ['Julien Green', 'Enrique Sordo'], '9788408000001', 1981, 12, 'Fiction', bnf=False, lang='spa')
add('Léviathan', None, 'Plon', 'Plon', ['Julien Green'], '9782259000007', 1999, 9, 'Fiction')
# piège vu en vrai : Dacres éditions, ISBN voisin de Kmics (mêmes 9 premiers chiffres)
add('Léviathan', None, 'Dacres éditions', 'Dacres éditions', ['Gwendoline Destremau'], '9782493994998', 2025, 19, '')
# piège vu en vrai : un livre de 1979, éditeur « Leviathan », d'un auteur nommé Lee
add('Leviathan', 1, 'Leviathan', '', ['Stan Lee'], '9782900000001', 1979, 5, '', goo=False)
# pièges vus en vrai : une BD dont seul un tome s'appelle « Léviathan », et une fiche sans auteur ni éditeur
add('Special Branch', 3, 'Glénat', 'Glénat', ['Roger Seiter', 'Hamo'], '9782723400003', 2012, 13.9, 'Comics & Graphic Novels', titre_g='Special Branch - Tome 3 - Léviathan', bnf=False)
add('Leviathan', None, '', '', [], '9782910000009', 1995, None, '', goo=False)
# jeux de rôle : éditeur peu connu, genre indiqué par la BnF (608 « Jeux de rôle »)
add('Les lames du cardinal', None, 'Sans-Détour', '', ['Pierre Pevel'], '9782918000017', 2015, 45, '', goo=False, titre_bnf='Les lames du cardinal : le jeu de rôle', sujet='Jeux de rôle')
add('Les lames du cardinal', None, 'Sans-Détour', '', ['Pierre Pevel'], '9782918000024', 2015, 25, '', goo=False, titre_bnf="Les lames du cardinal : l'écran", sujet='Jeux de rôle')
# un livre sans aucun indice de type
add('Mystère total', None, 'Éditions Inconnues', '', ['X. Y.'], '9782999000013', 2020, 15, '', goo=False)
# une autre série, pour vérifier qu'elle ne pollue pas
for t in range(1, 6): add('Frieren', t, 'Ki-oon', 'Ki-oon', ['Kanehito Yamada', 'Tsukasa Abe'], f'979103270{100 + t:04d}', 2021, 6.95, 'Comics & Graphic Novels')

def words_match(qw, text_words, prefix=False):
    return any(w == qw or (prefix and w.startswith(qw)) for w in text_words)

def bnf_xml(recs):
    out = []
    for b in recs:
        f = []
        f.append(f'<mxc:datafield tag="010"><mxc:subfield code="a">{b["ean"]}</mxc:subfield><mxc:subfield code="d">{str(b["prix"]).replace(".", ",")} EUR</mxc:subfield></mxc:datafield>')
        t = b['titre_bnf'] or b['serie']
        h = f'<mxc:subfield code="h">{b["tome"]}</mxc:subfield>' if b['tome'] and not b['titre_bnf'] else ''
        f.append(f'<mxc:datafield tag="200"><mxc:subfield code="a">{html.escape(t)}</mxc:subfield>{h}</mxc:datafield>')
        if b['pub_bnf']: f.append(f'<mxc:datafield tag="214"><mxc:subfield code="c">{html.escape(b["pub_bnf"])}</mxc:subfield><mxc:subfield code="d">{b["an"]}</mxc:subfield></mxc:datafield>')
        else: f.append(f'<mxc:datafield tag="214"><mxc:subfield code="d">{b["an"]}</mxc:subfield></mxc:datafield>')
        if b.get('sujet'): f.append(f'<mxc:datafield tag="608"><mxc:subfield code="a">{html.escape(b["sujet"])}</mxc:subfield></mxc:datafield>')
        for a in b['auteurs']:
            p, n = a.split(' ', 1); f.append(f'<mxc:datafield tag="700"><mxc:subfield code="a">{html.escape(n)}</mxc:subfield><mxc:subfield code="b">{html.escape(p)}</mxc:subfield></mxc:datafield>')
        out.append('<srw:record><srw:recordData><mxc:record xmlns:mxc="info:lc/xmlns/marcxchange-v2">' + ''.join(f) + '</mxc:record></srw:recordData></srw:record>')
    return '<srw:searchRetrieveResponse xmlns:srw="http://www.loc.gov/zing/srw/"><srw:records>' + ''.join(out) + '</srw:records></srw:searchRetrieveResponse>'

def bnf_search(cql):
    # « bib.title all "a b c*" or bib.author all "x y" » ; « bib.isbn all "978…" » ; filtres langue et date
    res = []
    fre = 'bib.language any "fre"' in cql
    m = re.search(r'bib\.publicationdate >= (\d+)', cql); since = int(m.group(1)) if m else 0
    for b in BOOKS:
        if not b['bnf'] or (fre and b['lang'] != 'fre') or b['an'] < since: continue
        ok = False
        for field, val in re.findall(r'bib\.(\w+) all "([^"]*)"', cql):
            ws = val.split()
            if field == 'isbn': ok |= b['ean'] == val.replace('-', ''); continue
            text = norm(b['titre_bnf'] or b['serie']).split() if field == 'title' else norm(' '.join(b['auteurs'])).split()
            ok |= bool(ws) and all(words_match(norm(w.rstrip('*')), text, w.endswith('*')) for w in ws if norm(w.rstrip('*')))
        if ok: res.append(b)
    return bnf_xml(res)

def google_vol(b):
    if b['serie'] == 'Leviathan' and b['tome'] == 2 and b['ean'].startswith('978249'): b = {**b, 'an': 1979}
    title = b['titre_g'] or (f"{b['serie']} - Tome {b['tome']}" if b['tome'] else b['serie'])
    v = {"volumeInfo": {"title": title, "authors": b['auteurs'], "publishedDate": str(b['an']), "industryIdentifiers": [{"type": "ISBN_13", "identifier": b['ean']}]}, "saleInfo": {"listPrice": {"amount": b['prix'], "currencyCode": "EUR"}}}
    if b['pub_g']: v['volumeInfo']['publisher'] = b['pub_g']
    if b['cat']: v['volumeInfo']['categories'] = [b['cat']]
    return v

def google_search(q):
    res = []
    for b in BOOKS:
        if not b['goo']: continue
        title = norm(b['titre_g'] or b['serie']).split(); every = title + norm(' '.join(b['auteurs']) + ' ' + b['pub_g']).split()
        if q.startswith('isbn:'): ok = b['ean'] == q[5:]
        else:
            ok = True
            for tok in q.split():
                if tok.startswith('subject:'): ok &= 'comics' in (b['cat'] or '').lower()
                elif tok.startswith('intitle:'): ok &= words_match(norm(tok[8:]), title)
                elif tok.startswith('intitle:"'): ok &= norm(tok) in ' '.join(title)
                else: ok &= all(words_match(w, every) for w in norm(tok).split())
        if ok: res.append(google_vol(b))
    return {"totalItems": len(res), "items": res} if res else {"totalItems": 0}

LOG = []
QUOTA = {'google': False, 'bnf_down': False, 'google_down': False}
def install(page, delay_bnf=0, delay_google=0):
    import time
    def g(route):
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(route.request.url).query)
        q = qs.get('q', [''])[0]; start = int(qs.get('startIndex', ['0'])[0]); LOG.append(('google', q))
        if delay_google: time.sleep(delay_google)
        if QUOTA['google_down']: route.abort(); return
        if QUOTA['google']: route.fulfill(status=429, body='{}', content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}); return
        body = google_search(q) if start == 0 else {"totalItems": 0}
        route.fulfill(status=200, body=json.dumps(body), content_type='application/json', headers={'Access-Control-Allow-Origin': '*'})
    def bn(route):
        qs = urllib.parse.parse_qs(urllib.parse.urlparse(route.request.url).query)
        q = qs.get('query', [''])[0]; start = int(qs.get('startRecord', ['1'])[0]); LOG.append(('bnf', q))
        if QUOTA['bnf_down']: route.abort(); return
        if delay_bnf: time.sleep(delay_bnf)
        route.fulfill(status=200, body=bnf_search(q) if start == 1 else bnf_xml([]), content_type='application/xml', headers={'Access-Control-Allow-Origin': '*'})
    page.route('https://www.googleapis.com/**', g)
    page.route('https://catalogue.bnf.fr/**', bn)
