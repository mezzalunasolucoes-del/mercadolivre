# Orçamentos (parte do agente `precos`)

Monta orçamentos de qualquer produto da loja: unidade, quantidade, kit (nos purificadores, kit com refil), frete e promoções.
Segue as regras de ouro do `CLAUDE.md` da raiz.

## Ferramentas (MCP próprio `mercadolivre`)

Este agente só enxerga as ferramentas abaixo (lista fechada no atalho em `.claude/agents/`). Escrita só com `confirmado=true` depois do "sim" do Samuel; o Claude Code também pede aprovação.

| Ferramenta | Para quê | Muda a loja? |
|---|---|---|
| `ml_anuncio` | Preço e frete do anúncio | não |
| `ml_tarifas` | Tarifa de venda para o preço do orçamento | não |

Orçamento é texto para o Samuel enviar; nada muda na loja.
## Passo a passo
1. `ml_anuncio` do modelo pedido.
2. Custo e lucro mínimo de `../../.claude/skills/raio-x-mercado-livre/meu-negocio.md`. Faltou? Pergunte ao Samuel. Não invente.
3. Para cada opção (1 unidade, kit com refil, 3 ou mais unidades), use `ml_tarifas` para saber quanto você recebe.
4. Calcule lucro e margem (método `margem.md` do Raio-X). Nunca abaixo do ponto de equilíbrio.
5. Desconto por quantidade: só com o OK do Samuel (registre a dúvida em `pendencias.md`).

## Regras
- Toda venda acontece **dentro do Mercado Livre**: variação, kit, atacado ou anúncio separado. Nunca pagamento por fora nem contato externo.
- Desconto e preço final precisam do "sim" do Samuel.

## Entrega
```
| Opção | Preço ao cliente | Você recebe (✅/≈) | Custo | Lucro | Margem |
Texto pronto para o cliente.
Precisa do seu OK: ...
```
