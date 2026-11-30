#!/usr/bin/env python3
"""Table of flows.ts reports: one column per variant (mean over its seeds)."""
import glob, json, re, sys, statistics as st

weeks = sys.argv[1]
variants = sys.argv[2:]
rows = {}
for v in variants:
    files = [f for f in glob.glob(f'reports/eco13b/*-{weeks}-*.json') if re.fullmatch(re.escape(v) + rf'-{weeks}-\d+\.json', f.split('/')[-1])]
    data = [json.load(open(f)) for f in files]
    if not data:
        continue
    mean = lambda get: st.mean(get(r) for r in data)
    last = lambda r: r['marks'][weeks]
    col = {'seeds': len(data)}
    for k in data[0]['macro']:
        col[k] = mean(lambda r: r['macro'][k] or 0)
    for k in ['gospodarstwa', 'spolki', 'inwestorzy', 'animator', 'fundusz', 'zagranica']:
        col[f'cash {k} M'] = mean(lambda r: last(r)['cash'].get(k, 0) / 1e6)
    for k in ['animator', 'fundusz', 'zagranica', 'inwestorzy']:
        col[f'own {k} %'] = mean(lambda r: 100 * last(r)['ownership'].get(k, 0))
    for k in ['arrears', 'losing', 'companies', 'medianWealth', 'richest', 'topCashShare']:
        col[f'end {k}'] = mean(lambda r: last(r)[k])
    def flow(r, src, dst, reason=None):
        return sum(a for key, a in r['flows'].items() if (m := re.fullmatch(r'(\w+)>(\w+):(\w+)', key)) and (src in ('*', m[1])) and (dst in ('*', m[2])) and (reason is None or m[3] == reason)) / 1000
    col['exports k'] = mean(lambda r: flow(r, 'zagranica', 'spolki', 'goods'))
    col['to abroad k'] = mean(lambda r: flow(r, '*', 'zagranica'))
    col['capital income k'] = mean(lambda r: flow(r, 'fundusz', 'gospodarstwa', 'distribution'))
    col['returned k'] = mean(lambda r: flow(r, 'fundusz', 'gospodarstwa', 'redemption'))
    col['c.imports k'] = mean(lambda r: flow(r, 'gospodarstwa', 'zagranica', 'consumerImports'))
    col['dividends k'] = mean(lambda r: flow(r, 'spolki', '*', 'dividend'))
    rows[v] = col
keys = list(dict.fromkeys(k for c in rows.values() for k in c))
names = list(rows)
width = max(map(len, keys)) + 1
cell = max(max(map(len, names)), 9) + 1
print(' ' * width + ''.join(n[-cell + 1:].rjust(cell) for n in names))
for k in keys:
    def show(x):
        if x is None: return '-'
        return f'{x:,.0f}' if abs(x) >= 1000 else f'{x:.2f}' if abs(x) < 10 else f'{x:.1f}'
    print(k.ljust(width) + ''.join(show(rows[n].get(k)).rjust(cell) for n in names))
