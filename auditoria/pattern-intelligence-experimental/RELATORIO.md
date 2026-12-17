# Pattern Intelligence — experiência local

Atualização de 17/12/2026: a interface experimental de comparação foi integrada no frontend; continua a não existir validação para atribuir recomendações Apostar ou Não apostar. O histórico é fixo e não atualiza automaticamente.

## O que foi construído

Um protótipo separado do motor de produção reconstrói previsões históricas usando o código atual, 128 simulações determinísticas por jogo e apenas estatísticas de jogos com data anterior ao dia precedente. Para cada mercado procura grupos da mesma liga, faixa de probabilidade de dez pontos percentuais e faixa de golos esperados (`<2`, `2–3`, `>=3`). Mostra dimensão, probabilidade média, frequência observada e intervalo de Wilson. Os agrupamentos são escolhas de investigação, não padrões validados.

A experiência abrange **1X, 2X, ambas marcam e mais de 2,5 golos**. Ainda não cobre todos os mercados, cantos, remates ou padrões de força de adversários. Não altera as probabilidades, não classifica sinais como verdes, não faz recomendações e não está integrada na aplicação. O relatório HTML é local e estático: não atualiza automaticamente.

## Dados e integridade

Dos 24.670 jogos de 72 CSV públicos previamente descarregados, foram reconstruídos 23.341 jogos com dados mínimos para o cálculo. A diferença inclui jogos no início de época sem histórico suficiente para construir os inputs. Estes CSV não foram reconciliados jogo a jogo com os 24.568 registos do Supabase: são uma cópia pública da fonte, não uma extração comprovadamente idêntica da base. A lista de fontes e hashes está em `../model-v2/historical-calibration-sources.json`.

As reconstruções não são previsões que se possa demonstrar que foram emitidas antes dos jogos. Os parâmetros do motor foram ajustados em 2026, posteriores à maioria das partidas, e as datas reais de disponibilização das estatísticas não são comprovadas. A exclusão do dia do jogo e anterior reduz riscos, mas não garante ausência de fuga. O intervalo de Wilson trata jogos como independentes, não considera dependência, deriva temporal, seleção e incerteza de parâmetros. Sem dados com proveniência completa e validação independente, nenhum padrão é promovido.

## Resultado experimental

A função de correspondência foi congelada antes dos períodos indicados. A frequência histórica do grupo foi comparada, apenas para diagnóstico, com a probabilidade do modelo. Brier menor é melhor; não se interpreta a frequência isolada como probabilidade ajustada pronta para uso.

| Período | Jogos | Mercado | Modelo | Frequência do grupo |
|---|---:|---|---:|---:|
| 2024/25, retrospetivo | 2.768 | 1X | 0,1986 | 0,1967 |
| 2024/25, retrospetivo | 2.768 | 2X | 0,2280 | 0,2253 |
| 2025/26, retrospetivo | 2.772 | 1X | 0,2009 | 0,2000 |
| 2025/26, retrospetivo | 2.772 | 2X | 0,2297 | 0,2265 |
| Depois de 04/12/2026 | 82 | 1X | 0,1963 | 0,2062 |
| Depois de 04/12/2026 | 82 | 2X | 0,2520 | 0,2646 |

Todos os jogos dos três períodos tiveram correspondência nestes mercados, sem limiar mínimo de precisão. Os grupos pequenos podem ter intervalos amplos. Não existe melhoria consistente: em 2025/26 ambas marcam passou de 0,2463 para 0,2469, e mais de 2,5 golos de 0,2468 para 0,2472; no bloco posterior os quatro mercados pioraram. O bloco de 82 jogos abrange apenas cinco dias e já foi inspecionado anteriormente: não é um teste cego. Os resultados antigos também não são genuinamente independentes porque usam parâmetros de 2026. Não se alterou o modelo.

## Quadro atual

Na cópia pública calculada em 17/12/2026 às 15:26 UTC, o protótipo encontrou 69 jogos futuros e 275 correspondências experimentais entre 276 análises de mercado; numa análise não havia grupo. A data de atualização das fontes de entrada não é garantida. Uma correspondência é uma comparação agrupada, não identificação das mesmas equipas nem previsão de resultado individual.

O ficheiro `jogos-atuais.html` permite consultar as comparações localmente. Quando a largura do intervalo Wilson excede 20 pontos percentuais, mostra “Amostra imprecisa” em vez da frequência; é apenas uma escolha conservadora de apresentação, não uma garantia de qualidade ou de validação. `jogos-atuais.json` contém o detalhe. Estes ficheiros são um retrato do quadro do momento e ficam desatualizados com o tempo.

## Reproduzir

Na pasta do worktree:

```powershell
python scripts/research/pattern_backtest.py research-data-football auditoria/pattern-intelligence-experimental
python scripts/research/pattern_board.py auditoria/pattern-intelligence-experimental/reconstrucoes.jsonl auditoria/pattern-intelligence-experimental/quadro-publico.json auditoria/pattern-intelligence-experimental/jogos-atuais.json
python scripts/research/pattern_report.py auditoria/pattern-intelligence-experimental/jogos-atuais.json auditoria/pattern-intelligence-experimental/jogos-atuais.html
```

Para dados recentes é preciso obter outro quadro e histórico de forma apropriada; estes comandos não atualizam automaticamente a fonte. O módulo `backend/research/pattern_intelligence.py` é autónomo e não é chamado pelos endpoints em produção. Os testes cobrem cortes temporais, dados ausentes, fronteiras e correspondência; o projeto precisa ainda de snapshots fiáveis, agrupamento por data, correção de múltiplas hipóteses, validação em diferentes ligas e um conjunto final independente antes de integrar indicadores.

## Verificação técnica

Build de produção e TypeScript passaram; ESLint terminou sem erros e com 12 avisos existentes. Python: 292 testes passaram, incluindo seis testes do protótipo. Vitest em UTC: 966 passaram e dois testes do catálogo excederam o limite de cinco segundos durante a execução completa; ao repetir isoladamente o ficheiro, os seus 19 testes passaram. O relatório HTML foi aberto num browser local. Não foi feito deploy, merge nem alteração à base de dados ou aos motores em produção.
