import json, sys, collections
a = json.load(open(sys.argv[1])); b = json.load(open(sys.argv[2]))
n = 0; by = collections.Counter(); ex = []
for scr in a:
    if scr not in b: print('écran absent :', scr); continue
    for el, pa in a[scr].items():
        pb = b[scr].get(el)
        if pb is None: by['(élément absent) ' + scr] += 1; continue
        for k, v in pa.items():
            if pb.get(k) != v:
                n += 1; by[k] += 1
                if len(ex) < 25: ex.append(f'{scr} | {el[-90:]} | {k}: {v!r} -> {pb.get(k)!r}')
print('différences :', n)
for k, v in by.most_common(15): print(f'  {v:6d}  {k}')
for e in ex: print('  ', e)
