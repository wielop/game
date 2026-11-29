"""CAPITAL WARS v0.1: deterministic physical supply-chain stress test.
Not the financial engine or playable game. No external dependencies.
Units: abstract goods per week. Prices: indicative quotes in thousands of dollars.
"""
from math import exp
import csv
from pathlib import Path

SECTORS = ('energy','ore','logistics','steel','food','construction')
CAP = dict(energy=140, ore=34, logistics=67, steel=33, food=60, construction=24)
BASE = dict(energy=1, ore=2.4, logistics=1.8, steel=6.5, food=2.5, construction=12)

def plan(food=52, construction=19, steel_export=8):
    steel = construction + steel_export
    ore = steel
    logistics = 8 + .5*steel + .3*food + construction
    energy = 20 + ore + .3*logistics + steel + .4*food + .5*construction
    return dict(energy=energy, ore=ore, logistics=logistics, steel=steel, food=food, construction=construction)

def allocate(available, requests, priority=None):
    requests = dict(requests)
    out = {k:0. for k in requests}
    if priority is not None:
        out[priority] = min(available, requests.pop(priority))
        available -= out[priority]
    total = sum(requests.values())
    ratio = min(1., available/total) if total else 1.
    out.update({k:v*ratio for k,v in requests.items()})
    return out

def physical(cap, demand):
    d = demand
    energy = min(d['energy'],cap['energy'])
    e = allocate(energy, {'households':20,'ore':d['ore'],'logistics':.3*d['logistics'],'steel':d['steel'],'food':.4*d['food'],'construction':.5*d['construction']}, 'households')
    ore = min(d['ore'],cap['ore'],e['ore'])
    logistics = min(d['logistics'],cap['logistics'],e['logistics']/.3)
    l = allocate(logistics, {'households':8,'steel':.5*d['steel'],'food':.3*d['food'],'construction':d['construction']}, 'households')
    steel = min(d['steel'],cap['steel'],ore,e['steel'],l['steel']/.5)
    food = min(d['food'],cap['food'],e['food']/.4,l['food']/.3)
    # Domestic construction and external steel buyers share output proportionally.
    s = allocate(steel,{'construction':d['construction'],'export':d['steel']-d['construction']})
    construction = min(d['construction'],cap['construction'],s['construction'],e['construction']/.5,l['construction'])
    q = dict(energy=energy,ore=ore,logistics=logistics,steel=steel,food=food,construction=construction)
    assert all(0 <= q[k] <= min(cap[k],d[k])+1e-8 for k in SECTORS)
    assert abs(sum(e.values())-energy)<1e-8 and abs(sum(l.values())-logistics)<1e-8
    assert abs(sum(s.values())-steel)<1e-8
    return q

def quotes(previous, desired, actual):
    # Scarcity increases quotes, while a return to equilibrium pulls them back toward base.
    # This is an indicative pricing rule, NOT transaction clearing.
    out={}
    for k in SECTORS:
        pressure = min(2., max(0., desired[k]/max(actual[k], .01)-1))
        target = BASE[k]*exp(.7*pressure)
        out[k]=max(previous[k]*.8,min(previous[k]*1.3,previous[k]+.55*(target-previous[k])))
    return out

def run(shock=True):
    previous=BASE.copy(); rows=[]
    for t in range(1,13):
        cap=CAP.copy()
        if shock and 4<=t<=6: cap['energy']-=45 # 60% outage of 75-unit plant
        d=plan(); q=physical(cap,d); p=quotes(previous,d,q); previous=p
        rows.append({'week':t,**{f'{k}_output':round(q[k],4) for k in SECTORS},**{f'{k}_quote':round(p[k],4) for k in SECTORS}})
    return rows

def main():
    normal=run(False); crisis=run(True)
    assert normal==run(False) and crisis==run(True)
    assert all(abs(normal[0][f'{k}_output']-plan()[k])<1e-4 for k in SECTORS)
    assert crisis[3]['steel_output']<normal[3]['steel_output']
    assert crisis[5]['energy_quote']>normal[5]['energy_quote']
    assert crisis[6]['construction_output']==normal[6]['construction_output']
    assert abs(crisis[-1]['energy_quote']-BASE['energy'])<.02
    assert all(physical({k:0 for k in SECTORS},plan())[k]==0 for k in SECTORS)
    with Path(__file__).with_name('stress_test_results.csv').open('w',newline='',encoding='utf-8') as f:
        writer=csv.DictWriter(f,fieldnames=['scenario',*normal[0]])
        writer.writeheader()
        for name,rows in [('baseline',normal),('energy_shock',crisis)]:
            writer.writerows({'scenario':name,**row} for row in rows)
    for i in [0,3,5,6,11]: print(crisis[i])
    print('7 checks passed (physical model only).')
if __name__=='__main__': main()
