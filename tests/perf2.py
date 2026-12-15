import threading, http.server, functools, os, collections, sys
from playwright.sync_api import sync_playwright
os.chdir('/home/claude/test/site')
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8791), functools.partial(http.server.SimpleHTTPRequestHandler, directory='.'))
srv.RequestHandlerClass.log_message = lambda *a: None
threading.Thread(target=srv.serve_forever, daemon=True).start()
SEED = """() => { const db=window.__db; const now=Date.now();
  const mots=['Dragon','Ball','Naruto','Carnets','Apothicaire','Frieren','Spy','Family','Chainsaw','Man','One','Piece','Blue','Lock','Kaiju','Dandadan','Sakamoto','Days','Jujutsu','Kaisen'];
  for (let s=0;s<300;s++){ const name=mots[s%20]+' '+mots[(s*7)%20]+' '+s; const sl=name.toLowerCase().replace(/ /g,'-');
    for (let t=1;t<=10;t++) db.set(`collections/id1/items/i${s}_${t}`, {serie:name, tome:t, version: t==3?'Collector':'Normale', prix:7.2, ean:'', auteur:'Auteur '+(s%40), editeur:'Éditeur '+(s%12), type:['Manga','BD','Comics'][s%3], titre:'', notes:'', lu: t<4, ajout: now - s*3600e3});
    db.set(`collections/id1/catalogue/${sl}`, {serie:name, tomes:[...Array(14)].map((_,i)=>({t:i+1, ean:'', titre:'', prix:7.2, couv:'', autres:[], sortie: i==13?'2027-03-01':'2020'})), maj: now}); }
  window.__fire(); }"""
def cpu(pg, cdp, js, wait):
    cdp.send('Profiler.start')
    pg.evaluate(js); pg.wait_for_timeout(wait)
    prof = cdp.send('Profiler.stop')['profile']
    nodes = {n['id']: n for n in prof['nodes']}; t = collections.Counter()
    for sid, d in zip(prof['samples'], prof['timeDeltas']): t[nodes[sid]['callFrame']['functionName'] or '(anonyme)'] += d
    busy = sum(v for k, v in t.items() if k not in ('(idle)', '(program)'))
    return round(busy / 1000), t
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1100, 'height': 900})
    pg.route('https://**', lambda r: r.abort())
    pg.goto('http://127.0.0.1:8791/index.html'); pg.wait_for_timeout(300)
    pg.click('#login-btn'); pg.wait_for_timeout(200); pg.click('#setup-btn'); pg.wait_for_timeout(300)
    pg.evaluate(SEED); pg.wait_for_timeout(2500)
    cdp = pg.context.new_cdp_session(pg); cdp.send('Profiler.enable'); cdp.send('Profiler.setSamplingInterval', {'interval': 200})
    res = {}
    res['ouvrir la liste'] = cpu(pg, cdp, "location.hash='series'", 800)
    res['4 frappes (naru) - rythme rapide'] = cpu(pg, cdp, "(async()=>{const q=document.querySelector('#q'); for (const v of ['n','na','nar','naru']) { q.value=v; q.dispatchEvent(new Event('input')); await new Promise(r=>setTimeout(r,60)); }})()", 900)
    res['1 frappe avec faute (dragn bal)'] = cpu(pg, cdp, "(()=>{const q=document.querySelector('#q'); q.value='dragn bal'; q.dispatchEvent(new Event('input'));})()", 700)
    pg.evaluate("(()=>{const q=document.querySelector('#q'); q.value=''; q.dispatchEvent(new Event('input'));})()"); pg.wait_for_timeout(500)
    res['page accueil'] = cpu(pg, cdp, "history.pushState(null,'',location.pathname); dispatchEvent(new HashChangeEvent('hashchange'))", 700)
    res['statistiques'] = cpu(pg, cdp, "location.hash='stats'", 700)
    res['à acheter'] = cpu(pg, cdp, "location.hash='achats'", 700)
    res['page d une série'] = cpu(pg, cdp, "location.hash='serie-dragon-dragon-0'", 700)
    res['nouvel instantané (1 livre modifié)'] = cpu(pg, cdp, "(()=>{const d=window.__db.get('collections/id1/items/i5_2'); window.__db.set('collections/id1/items/i5_2',{...d,lu:true}); window.__fire();})()", 900)
    for k, (ms, t) in res.items():
        print(f'{k:40s} {ms:5d} ms   ' + ', '.join(f'{n} {v//1000}' for n, v in t.most_common(6) if n not in ('(idle)', '(program)'))[:110])
    b.close()
