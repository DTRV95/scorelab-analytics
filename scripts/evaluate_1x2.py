"""Chronological recalibration evaluation of cached reconstructed forecasts.

Usage: python scripts/evaluate_1x2.py diagnostics.csv OUTPUT_DIR
The current production model was fitted after some reconstructed fixtures;
validation folds therefore diagnose calibration conditional on that fixed
model, not forecasts which could actually have been published on those dates.
"""
from pathlib import Path
import csv, json, sys
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from audit_1x2 import fit, metrics, metrics_fast, scalar_metrics

source=Path(sys.argv[1]);out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
with source.open(encoding='utf-8',newline='') as f: rows=list(csv.DictReader(f))
y=np.array([int(r['outcome']) for r in rows]);dates=np.array([r['date'] for r in rows]);leagues=np.array([r['league'] for r in rows])
names=('poisson','dixon_coles','simulation','current','shrink3','shrink12','market')
probs={k:np.array([[float(r[f'{k}_{side}']) for side in ('home','draw','away')] for r in rows]) for k in names}
calibrators=('logistic','temp','dirichlet','hierarchical')
folds=[('validation_2025_26',dates<='2025-06-30',(dates>'2025-06-30')&(dates<='2026-06-30')),('validation_2026_27',dates<='2026-06-30',(dates>'2026-06-30')&(dates<='2026-12-04')),('final_test',dates<='2026-12-04',dates>'2026-12-04')]
report={'metadata':{'count':len(rows),'iterations_per_match':128,'source':'football-data.co.uk','data_cutoff_convention':'Exclude fixture date and preceding calendar day','test_after':'2026-12-04','warning':'The fixed model parameters were developed through 2026-12-04; earlier folds are retrospective conditional diagnostics, not historically deployable out-of-sample results. The final test is independent only if the documented tuning cutoff is complete.','models':'Calibrators trained only on prior rows; fixed 2026 model parameters and conservative reconstruction. Odds are B365 1X2 prices normalized by their overround; timestamp not independently verified.'},'folds':{},'by_league':{},'bands':{},'bootstrap':{}}
final_predictions={}
for label,train,test in folds:
    report['folds'][label]={'train_n':int(train.sum()),'test_n':int(test.sum()),'models':{}}
    base=probs['simulation']; predictions={name:p[test] for name,p in probs.items()}
    for kind in calibrators:predictions[kind]=fit(kind,base[train],y[train],leagues[train])(base[test],leagues[test])
    for name,p in predictions.items():
        valid=np.all(np.isfinite(p),axis=1)
        if valid.any():report['folds'][label]['models'][name]=metrics(p[valid],y[test][valid])
    if label=='final_test':final_predictions=predictions; final_y=y[test];final_dates=dates[test];final_leagues=leagues[test]
current=final_predictions['current']
for league in sorted(set(final_leagues)):
    mask=final_leagues==league;report['by_league'][league]=metrics(current[mask],final_y[mask])
fig,axes=plt.subplots(1,2,figsize=(10,4.5))
for ax,(name,j) in zip(axes,[('1X',2),('2X',0)]):
    q=1-current[:,j];actual=final_y!=j;xs=[];ys=[];counts=[];report['bands'][name]=[]
    for lo,hi in [(0.5,0.6),(0.6,0.7),(0.7,0.8),(0.8,0.9),(0.9,1.00001)]:
        m=(q>=lo)&(q<hi);n=int(m.sum());
        report['bands'][name].append({'band':f'{lo:.0%}-{min(hi,1):.0%}','n':n,'predicted':float(q[m].mean()) if n else None,'observed':float(actual[m].mean()) if n else None})
        if n: xs.append(q[m].mean());ys.append(actual[m].mean());counts.append(n)
    ax.plot([.5,1],[.5,1],linestyle='--',color='gray');ax.scatter(xs,ys,color='#2563eb')
    for x,z,n in zip(xs,ys,counts):ax.annotate(f'n={n}',(x,z),xytext=(4,-12 if z > .95 else 4),textcoords='offset points',fontsize=8)
    ax.set(title=f'{name}: teste apos 04/12/2026',xlabel='Probabilidade prevista',ylabel='Frequencia observada',xlim=(.5,1),ylim=(0,1));ax.grid(alpha=.2)
fig.tight_layout();fig.savefig(out/'reliability-final.png',dpi=180);plt.close(fig)
rng=np.random.default_rng(8541);unique=np.unique(final_dates);clusters=[np.where(final_dates==d)[0] for d in unique]; samples=[];diagnostics={'1X':[],'2X':[]};paired={name:[] for name in ('simulation','temp','dirichlet','logistic','hierarchical','shrink3','shrink12')}
if len(clusters)>1:
    for _ in range(1000):
        ix=np.concatenate([clusters[i] for i in rng.integers(len(clusters),size=len(clusters))]); ref=metrics_fast(current[ix],final_y[ix]);samples.append(ref)
        for name,j in [('1X',2),('2X',0)]:
            v=scalar_metrics(1-current[ix,j],final_y[ix]!=j)
            if np.isfinite(v['slope']) and np.isfinite(v['intercept']): diagnostics[name].append(v)
        for name in paired: paired[name].append(metrics_fast(final_predictions[name][ix],final_y[ix])['brier_1x2']-ref['brier_1x2'])
    report['bootstrap']['current_ci95']={k:[float(np.quantile([r[k] for r in samples],.025)),float(np.quantile([r[k] for r in samples],.975))] for k in samples[0]}
    report['bootstrap']['binary_calibration_ci95']={name:{k:[float(np.quantile([r[k] for r in vals],.025)),float(np.quantile([r[k] for r in vals],.975))] for k in ('ece_10','intercept','slope')} for name,vals in diagnostics.items() if vals}
    report['bootstrap']['delta_brier_1x2_vs_current_ci95']={k:[float(np.quantile(v,.025)),float(np.quantile(v,.975))] for k,v in paired.items()}
(out/'walk_forward.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf-8')
print('folds:',[(k,v['train_n'],v['test_n']) for k,v in report['folds'].items()])
for name,m in report['folds']['final_test']['models'].items():print(name,m['n'],round(m['brier_1x2'],5),round(m['log_loss_1x2'],5),round(m['rps'],5))
print('delta confidence intervals:',report['bootstrap'].get('delta_brier_1x2_vs_current_ci95'))
