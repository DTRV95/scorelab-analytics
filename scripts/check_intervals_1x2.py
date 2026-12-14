"""Check the existing 1X2 interval ordering on reconstructed fixtures.

Usage: python scripts/check_intervals_1x2.py diagnostics.csv OUTPUT.json
Intervals here describe the program's Gaussian lambda perturbations; this is
not a claim of calibrated frequentist or posterior coverage.
"""
import csv, sys, json
from pathlib import Path
from types import SimpleNamespace
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'backend'))
import model

with Path(sys.argv[1]).open(encoding='utf-8',newline='') as f:
    rows=[r for r in csv.DictReader(f) if r['date']>'2026-12-04']
counts={k:{'reversed':0,'mean_outside_sorted':0} for k in ['Casa','Empate','Fora','1X','2X','Menos de 2.5 Golos']}
miscoverage={'1X':[],'2X':[]}; quantile_error={'1X':[],'2X':[]}; corrected_coverage={'1X':[],'2X':[]}; corrected_error={'1X':[],'2X':[]}
for i,r in enumerate(rows):
    fields={}
    for key,value in r.items():
        if key.startswith('input_') and value:
            name=key[6:]
            fields[name]=int(float(value)) if name.startswith(('jogos_','golos_','remates_')) else float(value)
    data=SimpleNamespace(**fields)
    np.random.seed(i+1337)
    raw=model.estimate_market_distributions(float(r['lambda_home']),float(r['lambda_away']),data,iterations=2000)
    calibrated=model.calibrate_distributions(raw)
    # Recreate the same draws and calibrate each joint 1X2 vector before
    # computing its quantiles. This validates ordering/quantile semantics of
    # the model's own perturbations, not coverage of real future outcomes.
    np.random.seed(i+1337)
    sample=(model.effective_sample(data.jogos_casa,data.jogos_casa_rec)+model.effective_sample(data.jogos_fora,data.jogos_fora_rec))/2
    home=np.clip(np.random.normal(float(r['lambda_home']),model.clamp(.28/np.sqrt(sample),.03,.16),2000),.05,4.5)
    away=np.clip(np.random.normal(float(r['lambda_away']),model.clamp(.30/np.sqrt(sample),.03,.16),2000),.05,4.0)
    draws=model._market_probs_vector(model._score_matrices_vector(home,away,model.get_league_context(data).rho))
    scaled=[]
    for name in ('Casa','Empate','Fora'):
        prob=np.clip(draws[name],.001,.999)
        z=model.CALIBRATION_INTERCEPT+model.CALIBRATION_SLOPE*np.log(prob/(1-prob))+model.MARKET_CALIBRATION[name]
        scaled.append(1/(1+np.exp(-z)))
    corrected=model.calibrate_distributions(raw,np.column_stack([draws[k] for k in ('Casa','Empate','Fora')]))
    scaled=np.asarray(scaled);scaled/=scaled.sum(axis=0)
    for key,draw in [('1X',scaled[0]+scaled[1]),('2X',scaled[1]+scaled[2])]:
        _,lo,hi=calibrated[key];lo,hi=min(lo,hi),max(lo,hi)
        q05,q95=np.quantile(draw,[.05,.95])
        miscoverage[key].append(float(np.mean((draw>=lo)&(draw<=hi))))
        quantile_error[key].append(float((abs(lo-q05)+abs(hi-q95))/2))
        _,new_lo,new_hi=corrected[key]
        corrected_coverage[key].append(float(np.mean((draw>=new_lo)&(draw<=new_hi))))
        corrected_error[key].append(float((abs(new_lo-q05)+abs(new_hi-q95))/2))
    for key,(mean,lower,upper) in calibrated.items():
        if key in counts:
            counts[key]['reversed']+=int(lower>upper)
            counts[key]['mean_outside_sorted']+=int(not min(lower,upper)<=mean<=max(lower,upper))
result={'fixtures':len(rows),'iterations':2000,'counts':counts,'legacy_mean_simulated_coverage':{k:float(np.mean(v)) for k,v in miscoverage.items()},'legacy_mean_absolute_quantile_error':{k:float(np.mean(v)) for k,v in quantile_error.items()},'corrected_mean_simulated_coverage':{k:float(np.mean(v)) for k,v in corrected_coverage.items()},'corrected_mean_absolute_quantile_error':{k:float(np.mean(v)) for k,v in corrected_error.items()}}
Path(sys.argv[2]).write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(result,ensure_ascii=False))
