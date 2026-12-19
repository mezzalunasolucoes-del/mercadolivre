# Fluxos automáticos

Atualizado em 19/12/2026. Só entram aqui processos **já aprovados** pelo Samuel. Nenhum fluxo responde comprador, muda preço, mexe em Ads, aceita devolução ou faz acordo sozinho.

## 1. O que já existia (revisão)

| Item | Situação |
|---|---|
| Webhook de notificações do ML | **não existe** (fica para a fase 3, servidor na Cloudflare) |
| Tarefa agendada | **não existe** |
| Resposta automática | **não existe e não vai existir**: tudo passa pelo Samuel |
| Trava de escrita | existe: `confirmado=true` em toda ferramenta que escreve, e o Claude Code pede aprovação (`permissions.ask`) |
| Retentativa | existe no `ml.mjs`: renova o token uma vez no 401; no 429 repete até 3 vezes com espera (Retry-After ou espera crescente com sorteio, até 30 s) |
| Filtro de dados pessoais | existe: `privacy.mjs` esconde nome, e-mail, telefone, documento e endereço em toda resposta |

## 2. Fluxos

### Fluxo A: triagem diária (pronto e testado)
`npm run fluxo:triagem` → `fluxos/triagem-diaria.mjs`

| Campo | Definição |
|---|---|
| **Gatilho** | Agendador de Tarefas do Windows no computador do Samuel, todo dia às 08:00 e 14:00 (`npm run agendar:instalar`; ver antes com `npm run agendar`; conferir com `npm run agendar:status`; apagar com `npm run agendar:remover`). Também manual: `npm run fluxo:triagem` ou "o que tem para hoje?" para a `sentinela`. Só roda com o computador ligado e o Samuel logado no Windows. |
| **Entrada** | Reclamações abertas (até 20) com impacto na reputação e detalhe; perguntas sem resposta; mensagens pós-venda não lidas. Tudo pela API oficial (ferramenta `ml_triagem`). |
| **Validação** | Login válido (sem login: para e manda rodar `npm run auth`). Cada fonte é lida em separado: a que falhar vira **aviso** e não "zero pendências". |
| **Regras** | P1/P2/P3 de `triagem.mjs` (ver `agentes/sentinela/CLAUDE.md`). |
| **Ação** | Só leitura. Mostra a fila com o agente dono de cada item. Não chama nenhuma ferramenta de escrita. |
| **Duplicidade** | Item repetido aparece uma vez (chave tipo:id). Guarda a última fila em `triagem-estado.json` e só **alerta** P1 que é novo ou que subiu de prioridade; a mesma reclamação não alerta duas vezes. Trava `triagem.lock` impede duas rodadas ao mesmo tempo (trava com mais de 15 min é liberada). |
| **Retentativas** | As do `ml.mjs` (401 renova uma vez; 429 até 3 vezes). Não repete a rodada inteira: a próxima rodada agendada cobre. Na falha, o estado anterior fica como estava. |
| **Logs** | `logs/fluxos.jsonl` ao lado do token (fora do GitHub, modo 600): data, resultado (ok, parcial, erro, ignorado, desligado), contagem, novos, subiram, resolvidos, avisos, alerta. Sem texto nem dado do comprador. |
| **Alertas** | Aviso na tela do Windows (balão de notificação) quando há P1 novo (código 2) ou erro, como falta de login (código 1). Resultado completo em `ultima-triagem.txt` na pasta do token. E mais: **WhatsApp pela Evolution API** (`whatsapp.mjs`), se estiver configurado no `.env`: manda só contagens para o número do Samuel, nunca dado de comprador. Com `WHATSAPP_RESUMO=1` manda resumo em toda rodada. Falha no envio vai para o log e não derruba a triagem. |
| **Desligamento** | `npm run agendar:remover` apaga as tarefas. Para pausar sem apagar: criar o arquivo `FLUXOS_DESLIGADOS` na pasta do token (`~/.config/mcp-mercadolivre/`), ou rodar com `ML_FLUXOS=off`. Desligado, não chama a API. Para religar, apague o arquivo. Desligar só o WhatsApp: `WHATSAPP_AVISOS=off`. |

### Fluxo B: rascunho com aprovação (pronto; é o jeito de trabalhar dos agentes)

| Campo | Definição |
|---|---|
| **Gatilho** | Item da fila do fluxo A, ou pedido do Samuel. |
| **Entrada** | Pergunta, reclamação ou mensagem lida pela API; base `conhecimento/produtos.md`; `metodo.md` e `respostas.md`. |
| **Validação** | Dado marcado ⚠️ não vai como certeza. Prova só se existir (nada inventado). Anexo só JPG, PNG ou PDF até 5 MB (checado antes de enviar). Sem contato fora do ML. |
| **Regras** | Regras de ouro do `CLAUDE.md` da raiz e do agente dono. |
| **Ação** | O agente mostra a **prévia**. Só publica com o "sim" do Samuel: `confirmado=true` + aprovação do Claude Code. Reembolso, aceitar devolução e acordo não estão nas ferramentas: o Samuel faz pelo site. |
| **Duplicidade** | Antes de publicar resposta, o `atendimento` relê `ml_perguntas` e confere que a pergunta segue sem resposta. Antes de mensagem em reclamação, o `reclamacoes` relê as mensagens da reclamação. |
| **Retentativas** | Escrita **não** é repetida às cegas: se der erro, o agente mostra o erro e confere se a mensagem entrou antes de tentar de novo, com novo "sim". |
| **Logs** | O que foi enviado vai para `registros/casos.csv` (fora do GitHub). |
| **Alertas** | Erro de envio aparece na hora para o Samuel. |
| **Desligamento** | Não dar o "sim". Para travar de vez: tirar a ferramenta de escrita da lista `tools:` do agente em `.claude/agents/`. |

### Fluxo C: notificações em tempo real (desenhado, não construído: fase 3)

| Campo | Definição |
|---|---|
| **Gatilho** | POST do ML no endereço de notificações do app (tópicos claims, questions, messages, orders_v2, shipments). |
| **Entrada** | `_id`, `resource`, `user_id`, `topic`, `attempts`, `sent`, `received`. A notificação não traz os dados: é preciso fazer GET no `resource`. |
| **Validação** | `user_id` tem de ser o do Samuel; `application_id` o do app. O ML não assina a notificação: conferir pelo IP de origem publicado pelo ML. |
| **Regras** | As mesmas do fluxo A. |
| **Ação** | Responder 200 em até 500 ms, guardar na fila e só depois buscar o recurso e reclassificar. Só leitura. |
| **Duplicidade** | Chave `_id` (o ML reenvia até 8 vezes em 1 h). |
| **Retentativas** | Do lado do ML (8 tentativas). Do nosso lado, fila com nova tentativa e espera crescente. |
| **Logs** | Banco D1 na Cloudflare. |
| **Alertas** | P1 novo → canal escolhido pelo Samuel. |
| **Desligamento** | Variável no Worker que faz só responder 200 e descartar; ou tirar o endereço de notificações no app do ML. |

### Fluxo D: conferência diária de perdidos (desenhado, não construído: fase 4)

| Campo | Definição |
|---|---|
| **Gatilho** | Agendamento diário na Cloudflare. |
| **Entrada** | `missed_feeds?app_id=` (o ML guarda só 2 dias) e a mesma leitura do fluxo A. |
| **Validação, regras, ação** | Iguais às do fluxo A; o que faltou entra na fila. |
| **Duplicidade** | Mesma chave `_id` do fluxo C. |
| **Retentativas, logs, alertas, desligamento** | Iguais aos do fluxo C. |

### Fluxo E: atendente de orçamentos no WhatsApp (pronto e testado com simulação)
`npm run atendente` → `fluxos/atendente-orcamentos.mjs`

| Campo | Definição |
|---|---|
| **Gatilho** | Abre sozinho, sem janela, quando o Samuel entra no Windows (`npm run atendente:auto`: arquivo na pasta Inicializar; `atendente:status` mostra se está rodando; `atendente:remover` tira). Mensagem do Samuel para o chip da loja: o atendente olha a Evolution a cada 15 s (`/chat/findMessages`, só a conversa com o número do Samuel). |
| **Entrada** | Texto da mensagem e as 3 últimas trocas (para "e com frete?"). |
| **Validação** | Só `fromMe=false` vindas do número do Samuel. Mensagem sem texto, maior que 1.500 caracteres ou anterior à primeira execução não é pesquisada. |
| **Regras** | Prompt de `PROMPT_SISTEMA`: nunca inventar preço, comparar o mesmo produto, calcular total, dizer o frete, perguntar quando o pedido é vago, não comprar nem falar com fornecedor. |
| **Ação** | Chama o Claude Code do notebook (`claude -p`, assinatura do claude.ai) com só WebSearch e WebFetch, numa pasta vazia, e responde no WhatsApp. Não muda nada na loja. |
| **Duplicidade** | Guarda os ids já vistos em `atendente-estado.json`; marca como vista **antes** de pesquisar, para não repetir sem parar se cair no meio. Trava `atendente.lock` (com o pid) impede dois atendentes ao mesmo tempo. |
| **Retentativas** | Falha ao ler a Evolution: tenta de novo, esperando mais a cada falha (até 8x o intervalo). Pesquisa não é repetida às cegas: o erro vai para o Samuel. |
| **Logs** | `logs/atendente.jsonl` na pasta do token: resultado, motivo e segundos. Sem o texto da conversa. |
| **Alertas** | Erro de pesquisa (sem login, limite do plano, tempo limite de 8 min) vira mensagem para o Samuel. |
| **Desligamento** | `npm run atendente:remover` (tira do início automático), `FLUXOS_DESLIGADOS` na pasta do token (pausa sem desinstalar), `ATENDENTE=off`, ou Ctrl+C quando aberto na janela. |

## 3. Fora dos fluxos (não aprovado)
Resposta automática a comprador, mudança de preço ou estoque, mudança em Ads, aceitar devolução, reembolso, acordo, abrir recurso.

## 4. Testes (ambiente seguro: Mercado Livre simulado, sem tocar na conta real)
`npm test` em 19/12/2026: **43 testes, 43 passaram**.

| Teste | O que prova | Resultado |
|---|---|---|
| `fluxo-triagem`: 1ª rodada | P1 novo gera alerta e log | ✅ |
| `fluxo-triagem`: 2ª rodada igual | Não repete o alerta | ✅ |
| `fluxo-triagem`: troca de reclamação | Mostra a nova e a resolvida, sem alerta falso | ✅ |
| `fluxo-triagem`: trava | Segunda rodada ignorada sem chamar a API; trava velha liberada | ✅ |
| `fluxo-triagem`: desligamento | Arquivo e variável param tudo sem chamar a API | ✅ |
| `fluxo-triagem`: sem login | Código 1, manda rodar `npm run auth`, estado preservado | ✅ |
| `fluxo-triagem`: escrita | Zero chamadas de escrita em todas as rodadas | ✅ |
| `fluxo-triagem`: agendador | Horários validados, tarefas certas, caminho com espaço, aviso só em P1 ou erro | ✅ |
| `whatsapp`: configuração e envio | Endpoint, cabeçalho `apikey`, corpo da Evolution v2; sem config não chama a rede; erro, queda e demora viram motivo | ✅ |
| `whatsapp`: com a triagem | P1 novo manda 1 aviso sem id de reclamação; rodada repetida não manda; Evolution fora do ar não derruba a triagem | ✅ |
| `atendente`: leitura e rodada | Só mensagens do Samuel, sem repetir, sem responder antigas, histórico, comandos, falha vira aviso, log sem texto | ✅ |
| `atendente`: Claude Code | Só WebSearch/WebFetch, texto intacto sem shell, sem login, limite do plano, programa ausente, tempo limite | ✅ |
| `triagem`, `agentes`, `server`, `auth` | Regras de fila, listas fechadas, prévia sem `confirmado`, 429, dados pessoais, anexos, PKCE | ✅ |

**Ainda não testado com a conta real:** precisa do app do ML criado e do `npm run auth`. O formato de `/messages/unread` ainda não foi conferido na documentação.
