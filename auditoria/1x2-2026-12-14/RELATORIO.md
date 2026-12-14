# Auditoria quantitativa 1X2 e dupla hipótese — 14 de dezembro de 2026

## Decisão

Preservam-se os valores centrais, coeficientes e motores do modelo publicado. Nenhuma alternativa apresentou evidência suficiente e consistente para substituí-los. Foram corrigidos dois problemas específicos: a reconstrução histórica lia estatísticas posteriores ao jogo e os percentis de 1X2/dupla hipótese eram calculados pela normalização de percentis marginais, que não é a mesma coisa que o percentil da distribuição conjunta. A correção dos intervalos pode alterar as decisões de risco e valor que os utilizam, embora as regras financeiras e as probabilidades centrais não tenham sido modificadas.

Base: commit `54e4a4b6e0db43ac3d25939c803ef55f5e4358e4`, ramo isolado `codex/auditoria-quantitativa-1x2`. Hash SHA-256 de `backend/model.py` **antes da alteração**: `17e18ac0d3d8c70bf91cbff55241e09637345e383c4e5cafce2c55cdcd585166`. A versão do cálculo dos intervalos é `scorelab-1x2-2026-12-14-joint-intervals-v1`. O rollback consiste em reverter o diff desta branch sobre o commit base; não implica restaurar a base de dados.

## Cadeia e factos identificados

1. O football-data.org fornece golos em casa/fora e médias de liga. Os CSV do football-data.co.uk fornecem remates à baliza e cantos quando os nomes são conciliados. Estatísticas recentes abrangem até cinco jogos de cada lado; o peso recente é `min(n_recente / (n_total+n_recente), 0,35)`. É uma mistura com a época, não uma amostra independente.
2. A taxa combina 30% golos e 70% remates à baliza convertidos pela média da liga quando existem dados; caso contrário recua para golos. Cada taxa é encolhida para o prior da liga com peso `n/(n+6)`, antes de se dividirem pelas médias da liga. As quatro forças são limitadas a `[0,45; 2,2]`.
3. Os lambdas são o produto da base da liga pelas forças de ataque e fragilidade adversária. O total é depois encolhido com declive `0,34` para uma âncora que combina 2,762 golos e 70% da diferença para a média da liga; o total é limitado a `[1,8; 4,1]`, e os lambdas individuais a `[0,15; 3,8]` e `[0,15; 3,4]`.
4. A matriz Poisson truncada é ajustada por Dixon–Coles (`rho` habitual -0,08), normalizada, e avaliada com perturbações gaussianas nos lambdas; a produção usa 10 000 amostras. As médias são calibradas por `logit(p') = -0,1346 + 0,6427 logit(p) + offset_mercado`; depois Casa, Empate e Fora são normalizados e 1X/2X são somas. Os offsets são +0,1934, -0,1196 e -0,0562, respetivamente. A curva tende a comprimir probabilidades extremas, mas o efeito conjunto depende da normalização e dos offsets: não se pode atribuir a queda de cada favorito ao declive isoladamente.
5. A saída `forecast` aplica a curva e o offset juntos uma vez às probabilidades centrais. A camada de sugestões do frontend pode aplicar um desconto adicional confirmado por mercado e encolhimento face ao preço; é uma política adicional na sugestão, não a probabilidade base do quadro. Não foi modificada, pelo que não se pode afirmar que toda a aplicação tenha apenas uma transformação de calibração.
6. A matriz de resultados exposta é anterior à calibração dos mercados; não deve ser apresentada como se as suas somas fossem idênticas às probabilidades finais calibradas.

Uma odd isolada de 1,09 corresponde a 91,74% de probabilidade implícita bruta; 1,23 corresponde a 81,30%. Ambas incluem margem. A regra financeira existente rejeita odds inferiores a 1,30 na decisão, mas esse limite não altera a previsão de probabilidade. Sem preços completos, data, adversário, fonte e estado exato do jogo, não é possível tirar a margem ou reconstruir os exemplos da Juventus, Atalanta e PSV nem concluir que existe erro nesses jogos.

## Integridade histórica e intervalos

A antiga `_prefill_for_match(..., before=...)` cortava o histórico de golos pelo início de jogo, mas obtinha remates, cantos e médias da época corrente inteira, sem data nem época histórica. Além disso, um início anterior não prova que o resultado de outro jogo já estivesse disponível. A reconstrução passa a usar a época da data pedida e a excluir a data do jogo e a anterior para todas as fontes e taxas históricas, quando não existem horas de publicação fiáveis. Datas inválidas são rejeitadas. A saída ao vivo continua no ramo anterior de execução. Os dados CSV continuam assíncronos: com cache fria, pode faltar informação; deve identificar-se essa incompletude antes de confiar em métricas publicadas. Jogos suspensos ou publicação tardia não podem ser totalmente reconstruídos sem históricos de disponibilidade.

Antes, a normalização aplicava-se separadamente aos percentis inferiores e superiores das três marginais. Isso não preserva os quantis da distribuição normalizada; as somas de quantis marginais também não são quantis de 1X/2X. Nos 82 jogos de teste e 2 000 perturbações por jogo, o limite interno inferior era superior ao superior em 80/82 casos para 1X e 44/82 para 2X. Depois de ordenar os extremos, os intervalos antigos continham em média 39,2% e 17,1% das **próprias perturbações simuladas**, não 90%. Os novos quantis, calculados após a calibração conjunta de cada amostra, contêm 90% dessas mesmas amostras por construção. Isto é uma verificação de correção numérica, não uma demonstração de cobertura de 90% dos resultados reais. As distribuições de lambdas continuam a ser perturbações heurísticas, sem validação de cobertura posterior.

As probabilidades centrais internas somam exatamente 1 e as duplas são derivadas da soma das simples. Porém, a API arredonda cada mercado separadamente a uma casa decimal: numa reconstrução dos 82 jogos, o arredondamento faz a soma 1X2 diferir de 100%, ou 1X/2X diferirem da soma apresentada, em 21 jogos por verificação. A diferença é tipicamente 0,1 ponto percentual; não é incoerência das probabilidades internas. Não se alterou a regra de arredondamento nesta auditoria, por poder afetar seleções em limiares e porque a regra de apresentar valores coerentes deve ser integrada e validada com os consumidores da API.

O mesmo problema de inversão existe no intervalo de mercados complementares de golos, por exemplo Menos 2.5, que não foi alterado por estar fora do âmbito dos motores preservados. Os intervalos de mercados combinados não foram objeto de reconstrução conjunta completa. A análise financeira usa `p05` para limite inferior e largura, pelo que os resultados antigos de risco e oportunidades baseados nesses limites não podem ser assumidos corretos.

## Dados e método

Foram descarregados 24 CSV públicos de 2024/25, 2025/26 e 2026/27, em oito ligas. Os endereços e hashes estão em `source-manifest.json`; as cópias locais e o diagnóstico por jogo estão fora do repositório, para não duplicar os dados de terceiros. Foram reconstruídas 6 540 previsões com corte conservador de dois dias de calendário, usando 128 amostras Monte Carlo com semente por jogo. A produção usa 10 000, logo os resultados são aproximações, não reprodução exata de uma previsão previamente publicada. As odds B365 1X2 completas são normalizadas pela soma dos inversos; o momento exato da cotação não foi confirmado.

Os calibradores ajustam-se apenas em jogos anteriores ao respetivo bloco: 2 768 jogos de treino para 2 772 da época 2025/26; depois 5 540 anteriores para 918 até 4/12/2026; por fim 6 458 anteriores para os 82 jogos posteriores. São comparadas calibração logística por classe renormalizada, temperatura, Dirichlet regularizada, offsets por liga regularizados, shrinkage 3/6/12 e Poisson sem calibração. Os hiperparâmetros foram fixados no script, não otimizados no teste final. O modelo base, contudo, tem parâmetros desenvolvidos em dezembro de 2026, posteriores aos jogos dos primeiros blocos: esses blocos são análises retrospetivas condicionadas, não backtests que pudessem ter sido executados nessas datas. O corte final usa a última modificação do motor no Git, em 4/12/2026; a independência completa depende de confirmar a proveniência e datas de todos os dados de afinação. Só há 82 jogos e cinco dias no teste, pelo que a precisão é insuficiente para decisões definitivas por liga.

Fontes metodológicas: Kull et al., [Dirichlet calibration, NeurIPS 2019](https://proceedings.neurips.cc/paper_files/paper/2019/hash/8ca01ea920679a0fe3728441494041b9-Abstract.html); Dixon e Coles, [modelling association football scores](https://rss.onlinelibrary.wiley.com/doi/pdf/10.1111/1467-9876.00065).

## Comparação no teste final

Brier 1X2 é a soma dos erros quadráticos das três classes; menor é melhor. RPS é dividido por 2. Os modelos de calibração alternativa são ajustados nas simulações sem curva global, evitando aplicar a curva antiga uma segunda vez. Resultados são descritivos, não seleção com base no teste final.

| Modelo | n | Brier 1X2 | Log loss | RPS | Brier 1X | Brier 2X |
|---|---:|---:|---:|---:|---:|---:|
| Atual | 82 | 0,6561 | 1,0805 | 0,2242 | 0,1963 | 0,2520 |
| Sem curva global/offsets (simulação) | 82 | 0,6687 | 1,0963 | 0,2302 | 0,2004 | 0,2600 |
| Logística reajustada | 82 | 0,6799 | 1,1122 | 0,2355 | 0,2043 | 0,2667 |
| Temperatura | 82 | 0,6780 | 1,1085 | 0,2341 | 0,2029 | 0,2653 |
| Dirichlet regularizada | 82 | 0,6812 | 1,1144 | 0,2359 | 0,2045 | 0,2672 |
| Offsets hierárquicos por liga | 82 | 0,6685 | 1,0959 | 0,2301 | 0,2000 | 0,2602 |
| Shrinkage 3 | 82 | 0,6581 | 1,0827 | 0,2251 | 0,1965 | 0,2537 |
| Shrinkage 12 | 82 | 0,6550 | 1,0798 | 0,2238 | 0,1968 | 0,2507 |
| Mercado B365 normalizado | 82 | 0,6641 | 1,0940 | 0,2280 | 0,2084 | 0,2477 |

Bootstrap por dia, 1 000 reamostragens: IC 95% do Brier 1X2 atual `[0,6110; 0,7029]`; das diferenças shrinkage 3 menos atual `[-0,00342; 0,00702]` e shrinkage 12 menos atual `[-0,00624; 0,00397]`. Apenas cinco dias independentes tornam estes intervalos instáveis. A eventual pequena vantagem de shrinkage 12 não está demonstrada; não foi adotado.

Para 1X: log loss 0,5797, ECE de dez faixas 0,0575, intercepto 0,398 e declive 0,709. Para 2X: log loss 0,6981, ECE 0,0826, intercepto 0,261 e declive -0,066. Estes últimos parâmetros são muito instáveis com 82 jogos e não são prova de enviesamento por si só. Bootstrap por data para 1X: IC 95% de ECE [0,046; 0,143], intercepto [-0,40; 1,19], declive [0,20; 1,71]. Para 2X: ECE [0,059; 0,247], intercepto [-0,32; 1,10], declive [-2,28; 0,40]. Com cinco datas estes intervalos são apenas indicativos. As métricas por classe e intervalos bootstrap adicionais constam do JSON.

| Liga | n | Brier 1X2 | Brier 1X | Brier 2X |
|---|---:|---:|---:|---:|
| Bundesliga | 8 | 0,5916 | 0,2314 | 0,2370 |
| Championship | 23 | 0,6976 | 0,2026 | 0,2549 |
| Eredivisie | 7 | 0,6282 | 0,2160 | 0,2822 |
| La Liga | 9 | 0,5611 | 0,2133 | 0,2273 |
| Liga Portugal | 8 | 0,6386 | 0,1444 | 0,2502 |
| Ligue 1 | 8 | 0,7065 | 0,2455 | 0,2691 |
| Premier League | 10 | 0,7127 | 0,1787 | 0,2337 |
| Serie A | 9 | 0,6321 | 0,1388 | 0,2660 |

As amostras por liga são demasiado pequenas para classificar ligas como sistematicamente subestimadas. No 1X com previsão 70–80%, 40 jogos tiveram média prevista 74,6% e frequência observada 72,5%; em 80–90%, foram apenas 3 jogos. Para 2X em 70–80%, foram apenas 2 jogos. Não houve jogos 1X/2X em 90–100%. As contagens de todas as faixas e o gráfico estão em `walk_forward.json` e `reliability-final.png`.

## Efeito das etapas

Nos mesmos 82 jogos, a alteração média absoluta em pontos percentuais de 1X/2X foi: shrinkage das taxas **5,64/6,46**; limites das forças **0/0** nesta amostra; encolhimento do total e limites dos lambdas **0,38/0,78**; Dixon–Coles **0,87/0,87**; perturbação e simulação aproximada **0,24/0,27**; curva global normalizada **3,31/4,98**; offsets de mercado **1,40/3,94**. Estes são efeitos sequenciais descritivos; não demonstram por si só uma melhoria de previsão. A grelha Poisson sem limites é truncada a 10 golos e renormalizada. O diagnóstico CSV contém estatísticas de entrada, taxas antes/depois do shrinkage, forças, lambdas e as probabilidades por fase para cada jogo reconstruído.

## Limitações e reprodução

Não se reconstruiu uma versão temporal histórica de todos os parâmetros nem um modelo independente com força relativa dos adversários. A disponibilidade exata das odds e a data de publicação dos resultados/estatísticas não foram verificadas. O conjunto pós-4/12 é curto, e os intervalos bootstrap agrupados por data são apenas exploratórios. Recomenda-se recolher previsões realmente emitidas antes dos jogos e respetivas horas, guardar as versões do modelo, avaliar novas épocas e testar a cobertura dos intervalos antes de qualquer publicação.

Com as dependências científicas locais NumPy, SciPy e Matplotlib e os CSV cujos hashes constam do manifesto:

```
python scripts/audit_1x2.py PASTA_CSV PASTA_RESULTADOS
python scripts/evaluate_1x2.py PASTA_RESULTADOS/forecast_diagnostics.csv PASTA_RESULTADOS
python scripts/check_intervals_1x2.py PASTA_RESULTADOS/forecast_diagnostics.csv PASTA_RESULTADOS/intervals.json
python scripts/summarize_transformations_1x2.py PASTA_RESULTADOS/forecast_diagnostics.csv PASTA_RESULTADOS/transformations.json
```

Testes: `pytest -q -p no:cacheprovider backend`: 278 passaram. Nenhuma alteração foi enviada, integrada ou publicada.
