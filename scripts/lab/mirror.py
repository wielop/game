#!/usr/bin/env python3
"""Player seat against two computer seats of the same character, per variant."""
import glob, json, re, statistics as st, sys

for variant in sys.argv[2:]:
    weeks = sys.argv[1]
    ratios, places, rows = [], {'player': [], 'ai': []}, []
    for f in sorted(glob.glob(f'reports/eco13b/mirror-{variant}-{weeks}-*.json')):
        m = re.fullmatch(rf'mirror-{re.escape(variant)}-{weeks}-(\w+)-(\w+)-(\d+)\.json', f.split('/')[-1])
        if not m:
            continue
        rival, twin, seed = m.groups()
        by = {r['id']: r for r in json.load(open(f))['rows']}
        me, a, b = by['player'], by[rival], by[twin]
        ratio = me['wealth'] / ((a['wealth'] + b['wealth']) / 2) - 1
        spread = a['wealth'] / b['wealth'] - 1
        ratios.append(ratio)
        places['player'].append(me['place'])
        places['ai'] += [a['place'], b['place']]
        rows.append(f'  {rival:10} {seed}  gracz {me["wealth"]:>10,} ({me["place"]:>2})  AI {a["wealth"]:>10,} ({a["place"]:>2}) {b["wealth"]:>10,} ({b["place"]:>2})  gracz/AI {ratio:+.1%}  AI/AI {spread:+.1%}')
    if ratios:
        print(f'{variant}, {weeks} tyg., {len(ratios)} przebiegów')
        print('\n'.join(rows))
        ahead = sum(r > 0 for r in ratios)
        print(f'  gracz wobec bliźniaków: mediana {st.median(ratios):+.1%}, średnia {st.mean(ratios):+.1%}, przed nimi w {ahead} z {len(ratios)}; '
              f'średnie miejsce gracz {st.mean(places["player"]):.1f}, AI {st.mean(places["ai"]):.1f}')
