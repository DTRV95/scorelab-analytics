"""Reconstruct historical forecasts from football-data.co.uk CSVs.

Usage: python scripts/audit_1x2.py DATA_DIR OUTPUT_DIR
CSV inputs are not bundled. Historical pre-match CSV stats exclude the target
and preceding calendar day because publication/kickoff times are uncertain.
Model constants are held at their 2026-12-04 values: earlier scores are NOT a
historically deployable walk-forward backtest of those constants.
"""
from __future__ import annotations
import csv, json, sys, hashlib
from bisect import bisect_left
from pathlib import Path
from datetime import datetime, timedelta
from types import SimpleNamespace
from collections import defaultdict
import numpy as np
from scipy.optimize import minimize
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
import model

LEAGUES = {'P1':'Liga Portugal','E0':'Premier League','E1':'Championship','SP1':'La Liga','I1':'Serie A','D1':'Bundesliga','F1':'Ligue 1','N1':'Eredivisie'}
N = 128 # approximate integration; production uses 10,000
TEST_AFTER = '2026-12-04'
TRAIN_UNTIL = '2025-06-30'
BINS = [(0.5,0.6),(0.6,0.7),(0.7,0.8),(0.8,0.9),(0.9,1.00001)]

def date_of(value):
    for fmt in ('%d/%m/%Y','%d/%m/%y'):
        try: return datetime.strptime(value,fmt).date()
        except (ValueError,TypeError): pass
    return None

def number(v):
    try:
        x=float(v)
        return x if np.isfinite(x) else None
    except (ValueError,TypeError): return None

def side(rows, team, home):
    selected = [r for r in rows if r['HomeTeam' if home else 'AwayTeam']==team]
    score = [('FTHG','FTAG') if home else ('FTAG','FTHG')][0]
    shot = [('HST','AST') if home else ('AST','HST')][0]
    sr = [r for r in selected if number(r.get(shot[0])) is not None and number(r.get(shot[1])) is not None]
    return selected, score, sr, shot

def build_input(rows, game):
    h,hg,hs,hsh = side(rows,game['HomeTeam'],True)
    a,ag,ats,ash = side(rows,game['AwayTeam'],False)
    if not h and not a: return None
    d={}
    for name,items,cols in [('casa',h,hg),('fora',a,ag)]:
        recent=items[-5:]
        d[f'jogos_{name}']=len(items); d[f'jogos_{name}_rec']=len(recent)
        for label,col in [('marcados',cols[0]),('sofridos',cols[1])]:
            d[f'golos_{label}_{name}']=sum(int(r[col]) for r in items)
            d[f'golos_{label}_{name}_rec']=sum(int(r[col]) for r in recent)
    if len(rows)>=20:
        d['league_home_goals_avg']=round(np.mean([int(r['FTHG']) for r in rows]),2)
        d['league_away_goals_avg']=round(np.mean([int(r['FTAG']) for r in rows]),2)
    if hs and ats:
        for name,items,cols in [('casa',hs,hsh),('fora',ats,ash)]:
            recent=items[-5:]
            d[f'jogos_remates_{name}']=len(items); d[f'jogos_remates_{name}_rec']=len(recent)
            for label,col in [('remates',cols[0]),('remates_sofridos',cols[1])]:
                d[f'{label}_{name}']=sum(int(float(r[col])) for r in items)
                d[f'{label}_{name}_rec']=sum(int(float(r[col])) for r in recent)
        shotrows=[r for r in rows if number(r.get('HST')) is not None and number(r.get('AST')) is not None]
        if len(shotrows)>=30:
            d['league_home_shots_avg']=round(np.mean([float(r['HST']) for r in shotrows]),3)
            d['league_away_shots_avg']=round(np.mean([float(r['AST']) for r in shotrows]),3)
    return SimpleNamespace(**d)

def probs(lh,la,rho):
    m=model._score_matrices_vector(np.asarray(lh),np.asarray(la),rho)
    q=model._market_probs_vector(m)
    return np.array([np.mean(q[k]) for k in ('Casa','Empate','Fora')])

def calibrate(p):
    raw={name:(float(v),float(v),float(v)) for name,v in zip(('Casa','Empate','Fora'),p)}
    c=model.calibrate_distributions(raw)
    return np.array([c[k][0] for k in ('Casa','Empate','Fora')])

def stable_seed(key): return int.from_bytes(hashlib.sha256(key.encode()).digest()[:4],'big')
def simulate(data,key,shrink=6):
    data.shrinkage_matches=shrink
    strengths=model.get_attack_defense_strengths(data)
    ctx=model.get_league_context(data)
    rawh=ctx.home_goals_avg*strengths['home_attack_strength']*strengths['away_defense_weakness']
    rawa=ctx.away_goals_avg*strengths['away_attack_strength']*strengths['home_defense_weakness']
    lh,la=model.estimate_lambdas(data)
    pois=probs([lh],[la],0)
    dc=probs([lh],[la],ctx.rho)
    sh=model.clamp(0.28/np.sqrt((model.effective_sample(data.jogos_casa,data.jogos_casa_rec)+model.effective_sample(data.jogos_fora,data.jogos_fora_rec))/2),0.03,0.16)
    sa=model.clamp(0.30/np.sqrt((model.effective_sample(data.jogos_casa,data.jogos_casa_rec)+model.effective_sample(data.jogos_fora,data.jogos_fora_rec))/2),0.03,0.16)
    rng=np.random.default_rng(stable_seed(key))
    ph=np.clip(rng.normal(lh,sh,N),0.05,4.5); pa=np.clip(rng.normal(la,sa,N),0.05,4.0)
    mc=probs(ph,pa,ctx.rho)
    return strengths, (rawh,rawa,lh,la), pois,dc,mc,calibrate(mc)

def softmax(x):
    x=x-x.max(axis=1,keepdims=True); e=np.exp(x);return e/e.sum(axis=1,keepdims=True)
def fit(kind,p,y,league):
    z=np.log(np.clip(p,1e-8,1)); n=len(y); target=np.eye(3)[y]
    uniq=sorted(set(league)); lookup={s:i for i,s in enumerate(uniq)}
    indexes=np.array([lookup[s] for s in league])
    if kind=='temp':
        def objective(x):
            pp=softmax(z*np.exp(x[0]));return -np.log(np.clip(pp[np.arange(n),y],1e-12,1)).mean()
        opt=minimize(objective,[0.],method='L-BFGS-B',bounds=[(-2,2)])
        return lambda p,l: softmax(np.log(np.clip(p,1e-8,1))*np.exp(opt.x[0]))
    if kind=='logistic':
        # One-vs-rest logistic, then normalize; fit as one proper multiclass loss.
        logit=np.log(np.clip(p,1e-8,1-1e-8)/np.clip(1-p,1e-8,1))
        def apply(p,x):
            t=np.log(np.clip(p,1e-8,1-1e-8)/np.clip(1-p,1e-8,1));v=np.clip(t*x[:3]+x[3:],-30,30); q=1/(1+np.exp(-v)); return q/q.sum(axis=1,keepdims=True)
        def objective(x):
            pp=apply(p,x);return -np.log(np.clip(pp[np.arange(n),y],1e-12,1)).mean()+.002*np.sum((x[:3]-1)**2)+.002*np.sum(x[3:]**2)
        opt=minimize(objective,[1,1,1,0,0,0],method='L-BFGS-B');return lambda p,l: apply(p,opt.x)
    if kind=='dirichlet':
        def apply(p,x):return softmax(np.log(np.clip(p,1e-8,1)) @ x[:9].reshape(3,3)+x[9:12])
        def objective(x):
            pp=apply(p,x);return -np.log(np.clip(pp[np.arange(n),y],1e-12,1)).mean()+.002*np.sum((x[:9].reshape(3,3)-np.eye(3))**2)+.002*np.sum(x[9:]**2)
        opt=minimize(objective,np.r_[np.eye(3).ravel(),np.zeros(3)],method='L-BFGS-B');return lambda p,l:apply(p,opt.x)
    def apply(p,idx,x):return softmax(np.log(np.clip(p,1e-8,1))+x[:3]+x[3:].reshape(-1,3)[idx])
    def objective(x):
        pp=apply(p,indexes,x);return -np.log(np.clip(pp[np.arange(n),y],1e-12,1)).mean()+.02*np.sum(x[3:]**2)
    opt=minimize(objective,np.zeros(3+3*len(uniq)),method='L-BFGS-B')
    def predict(p,l):
        z=np.log(np.clip(p,1e-8,1))+opt.x[:3]
        offsets=opt.x[3:].reshape(-1,3)
        for i,k in enumerate(l):
            if k in lookup:z[i]+=offsets[lookup[k]]
        return softmax(z)
    return predict

def scalar_metrics(q,y):
    q=np.clip(q,1e-8,1-1e-8);y=np.asarray(y,dtype=float)
    brier=np.mean((q-y)**2); loss=-np.mean(y*np.log(q)+(1-y)*np.log(1-q))
    ece=sum(np.mean((q>=lo)&(q<hi))*abs(np.mean(q[(q>=lo)&(q<hi)])-np.mean(y[(q>=lo)&(q<hi)])) for lo,hi in [(i/10,(i+1)/10) for i in range(10)] if np.any((q>=lo)&(q<hi)))
    zz=np.log(q/(1-q))
    def obj(x):
        z=np.clip(x[0]+x[1]*zz,-35,35);return np.mean(np.logaddexp(0,z)-y*z)+1e-6*np.sum(np.asarray(x)**2)
    fitv=minimize(obj,[0,1],method='BFGS').x if len(np.unique(y))>1 else [np.nan,np.nan]
    return {'n':len(y),'brier':float(brier),'log_loss':float(loss),'ece_10':float(ece),'intercept':float(fitv[0]),'slope':float(fitv[1])}

def metrics(p,y):
    yy=np.eye(3)[y]; q=np.clip(p,1e-8,1)
    r={'n':len(y),'brier_1x2':float(np.mean(np.sum((p-yy)**2,axis=1))),'log_loss_1x2':float(-np.log(q[np.arange(len(y)),y]).mean()),'rps':float(np.mean(np.sum((np.cumsum(p,axis=1)[:,:2]-np.cumsum(yy,axis=1)[:,:2])**2,axis=1)/2))}
    for k,j in [('1X',2),('2X',0)]:r[k]=scalar_metrics(1-p[:,j],y!=j)
    r['classes']={name:scalar_metrics(p[:,j],y==j) for j,name in enumerate(('Casa','Empate','Fora'))}
    return r

def main():
    data_dir,out=map(Path,sys.argv[1:3]);out.mkdir(parents=True,exist_ok=True)
    records=[]; csv_files=sorted(path for path in data_dir.glob('*.csv') if path.name[:4] in ('2425', '2526', '2627'))
    for path in csv_files:
        league=LEAGUES.get(path.stem.split('-')[-1]);
        if not league: continue
        with path.open(encoding='latin-1',newline='') as f: rows=list(csv.DictReader(f))
        rows=[r for r in rows if r.get('FTR') in ('H','D','A') and date_of(r.get('Date')) and number(r.get('FTHG')) is not None and number(r.get('FTAG')) is not None]
        rows.sort(key=lambda r:date_of(r['Date']))
        dates_in_season=[date_of(r['Date']) for r in rows]
        for game,day in zip(rows,dates_in_season):
            prior=rows[:bisect_left(dates_in_season,day-timedelta(days=1))]
            d=build_input(prior,game)
            if d is None:continue
            key=path.stem+game['Date']+game['HomeTeam']+game['AwayTeam']
            strength,lamb,pois,dc,mc,current=simulate(d,key)
            _,_,_,_,_,s3=simulate(d,key,3)
            _,_,_,_,_,s12=simulate(d,key,12)
            odds=np.array([number(game.get(k)) or np.nan for k in ('B365H','B365D','B365A')])
            market=(1/odds)/np.sum(1/odds) if np.all(np.isfinite(odds)) and np.all(odds>1) else np.array([np.nan]*3)
            item={'date':day.isoformat(),'league':league,'season':path.stem.split('-')[0],'home':game['HomeTeam'],'away':game['AwayTeam'],'outcome':{'H':0,'D':1,'A':2}[game['FTR']],'score':f"{game['FTHG']}-{game['FTAG']}",'home_games':d.jogos_casa,'away_games':d.jogos_fora,'shot_home_games':getattr(d,'jogos_remates_casa',0),'shot_away_games':getattr(d,'jogos_remates_fora',0),'raw_lambda_home':lamb[0],'raw_lambda_away':lamb[1],'lambda_home':lamb[2],'lambda_away':lamb[3]}
            item.update({k:float(v) for k,v in strength.items()})
            item.update({f'input_{k}':v for k,v in vars(d).items() if k != 'shrinkage_matches'})
            item['input_shrinkage_matches'] = 6.0
            for k,post,prior,n in (
                ('home_attack','home_attack_rate','league_home_goals_avg',d.jogos_casa),
                ('home_defense','home_defense_concede_rate','league_away_goals_avg',d.jogos_casa),
                ('away_attack','away_attack_rate','league_away_goals_avg',d.jogos_fora),
                ('away_defense','away_defense_concede_rate','league_home_goals_avg',d.jogos_fora)):
                item[f'pre_shrink_{k}_rate']=(strength[post]*(n+6)-strength[prior]*6)/n if n else None

            for name,values in [('poisson',pois),('dixon_coles',dc),('simulation',mc),('current',current),('shrink3',s3),('shrink12',s12),('market',market)]:
                for side_,v in zip(('home','draw','away'),values):item[f'{name}_{side_}']=float(v)
            records.append(item)
        print(path.name,len(rows),flush=True)
    records.sort(key=lambda r:r['date'])
    with (out/'forecast_diagnostics.csv').open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(dict.fromkeys(k for row in records for k in row)));w.writeheader();w.writerows(records)
    y=np.array([r['outcome'] for r in records]); leagues=np.array([r['league'] for r in records]); dates=np.array([r['date'] for r in records]);
    vec=lambda k:np.array([[r[f'{k}_{side}'] for side in ('home','draw','away')] for r in records])
    train=dates<=TRAIN_UNTIL; val=(dates>TRAIN_UNTIL)&(dates<=TEST_AFTER);test=dates>TEST_AFTER
    probs_all={k:vec(k) for k in ('poisson','dixon_coles','simulation','current','shrink3','shrink12','market')}
    for kind in ('logistic','temp','dirichlet','hierarchical'):
        cal=fit(kind,probs_all['simulation'][train],y[train],leagues[train]);probs_all[kind]=cal(probs_all['simulation'],leagues)
    results={'metadata':{'csv_files':len(csv_files),'reconstructed':len(records),'train':int(train.sum()),'validation':int(val.sum()),'test':int(test.sum()),'training_end':TRAIN_UNTIL,'test_after':TEST_AFTER,'iterations':N,'caveat':'Fixed 2026 model parameters include information later than training/validation fixtures; those periods are conditional diagnostics, not historically deployable out-of-sample estimates. The final test is after the documented 2026-12-04 tuning, subject to provenance of coefficients.'},'validation':{},'final_test':{},'by_league':{},'bands':{}}
    for split,mask in [('validation',val),('final_test',test)]:
        for name,p in probs_all.items():
            m=mask & np.all(np.isfinite(p),axis=1)
            if m.any(): results[split][name]=metrics(p[m],y[m])
    p=probs_all['current'];
    for league in sorted(set(leagues[test])):
        mask=test&(leagues==league)
        results['by_league'][league]=metrics(p[mask],y[mask])
    for name,j in [('1X',2),('2X',0)]:
        q=1-p[:,j];actual=y!=j
        results['bands'][name]=[]
        for lo,hi in BINS:
            m=test&(q>=lo)&(q<hi)
            results['bands'][name].append({'band':f'{lo:.0%}–{min(hi,1):.0%}','n':int(m.sum()),'predicted':float(q[m].mean()) if m.any() else None,'observed':float(actual[m].mean()) if m.any() else None})
    # Matchday cluster bootstrap protects against treating same-day fixtures as independent.
    rng=np.random.default_rng(8541);days=np.unique(dates[test]);idx=[np.where(test&(dates==d))[0] for d in days];samples=[]
    if len(idx)>1:
        for _ in range(1000):
            take=np.concatenate([idx[i] for i in rng.integers(len(idx),size=len(idx))]); samples.append(metrics_fast(p[take],y[take]))
        results['bootstrap_ci_95']={key:[float(np.quantile([v[key] for v in samples],.025)),float(np.quantile([v[key] for v in samples],.975))] for key in samples[0]}
    (out/'results.json').write_text(json.dumps(results,indent=2,ensure_ascii=False,allow_nan=True),encoding='utf-8')
    fig,axes=plt.subplots(1,2,figsize=(10,4.5))
    for ax,(name,j) in zip(axes,[('1X',2),('2X',0)]):
        q=1-p[:,j]; actual=y!=j;xs=[];ys=[];counts=[]
        for lo,hi in BINS:
            m=test&(q>=lo)&(q<hi)
            if m.any():xs.append(q[m].mean());ys.append(actual[m].mean());counts.append(int(m.sum()))
        ax.plot([.5,1],[.5,1],linestyle='--',color='gray');ax.scatter(xs,ys,color='#2563eb')
        for x,y0,n in zip(xs,ys,counts):ax.annotate(f'n={n}',(x,y0),xytext=(4,4),textcoords='offset points',fontsize=8)
        ax.set(title=f'{name} — teste após 04/12/2026',xlabel='Probabilidade prevista',ylabel='Frequência observada',xlim=(.5,1),ylim=(0,1));ax.grid(alpha=.2)
    fig.tight_layout();fig.savefig(out/'reliability.png',dpi=180);plt.close(fig)
    print(json.dumps(results['metadata'],ensure_ascii=False),flush=True)

def metrics_fast(p,y):
    yy=np.eye(3)[y]
    result={'brier_1x2':float(np.mean(np.sum((p-yy)**2,axis=1))),'log_loss_1x2':float(-np.log(np.clip(p[np.arange(len(y)),y],1e-8,1)).mean()),'rps':float(np.mean(np.sum((np.cumsum(p,axis=1)[:,:2]-np.cumsum(yy,axis=1)[:,:2])**2,axis=1)/2))}
    for name,j in [('1x',2),('2x',0)]:
        q=np.clip(1-p[:,j],1e-8,1-1e-8); truth=(y!=j).astype(float)
        result[f'brier_{name}']=float(np.mean((q-truth)**2))
        result[f'log_loss_{name}']=float(-np.mean(truth*np.log(q)+(1-truth)*np.log(1-q)))
    return result

if __name__=='__main__':main()
