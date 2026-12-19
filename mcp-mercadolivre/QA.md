# Relatório de QA e segurança — 19/12/2026

Ambiente: Mercado Livre e WhatsApp **simulados** (sem tocar na conta real, sem deploy, sem escrita em produção).
Resultado final: `npm test` → **54 testes, 54 passaram** (antes da revisão: 43).

## 1. Cenários testados

| Área | Normal | Dado ausente | Duplicidade | Erro de API | Atraso | Sem permissão | Falha de execução | Desligamento |
|---|---|---|---|---|---|---|---|---|
| MCP (ferramentas) | ✅ | ✅ parâmetro faltando, data inválida | ✅ **corrigido** (F5) | ✅ 4xx/5xx legíveis, 429 com espera | ✅ **corrigido** (F1) | ✅ **corrigido** (F3) | ✅ sem login → `npm run auth` | — |
| Login (token) | ✅ renova sozinho | ✅ sem arquivo | ✅ **corrigido** (F2) | ✅ invalid_grant | ✅ (F1) | — | ✅ trava velha liberada | — |
| Triagem diária | ✅ | ✅ fonte vazia | ✅ alerta 1 vez só | ✅ fonte que falha vira aviso | ✅ termina em ~3 s com API travada | ✅ | ✅ **corrigido** (F6, F7) | ✅ arquivo e variável |
| Agendador Windows | ✅ prévia | ✅ horário inválido | ✅ não duplica tarefa | — | — | — | ✅ | ✅ `agendar:remover` |
| Aviso WhatsApp | ✅ | ✅ sem configuração | ✅ | ✅ não derruba a triagem | ✅ 15 s | — | ✅ | ✅ `WHATSAPP_AVISOS=off` |
| Atendente de orçamentos | ✅ | ✅ áudio/foto | ✅ mensagem vista 1 vez | ✅ | ✅ 8 min | ✅ outro número ignorado | ✅ Claude sem login/limite | ✅ |
| Agentes (acesso) | ✅ 7 agentes, lista fechada | — | — | — | — | ✅ sem Bash, sem consulta livre | — | ✅ tirar da lista |

## 2. Falhas encontradas e corrigidas (cada uma com teste que falhava antes)

| # | Falha | Gravidade | Correção | Teste |
|---|---|---|---|---|
| F1 | API do ML travada deixava a ferramenta e a triagem esperando para sempre | Alta | Prazo de 30 s (`ML_TIMEOUT_MS`); escrita que passa do prazo avisa "confira antes de repetir" | `qa` 1 e 7 |
| F2 | Triagem agendada e Claude renovando o login em processos diferentes: o segundo usava refresh token velho e **derrubava o login** | Alta | Relê o arquivo antes de renovar + trava entre processos | `qa` 2 |
| F3 | Erro 403 sem explicação | Baixa | Mensagem: login precisa ser do ADMINISTRADOR e o app precisa das permissões | `qa` 3 |
| F4 | `ml_consulta` aceitava qualquer cabeçalho (ex.: troca de método) e `oauth` escrito com código (`%6Fauth`) | Média | Só `api-version`, `x-format-new`, `accept-language`; caminho decodificado antes de checar | `qa` 4 e 8 |
| F5 | A mesma escrita confirmada duas vezes saía duas vezes | Média | Mesma ação não sai de novo em 10 min sem `repetir=true` (e novo "sim") | `qa` 5 e 7 |
| F6 | Bairro, cidade e complemento do endereço do comprador passavam | Média | `receiver_address` inteiro oculto | `qa` 6 |
| F7 | Triagem com todas as fontes fora do ar dizia "Fila: 0" sem alerta; com fonte fora, itens viravam "resolvidos" e depois **"novos" com alerta repetido** | Alta | Tudo fora → código 1 (aviso na tela), estado preservado; itens de fonte que falhou ficam guardados | `fluxo-triagem` 10 e 11 |
| F8 | Prazo arredondado antes de comparar (pergunta de 12 h 2 min contava como nova); data inválida virava `NaN` | Baixa | Compara horas exatas; mostra arredondado; data inválida vira `—` | `triagem` limites |
| F9 | Trava da triagem podia derrubar o programa se sumisse no meio da checagem | Baixa | Trata como trava velha | revisão |

## 3. Verificações de segurança

- **Segredos:** nenhuma resposta, erro ou log mostra token, refresh token, client secret ou chave da Evolution (`qa` 8). `.env`, `tokens.json`, logs e estado ficam fora do GitHub. Histórico do git varrido: sem tokens nem chaves.
- **Aprovação humana:** 2 camadas — `confirmado=true` + aprovação do Claude Code (`permissions.ask`) para as 6 ferramentas de escrita. Teste garante que toda ferramenta de escrita nova entra na lista.
- **Controle de acesso:** cada agente com lista fechada; sentinela sem escrita; atendente usa Claude só com WebSearch/WebFetch, sem MCP, numa pasta vazia, e só lê/responde o número do Samuel.
- **Retentativas:** 401 renova 1 vez; 429 até 3 vezes com espera; escrita nunca é repetida sozinha.
- **Logs:** só contagens, resultado e motivo; sem texto de comprador.

## 4. Riscos que continuam abertos (não corrigidos aqui)

| # | Risco | O que fazer | Quem |
|---|---|---|---|
| A1 | Um valor de custo de produto continua no **histórico** do repositório público (removido do arquivo em commit antigo) | Reescrever o histórico e forçar o envio: precisa do "sim" do Samuel | Samuel |
| A2 | Se `EVOLUTION_URL` for `http://` para servidor fora do notebook, a chave da Evolution viaja sem criptografia | Usar `https://` | Samuel |
| A3 | Número do WhatsApp com ou sem o 9 pode não bater com o da Evolution: o atendente ficaria mudo | Testar com 1 mensagem real | Samuel + Claude |
| A4 | No Windows, a proteção do `tokens.json` depende da pasta do usuário (o `chmod` não vale lá) | Conferir permissões da pasta no notebook | Claude (com o notebook conectado) |
| A5 | A trava de duplicidade vale por processo: duas sessões do Claude diferentes podem mandar a mesma coisa uma vez cada | Trabalhar uma sessão por vez | Samuel |
| A6 | Texto livre do comprador pode trazer telefone digitado | Os agentes não repassam (regra 4) | agentes |
| A7 | Nada foi testado com a conta real: falta o Client Secret e o login | Teste de fumaça só de leitura depois do login | Claude |
| A8 | Endpoints de pedidos, mensagens, anúncios e Ads ainda não conferidos na documentação | Fase 0 | Claude |

## 5. Cálculos para o Samuel conferir (regras da triagem)

| Exemplo | Resultado do código |
|---|---|
| Reclamação, vez do vendedor, vence em exatamente 48 h | P1 (urgente) |
| Reclamação, vez do vendedor, vence em 48 h e 2 min | P2 |
| Reclamação, vez do vendedor, venceu há 1 h | P1 |
| Reclamação, vez do comprador, vence em 1 h | P2 |
| Reclamação que afeta a reputação, prazo daqui a 20 dias | P1 |
| Pergunta sem resposta há exatamente 12 h | P3 (nova) |
| Pergunta sem resposta há 12 h e 2 min | P2 (atrasada) |

## 6. Decisão recomendada

**Aprovar com ressalvas.** O código está pronto para o teste real **só de leitura** (triagem e consultas) logo depois do login. Não liberar: escrita na conta real sem o teste de leitura, o atendente de orçamentos sem 1 teste real (A3) e sem `https` (A2).
