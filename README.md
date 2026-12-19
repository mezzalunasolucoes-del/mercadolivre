# Central de vendas: loja do Samuel no Mercado Livre

Agentes de IA (Claude Code) para atender, orçar, defender reclamações, analisar o mercado e pesquisar produtos novos. Hoje: purificadores **Electrolux PE12G** e **PE15P**. Em estudo: sex shop (categoria Adultos). Produto novo não ganha agente novo: ganha uma ficha em `conhecimento/`.

## Estrutura

```
CLAUDE.md                    regras gerais e divisão dos setores
agentes/                     uma pasta por agente, cada uma com seu CLAUDE.md
  sentinela/                 triagem: fila P1/P2/P3 e quem chamar (só lê)
  atendimento/               dúvidas de compradores + respostas.md
  reclamacoes/               reclamações e devoluções + metodo.md + respostas.md
  conta/                     reputação, cancelamentos, atrasos, suporte do ML
  ads/                       Mercado Ads (ROAS, ACOS)
  anuncios/                  título, descrição, fotos
  precos/                    preço, margem, concorrência + orcamentos.md
mcp-mercadolivre/            MCP próprio ligado na API oficial do ML (com testes)
.claude/agents/              atalhos para chamar cada agente como subagente
.claude/skills/raio-x-mercado-livre/   skill Raio-X (MIT, por vitor2023zelda-ui)
.claude/settings.json        ativa o plugin JoomPulse (MIT, por Joom)
conhecimento/produtos.md     índice das fichas de produto
  purificadores-electrolux.md   ficha dos PE12G e PE15P
  sex-shop.md                   pesquisa inicial de sex shop (números ficam fora do GitHub)
registros/                   pendências, casos de reclamação, histórico de preços
```

## Como usar cada agente

- **Na mesma conversa:** peça direto ("responde as perguntas sem resposta", "analisa as reclamações abertas") e o agente certo é chamado.
- **Numa sessão separada por setor:** abra uma sessão nova neste repositório e comece com, por exemplo, "Você é o agente reclamacoes: siga agentes/reclamacoes/CLAUDE.md".

## Para funcionar

1. **MCP próprio do Mercado Livre (recomendado):** acesso direto à API oficial, sem intermediário. Siga `mcp-mercadolivre/README.md`: criar o app grátis no ML, rodar `npm run auth` e abrir o projeto no Claude Code.
1. **Conector Tiops (opcional, fora dos agentes):** o plano grátis bloqueia as ações. Para usar: adicione `https://mcp.tiops.com.br/mcp` em claude.ai → Configurações → Conectores e abra uma sessão nova. Depois vincule a conta do Mercado Livre em https://marketplaces.tiops.com.br.
2. **JoomPulse (opcional, pago):** adicione `https://joompulse.com/mcp` do mesmo jeito e faça login. Sem ele, só o Raio-X (grátis) funciona.
3. Copie `.claude/skills/raio-x-mercado-livre/meu-negocio.exemplo.md` para `meu-negocio.md` e preencha. Esse arquivo não vai para o GitHub.
4. Responda as pendências em `registros/pendencias.md`.

## Créditos

- [Raio-X Mercado Livre](https://github.com/vitor2023zelda-ui/raio-x-mercado-livre), licença MIT
- [JoomPulse Skills](https://github.com/joomcode/joompulse-skills), licença MIT
