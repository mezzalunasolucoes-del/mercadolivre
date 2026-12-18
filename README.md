# Central de vendas: purificadores Electrolux no Mercado Livre

Agentes de IA (Claude Code) para atender, orçar, defender reclamações e analisar o mercado dos purificadores **Electrolux PE12G** e **PE15P**.

## Estrutura

```
CLAUDE.md                  regras gerais e divisão dos setores
.claude/agents/            um agente por setor
  atendimento.md           dúvidas de compradores
  orcamentos.md            orçamentos e kits
  reclamacoes.md           reclamações, devoluções, mediações
  suporte-ml.md            mensagens para o suporte do Mercado Livre
  mercado-precos.md        preço, concorrência, margem
  anuncios.md              título, descrição, fotos
.claude/skills/raio-x-mercado-livre/   skill Raio-X (MIT, por vitor2023zelda-ui)
.claude/settings.json      ativa o plugin JoomPulse (MIT, por Joom)
.mcp.json                  conector tiops (conta do Mercado Livre)
conhecimento/              ficha dos produtos e método de reclamações
modelos/respostas.md       respostas prontas
registros/                 pendências, casos de reclamação, histórico de preços
```

## Para funcionar

1. **Conector tiops:** adicione `https://mcp.tiops.com.br/mcp` em claude.ai → Configurações → Conectores e abra uma sessão nova.
2. **JoomPulse (opcional, pago):** adicione `https://joompulse.com/mcp` do mesmo jeito e faça login. Sem ele, só o Raio-X (grátis) funciona.
3. Copie `.claude/skills/raio-x-mercado-livre/meu-negocio.exemplo.md` para `meu-negocio.md` e preencha. Esse arquivo não vai para o GitHub.
4. Responda as pendências em `registros/pendencias.md`.

## Créditos

- [Raio-X Mercado Livre](https://github.com/vitor2023zelda-ui/raio-x-mercado-livre), licença MIT
- [JoomPulse Skills](https://github.com/joomcode/joompulse-skills), licença MIT
