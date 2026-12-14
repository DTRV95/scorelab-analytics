"""Summarize sequential 1X2 transformation effects on held-out fixtures."""
import csv, json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'backend'))
import model

with Path(sys.argv[1]).open(encoding='utf-8',newline='') as f: rows=[r for r in csv.DictReader(f) if r['date']>'2026-12-04']
names=['raw_rates','shrunk_rates','strength_clamps','total_and_lambda','dixon_coles','simulation','global_curve','market_offsets']
stages={k:[] for k in names}
def distribution(lh,la,rho=0):
    arr=model._market_probs_vector(model._score_matrices_vector(np.array([max(lh,1e-10)]),np.array([max(la,1e-10)]),rho))
    return np.array([arr[k][0] for k in ('Casa','Empate','Fora')])
def curve(p,offsets):
    values=np.array([model.calibrate(float(x),name if offsets else None) for x,name in zip(p,['Casa','Empate','Fora'])]);return values/values.sum()
for row in rows:
    h=float(row['league_home_goals_avg']);a=float(row['league_away_goals_avg'])
    rates=[float(row['pre_shrink_'+k+'_rate']) if row['pre_shrink_'+k+'_rate'] else fallback for k,fallback in [('home_attack',h),('home_defense',a),('away_attack',a),('away_defense',h)]]
    post=[float(row[k]) for k in ('home_attack_rate','home_defense_concede_rate','away_attack_rate','away_defense_concede_rate')]
    stages['raw_rates'].append(distribution(rates[0]*rates[3]/h,rates[2]*rates[1]/a))
    stages['shrunk_rates'].append(distribution(post[0]*post[3]/h,post[2]*post[1]/a))
    stages['strength_clamps'].append(distribution(float(row['raw_lambda_home']),float(row['raw_lambda_away'])))
    for key,prefix in [('total_and_lambda','poisson'),('dixon_coles','dixon_coles'),('simulation','simulation'),('market_offsets','current')]:stages[key].append(np.array([float(row[prefix+'_'+x]) for x in ('home','draw','away')]))
    stages['global_curve'].append(curve(stages['simulation'][-1],False))
result={'n':len(rows),'note':'Sequential, descriptive changes in reconstructed held-out games. Raw rates use an 11-by-11 truncated Poisson grid; production shrinks and clamps them first. Absolute changes are not causal evidence of accuracy.'}
for name,previous in zip(names[1:],names):
    p=np.asarray(stages[previous]);q=np.asarray(stages[name]);delta=q-p
    result[name]={'mean_abs_pp':{'1':float(np.mean(abs(delta[:,0]))*100),'X':float(np.mean(abs(delta[:,1]))*100),'2':float(np.mean(abs(delta[:,2]))*100),'1X':float(np.mean(abs(delta[:,0]+delta[:,1]))*100),'2X':float(np.mean(abs(delta[:,1]+delta[:,2]))*100)},'mean_signed_pp':{'1X':float(np.mean(delta[:,0]+delta[:,1])*100),'2X':float(np.mean(delta[:,1]+delta[:,2])*100)}}
Path(sys.argv[2]).write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(result,ensure_ascii=False))
