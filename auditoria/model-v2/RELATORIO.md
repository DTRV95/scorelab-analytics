# ScoreLab Model V2 — investigação experimental

## Estado e decisão

Esta branch é um protótipo de investigação, não uma substituição do modelo de produção. Nenhuma previsão V2 foi promovida. Os resultados completos estão em `metrics.json`, os diagramas em `reliability-v2.png` e as 32 fontes e hashes em `source-manifest.json`; os dados individuais são gerados separadamente pelo script.

A infraestrutura de snapshots existe em protótipo SQLite e numa migração PostgreSQL **não aplicada**. Ainda não está integrada com a previsão efetivamente servida ao utilizador. A aplicação atual não preserva um timestamp confiável de disponibilidade de todos os dados de entrada nem semente, e o registo histórico de resultados é reconstruído depois dos jogos. Não é correto chamar aos dados antigos previsões pré-jogo observadas. O protótipo autónomo calcula e guarda a sua própria previsão; não prova o que a interface de produção apresentou.

## Auditoria da disponibilidade

* `board_snapshots` substitui a cópia do quadro por chave. É uma fotografia recente, não uma série de previsões imutáveis.
* `board_results` reconstrói previsões depois do evento, e `model_record` guarda o resultado dessa reconstrução sem versão, inputs completos ou semente. Antes da correção `a77e65b`, a reconstrução histórica podia ler o CSV corrente completo. Esta correção não recupera o que foi efetivamente emitido antes do apito.
* Há 32 CSV descarregados no trabalho anterior, oito ligas e quatro épocas; a avaliação de previsões usa 6.540 jogos reconstruídos e Elo adicional de aquecimento. Há datas de jogo, equipas, resultados, golos e algumas colunas de remates/odds. As datas de publicação de cada dado e odds, os identificadores originais e as versões históricas do modelo não estão demonstrados.
* Para reduzir fuga temporal, o script apenas usa resultados com data anterior ao dia precedente ao encontro e congela os ratings antes de processar cada dia. Isto não prova que todos os resultados/estatísticas tenham sido publicados antes do limite adotado; resultados suspensos ou publicação tardia requerem histórico de disponibilidade real.

## Snapshots de investigação

`backend/research/snapshots.py` mantém tabelas separadas para previsões reais, reconstruções e resultados, exige timestamps com fuso, semente, distribuições válidas e data de fonte não posterior à previsão, e impede atualização ou eliminação por instruções normais no SQLite. A migração PostgreSQL proposta separa as tabelas, usa tempo do servidor para inserções pré-jogo e recusa operações de alteração, eliminação e truncagem. Não concede acesso a clientes nem configura um escritor privilegiado. Uma base administrada continua sob controlo do administrador; os triggers não são um mecanismo criptográfico contra um administrador.

`snapshot_builder.py` executa a simulação de forma reprodutível com RNG próprio e guarda inputs, forças, lambdas, distribuições e qualidade. A função experimental `recorded_forecast` só devolve a previsão após escrever exatamente o mesmo payload no registo. `scripts/research/capture_snapshot.py` permite utilizá-la localmente fornecendo dados e timestamps. O resultado é produzido por este construtor, não pelo fluxo de produção: antes de ativar captura real é necessário integrar a mesma semente e cálculo no pedido que fornece a resposta, identificar a disponibilidade das fontes, garantir escrita durável e reconciliar falhas. Também é preciso testar a migração contra PostgreSQL e desenhar controlo de permissões e retenção. Não foram criadas tabelas na base real.

## Métodos

V1 usa o mesmo cálculo de forças, Poisson, Dixon–Coles e curva calibrada da versão base; os 128 sorteios usam um gerador e semente determinísticos de investigação, pelo que a saída não é reprodução bit a bit dos 10.000 sorteios da produção. Todas as variantes usam os mesmos sorteios por jogo, para comparações emparelhadas.

* V2-A corrige taxas de ataque/fragilidade pela média Elo prévia dos adversários, multiplicador exponencial fixo e limitado. Não soma vantagem caseira outra vez.
* V2-B usa shrinkage `min(12, 6 × sqrt(10 / n_efetivo))`, com `n_efetivo` igual à média das amostras efetivas das equipas. Os valores fixos 3, 6 e 12 foram também comparados na auditoria anterior.
* V2-B-H é um protótipo de agrupamento parcial da média de golos da liga para um prior global com peso `n_liga / (n_liga + 60)`, além de V2-B. É uma heurística fixa, não um modelo hierárquico bayesiano ajustado.
* V2-C combina A e B. Variantes de janela consideram os últimos 7, 10, 15 ou 20 jogos no respetivo local, mantendo a regra existente que dá peso adicional aos últimos cinco. Não foi testada uma curva contínua de decaimento temporal.
* V2-D ajusta os lambdas com uma função limitada da diferença de Elo, preservando a arquitetura Poisson/Dixon–Coles. Elo é próprio de cada liga, K=20, vantagem casa 65 pontos nas atualizações e entrada inicial 1500; ratings transitam entre épocas dentro da mesma liga. Equipas sem histórico nessa liga começam em 1500. Não há escala entre divisões nem prior aprendido para promoções/despromoções.

Os hiperparâmetros foram fixados para esta exploração, não ajustados para reproduzir odds. O conjunto 2024/25 e anterior aquece o rating; o bloco 2025/26 até 04/12/2026 é diagnóstico de validação; o bloco posterior é o teste final. Os parâmetros base V1 foram desenvolvidos em 2026, posteriores à maioria das observações de validação. Logo, esse bloco não é um walk-forward historicamente implementável. Mesmo o teste final só pode ser considerado independente condicionalmente à confirmação da proveniência e do corte de todos os coeficientes originais. Nenhum modelo foi selecionado ou alterado com base no resultado final.

## Resultados obtidos

O bloco de validação contém 3.690 jogos; o final contém **82 jogos em cinco dias**. Brier 1X2 soma o erro quadrático das três classes, RPS está dividido por dois; menor é melhor.

| Modelo | Brier 1X2 | Log loss | RPS | Brier 1X | Brier 2X |
|---|---:|---:|---:|---:|---:|
| V1 | 0,65703 | 1,08176 | 0,22458 | 0,19645 | 0,25271 |
| V2-A | 0,65796 | 1,08314 | 0,22507 | 0,19679 | 0,25334 |
| V2-B | 0,65675 | 1,08156 | 0,22446 | 0,19654 | 0,25238 |
| V2-B-H | 0,65494 | 1,07922 | 0,22346 | 0,19545 | 0,25148 |
| V2-C | 0,65771 | 1,08295 | 0,22495 | 0,19688 | 0,25302 |
| V2-D | 0,65759 | 1,08235 | 0,22482 | 0,19700 | 0,25264 |
| V2-C 7 jogos | 0,65710 | 1,08234 | 0,22471 | 0,19710 | 0,25232 |
| V2-C 10/15/20 jogos | 0,65771 | 1,08295 | 0,22495 | 0,19688 | 0,25302 |

As janelas 10/15/20 coincidiram no teste final porque as amostras aí eram inferiores a 10 jogos no local. O V2-B-H tem diferença Brier de −0,00209 face a V1; o bootstrap emparelhado por data deu IC empírico 95% [−0,00412; −0,00122]. Só existem **cinco agrupamentos**, pelo que este intervalo é instável e não deve ser interpretado como prova robusta. No bloco retrospetivo maior, V2-B-H piorou de 0,62429 para 0,62681; V2-D melhorou para 0,61526, mas estes parâmetros não eram anteriores à maioria dos jogos. Não se escolhe um modelo com base em nenhum destes resultados.

No teste final, V1 1X apresenta ECE de dez faixas 0,0499, intercepto 0,412 e declive 0,692; para 2X, 0,0825, 0,276 e −0,132. Estes números são particularmente instáveis em 82 observações. Em 1X, a faixa 70–80% tem 41 jogos (74,4% previstos; 73,2% observados), 80–90% tem 3, 90–100% tem 0; em 2X há 2, 0 e 0, respetivamente. Não há evidência suficiente sobre favoritos extremos.

| Liga | n | Brier V1 | Brier V2-B-H |
|---|---:|---:|---:|
| Bundesliga | 8 | 0,5933 | 0,5995 |
| Championship | 23 | 0,6979 | 0,6957 |
| Eredivisie | 7 | 0,6299 | 0,6228 |
| La Liga | 9 | 0,5636 | 0,5700 |
| Liga Portugal | 8 | 0,6375 | 0,6295 |
| Ligue 1 | 8 | 0,7066 | 0,6992 |
| Premier League | 10 | 0,7137 | 0,7109 |
| Serie A | 9 | 0,6340 | 0,6312 |

Todas as amostras por liga são pequenas; todas as 82 partidas finais têm entre cinco e nove jogos no lado menos representado, impedindo uma comparação informativa entre tamanhos de amostra. A seleção de modelos e a publicação exigem mais dados, histórico fidedigno e um teste final independente.

## Como reproduzir

Num ambiente de investigação com NumPy, SciPy e Matplotlib, usando os CSV identificados por hashes no manifesto desta auditoria e o CSV `forecast_diagnostics.csv` gerado por `scripts/audit_1x2.py`:

```text
python scripts/research/backtest_v2.py PASTA_CSV forecast_diagnostics.csv PASTA_RESULTADOS
python scripts/research/export_model_lab.py PASTA_RESULTADOS src/data/modelV2Research.json
```

O ficheiro `forecasts.json` gerado contém as reconstruções por jogo; `metrics.json` contém métricas por modelo, classe, dupla hipótese, liga e dimensão de amostra, faixas e bootstrap emparelhado por dia. O bootstrap dispõe de apenas cinco datas no teste final e os respetivos intervalos são instáveis. O painel Model Lab é estático e apresenta dados reais reconstruídos, não usa a API de produção.

## Validações e passos em falta

Build de produção e TypeScript passaram; ESLint passou com 12 avisos existentes. Vitest em UTC: 99 ficheiros e 968 testes passaram. No fuso local, uma execução anterior teve 966 testes aprovados e uma falha preexistente em `boardLeagues.test.ts`, que considera um jogo às 23:30 UTC no mesmo dia mesmo quando Lisboa já passou de dia; o mesmo teste passou em UTC. O teste específico do painel passou. Python: 286 testes passaram. O PostgreSQL proposto não foi executado nem testado contra um servidor, e o painel protegido não foi validado visualmente com uma conta autenticada.

Em falta: captura automática da previsão real com a mesma semente e persistência durável; validação PostgreSQL e estratégia de rollback da migração; prova das datas de publicação; Elo entre divisões e análise efetiva de equipas promovidas; ajuste hierárquico aprendido; comparação com decaimento temporal contínuo; amostra muito maior de grandes favoritos; e validação temporal genuinamente independente antes de qualquer mudança de produção. Não fazer deploy da migração nem escolher um modelo com base neste teste curto.
