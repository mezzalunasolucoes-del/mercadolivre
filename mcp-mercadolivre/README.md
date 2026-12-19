# MCP próprio do Mercado Livre

Liga o Claude **direto na API oficial do Mercado Livre**, sem empresa no meio. Os dados vão só do Mercado Livre para o seu computador e para o Claude.

- Sem dependências: precisa só do **Node 18 ou mais novo**.
- O login fica salvo em `~/.config/mcp-mercadolivre/tokens.json`, no seu computador, **fora do projeto e do GitHub**.
- O token renova sozinho a cada 6 horas. Se o MCP ficar **4 meses** sem uso, ou se você trocar a senha, a chave do app ou revogar a permissão, é preciso refazer o login.
- O login usa **PKCE** (proteção extra recomendada pelo ML). Se o seu app não tiver PKCE e der erro, rode com `ML_PKCE=0`.
- Dados pessoais de comprador (e-mail, telefone, nome, documento, endereço) são **ocultados** em todas as respostas.
- **Nada que muda a loja sai sem `confirmado=true`.** Sem isso, a ferramenta só mostra uma prévia. O Claude só confirma depois do seu "sim".

## Passo 1: criar o aplicativo no Mercado Livre (uma vez, grátis)

1. Entre em **developers.mercadolivre.com.br**, logado com a conta da loja.
2. Clique em **Criar aplicação**.
3. Preencha:
   - **Nome e descrição:** qualquer um, por exemplo "Assistente da loja".
   - **URI de redirect:** `https://localhost`
   - **Fluxos:** marque *Authorization code* e *Refresh token*.
   - **Permissões (escopos):** marque leitura e escrita em:
     - Usuários
     - Publicação e sincronização (anúncios)
     - Comunicação pré e pós-venda (perguntas e mensagens)
     - Vendas e envios
     - Publicidade de um produto (Mercado Ads)
     - Métricas do negócio
   - **Tópicos / notificações:** pode deixar em branco.
4. Salve. Anote o **App ID** e a **Chave secreta**. A chave secreta é uma senha: não cole no chat nem no GitHub.

## Passo 2: fazer o login (uma vez)

No terminal, dentro desta pasta:

```bash
npm run auth
```

1. Cole o App ID, a chave secreta e a URI (`https://localhost`).
2. Abra o link que aparecer, logado na conta da loja com o usuário **administrador** (colaborador dá erro), e clique em **Permitir**.
3. O navegador vai para `https://localhost/?code=...` e mostra erro de página. Isso é normal.
4. Copie o endereço inteiro da barra e cole no terminal.
5. Deve aparecer "Pronto. Conectado como SEU_APELIDO".

### Alternativa: login em 2 passos (sem digitar a chave no terminal)

1. Copie `.env.exemplo` para `.env` nesta pasta e preencha o App ID e a chave secreta. O `.env` não vai para o GitHub.
2. Rode `npm run auth -- --link`, abra o link e clique em **Permitir**.
3. Rode `npm run auth -- --code "ENDEREÇO_DA_BARRA"`, com o endereço que tem `?code=`.

Esse jeito permite que o Claude rode os comandos por você (pelo Remote Control) sem nunca ver a chave secreta.

## Passo 3: usar no Claude Code

O arquivo `.mcp.json` na raiz do projeto já liga o servidor com o nome `mercadolivre`. Abra o projeto no Claude Code (app do computador ou terminal) e aprove o servidor quando ele perguntar. As ferramentas aparecem como `mcp__mercadolivre__*`.

Para testar, peça: "lista as perguntas sem resposta".

> **Sessões na nuvem (claude.ai/code):** o container é apagado a cada sessão e não tem o seu login. Para funcionar lá, é preciso liberar `api.mercadolibre.com` na rede do ambiente e guardar o login de outro jeito. Hoje o caminho recomendado é usar no seu computador.

## Ferramentas

| Ferramenta | O que faz | Muda a loja? |
|---|---|---|
| `ml_eu` | Conta e reputação (cor, reclamações, atrasos, cancelamentos) | não |
| `ml_listar_anuncios` | Anúncios com preço, estoque e vendidos | não |
| `ml_anuncio` | Anúncio completo com descrição | não |
| `ml_visitas` | Visitas por dia | não |
| `ml_tarifas` | Tarifa do ML para um preço e categoria | não |
| `ml_alterar_anuncio` | Preço, estoque, pausar ou ativar | **sim** |
| `ml_alterar_descricao` | Troca a descrição | **sim** |
| `ml_perguntas` | Perguntas (padrão: sem resposta) | não |
| `ml_responder_pergunta` | Publica a resposta | **sim** |
| `ml_vendas` / `ml_venda` | Vendas e detalhe do pedido | não |
| `ml_envio` | Envio com histórico e rastreio | não |
| `ml_mensagens_nao_lidas` / `ml_mensagens` | Mensagens pós-venda | não |
| `ml_enviar_mensagem` | Mensagem ao comprador | **sim** |
| `ml_reclamacoes` / `ml_reclamacao` | Reclamações, motivo, impacto na reputação, mensagens, devolução | não |
| `ml_mensagem_reclamacao` | Mensagem ao comprador ou ao mediador, com anexos | **sim** |
| `ml_anexar_prova` | Envia foto ou PDF de prova para a reclamação (JPG, PNG ou PDF, até 5 MB) | **sim** |
| `ml_ads_campanhas` / `ml_ads_anuncios` | Mercado Ads: impressões, cliques, CTR, custo, ACOS, ROAS | não |
| `ml_triagem` | Fila do dia: reclamações abertas, perguntas sem resposta e mensagens não lidas, com prioridade P1/P2/P3 e agente dono (usada pela `sentinela`) | não |

Fluxos automáticos (triagem diária, desligamento, logs): veja `FLUXOS.md`.
| `ml_consulta` | Consulta livre (só leitura) em qualquer endpoint da API | não |

## Passo 4 (opcional): aviso no seu WhatsApp pela Evolution API

A triagem (`npm run fluxo:triagem`) pode mandar um aviso no seu WhatsApp quando aparece item urgente (P1). O aviso leva só contagens, sem dado de comprador. **Serve só para você**: nunca use para falar com comprador (o Mercado Livre proíbe).

1. Tenha a Evolution API rodando num servidor seu (VPS com Docker) e uma instância conectada pelo QR Code. Use um **número separado** do seu pessoal: a Evolution usa o WhatsApp Web, que não é a API oficial, e o número pode ser bloqueado.
2. No arquivo `.env` desta pasta, preencha `EVOLUTION_URL`, `EVOLUTION_INSTANCIA`, `EVOLUTION_APIKEY` e `WHATSAPP_AVISO_NUMERO` (só dígitos: 55 + DDD + número). Modelo em `.env.exemplo`.
3. Teste: `npm run fluxo:triagem`. Na tela aparece "Aviso enviado no WhatsApp" ou o motivo de não ter enviado.
4. Quer resumo em toda rodada, mesmo sem urgência? Ponha `WHATSAPP_RESUMO=1`. Para desligar só o WhatsApp: `WHATSAPP_AVISOS=off`.

## Passo 5 (opcional): atendente de orçamentos no WhatsApp

Você manda mensagem do seu WhatsApp para o chip da loja (ex.: "orçamento de 50 caixas 30x20x15") e o atendente pesquisa na internet e responde com os preços mais em conta. Usa o **Claude Code do notebook** com a sua assinatura do claude.ai: não precisa de API paga.

1. Faça o passo 4 (Evolution configurada no `.env`).
2. Instale o Claude Code: `npm install -g @anthropic-ai/claude-code`. Depois abra o PowerShell, digite `claude` e faça o login com a sua conta do claude.ai (uma vez só).
3. Ligue o atendente para abrir sozinho sempre que você entrar no Windows: `npm run atendente:auto` (já abre na hora, sem janela). Ver se está rodando: `npm run atendente:status`. Tirar: `npm run atendente:remover`. Para testar com janela aberta: `npm run atendente` (Ctrl+C para parar).
4. No WhatsApp, mande *ajuda* para o chip da loja para ver os exemplos. *novo* esquece a conversa anterior.

Como é seguro:
- Só responde ao número de `WHATSAPP_AVISO_NUMERO`. Mensagem de qualquer outra pessoa é ignorada.
- O Claude chamado pelo atendente só tem **WebSearch e WebFetch**: não lê seus arquivos, não roda comandos, não mexe na loja.
- O texto do pedido vai pela entrada padrão do programa, sem passar por shell.
- O log (`logs/atendente.jsonl`, na pasta do token) não guarda o texto das conversas.

Limites: só funciona com o notebook ligado; cada orçamento gasta parte do limite do seu plano do Claude; leva de 1 a 3 minutos. Desligar sem fechar: criar `FLUXOS_DESLIGADOS` na pasta do token ou rodar com `ATENDENTE=off`. Se o Claude Code estiver em outro lugar, informe o caminho em `CLAUDE_BIN` no `.env`.

## Limites conhecidos

- **Mercado Ads:** só leitura. O Mercado Livre bloqueia mudar campanha por integração. As mudanças continuam sendo feitas à mão no painel.
- **Conferido na documentação oficial (19/12/2026):** login e renovação, perguntas, reclamações (busca, detalhe, reputação, mensagens, histórico, anexos) e devoluções.
- **Ainda não conferido:** pedidos, envios, mensagens pós-venda, anúncios, visitas, tarifas e Mercado Ads. Se algum der erro, o Claude usa `ml_consulta` e eu ajusto.
- **Mensagem pós-venda:** o ML limita quando o vendedor pode iniciar conversa (por exemplo, antes do envio). Se for recusada, o erro diz o motivo.
- **Provas na reclamação:** a API aceita só **JPG, PNG e PDF de até 5 MB**. **Vídeo não é aceito**: tire fotos dos quadros que mostram o número de série e o produto embalado.
- **Limite de chamadas (erro 429):** o MCP espera e tenta de novo até 3 vezes; se continuar, avisa para tentar mais tarde.

## Testes

```bash
npm test
```

Roda contra um Mercado Livre simulado, sem tocar na sua conta.
