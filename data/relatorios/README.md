# Resumo gerencial mensal

Um arquivo por mês: `YYYY-MM.json`, no formato `RelatorioGerencial` de `src/lib/gerencial.ts`.
A página `/gerencial` mostra o relatório importado em `src/lib/gerencial.ts` (`LATEST_REPORT`)
junto com os valores ao vivo da carteira.

## Como gerar o do mês

1. Ler `data/portfolio.json` para saber quais ativos existem (tickers e classes).
2. Pesquisar, para cada ativo, o último resultado trimestral, composição, vacância (FIIs),
   alavancagem e perspectivas para os próximos dois anos; e o Focus mais recente para o macro.
   Só números de fontes citadas: nunca inventar preços ou números.
3. Copiar o JSON do mês anterior para `YYYY-MM.json`, atualizar `mes`, `dataBase`, `titulo`,
   `sumario`, `macro`, `classes`, `ativos` (um item por ativo ou grupo, com `fontes`) e `acompanhar`.
   Ativos novos na carteira ganham análise; os vendidos saem.
4. Trocar o import em `src/lib/gerencial.ts` para o novo arquivo.
5. `npx vitest run` e `npx next build`.

`sinal`: `positivo` | `neutro` | `atencao` | `negativo` (leitura do mês, não recomendação).
Nada de nomes de pessoas, CPF ou números de conta: as contas são "Conta 1" e "Conta 2".
