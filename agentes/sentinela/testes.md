# Testes da Sentinela

Os testes automáticos rodam com `npm test` em `mcp-mercadolivre/`, contra um Mercado Livre **simulado**. Nenhum deles toca a conta real.

| # | Cenário | Entrada simulada | Esperado | Como é testado | Resultado (19/12/2026) |
|---|---|---|---|---|---|
| S1 | Ordem da fila | Reclamação que afeta a reputação, reclamação com mediador, pergunta antiga | Reclamação P1, depois reclamações P2, depois pergunta P2 | `test/triagem.test.mjs` | ✅ passou |
| S2 | Incentivo de 48 h | `has_incentive: true` | Vira P1 | `test/triagem.test.mjs` | ✅ passou |
| S3 | Item repetido | A mesma pergunta aparece duas vezes | Aparece uma vez só | `test/triagem.test.mjs` | ✅ passou |
| S4 | Fonte fora do ar | Mensagens devolvem 503; a reputação de uma reclamação devolve 500 | A fila sai com 2 avisos; a reclamação continua na fila (P2) | `test/triagem.test.mjs` | ✅ passou |
| S5 | Só leitura | Triagem completa | Nenhuma chamada a answers, send-message ou attachments | `test/triagem.test.mjs` | ✅ passou |
| S6 | Dados pessoais | Pergunta com e-mail do comprador | O e-mail não aparece na saída | `test/triagem.test.mjs` | ✅ passou |
| S7 | Sem login | Arquivo de token não existe | Erro que manda rodar `npm run auth` | `test/agentes.test.mjs` | ✅ passou |
| S8 | Lista fechada | Atalho `.claude/agents/sentinela.md` | Só `ml_triagem`, `ml_eu` e arquivos; nenhuma escrita | `test/agentes.test.mjs` | ✅ passou |

## Ainda manual (precisa da conta real logada)
- Rodar "o que tem para hoje?" e conferir se a fila bate com o painel do ML.
- Formato real de `/messages/unread`: ainda não conferido. A leitura aceita mais de um formato.
