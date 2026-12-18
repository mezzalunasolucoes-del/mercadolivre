---
name: raio-x-mercado-livre
description: Raio-X de produto para quem vende no Mercado Livre (e na Shopee), de graça e sem assinatura. Junta o preço dos concorrentes no ML, na Shopee e na Amazon Brasil, quantos eles venderam, o custo real no fornecedor e o "Você recebe" do próprio ML. Devolve um veredito (vale / cuidado / não vale), o preço certo, o lucro de verdade e o que mudar no anúncio. Use quando o usuário disser "analisa esse produto", "meu preço está bom?", "qual preço cobrar", "quanto vou lucrar", "vale a pena vender isso?", "por que meu anúncio não vende", "compara com a concorrência", "pesquisa de concorrência", "raio-x", ou mandar um link do ML, da Shopee ou do fornecedor.
---

# Raio-X Mercado Livre

Uma análise curta e honesta de **um produto por vez**: quanto o mercado cobra, quanto vende, quanto sobra no seu bolso e o que fazer agora.

Método inspirado nas skills públicas do JoomPulse (licença MIT), com quatro diferenças:

| | JoomPulse | Raio-X |
|---|---|---|
| Custo | Assinatura paga | Grátis (Firecrawl, navegador e Amazon) |
| Lucro | Estimado com tabela de taxas | Usa o **"Você recebe" real** do ML e o **custo real** do fornecedor |
| Lojas | ML ou Shopee, uma por vez | ML, Shopee **e Amazon** lado a lado, sem misturar números |
| Anúncio | Só aponta o problema | Aponta o problema **e já entrega título e descrição novos** |

## Regras de ouro

1. **Nunca invente número.** Faltou um dado, mostre `—` e diga o que falta.
2. **Separe o dado real do estimado.** Marque cada número com ✅ (visto na página ou informado pelo vendedor) ou ≈ (estimado).
3. **Nunca recomende um preço abaixo do ponto de equilíbrio** (o preço em que o lucro é zero).
4. **Não misture lojas.** Mostre cada uma na sua linha. Compare a faixa de preço, nunca some os números.
5. **Veredito primeiro, tabela depois.** O vendedor quer a resposta, não os bastidores.
6. **Só leitura.** Esta skill não muda preço nem anúncio. Qualquer mudança é outra etapa, com o "sim" do vendedor.
7. **Português simples.** Frases curtas e preços completos (`R$ 24,90`).
8. **O "cuidado" continua "cuidado"** mesmo se o vendedor quiser ouvir "vale".

## Passo 0 — Configuração do vendedor

Leia `meu-negocio.md` nesta pasta, se existir. Ele diz quem é o fornecedor, onde está a lista de anúncios, os custos, a regra de lucro mínimo e quais ferramentas existem. Se não existir, use `meu-negocio.exemplo.md` como guia e pergunte só o que faltar (custo e preço).

## Passo 1 — Qual é a pergunta?

Escolha **um** modo:

| O vendedor quer saber… | Modo | Guia |
|---|---|---|
| "Meu preço está bom?" ou "Qual preço cobrar?" | **A. Preço** | [references/preco.md](references/preco.md) |
| "Vale a pena vender isso?" (produto novo) | **B. Validar** | [references/validar.md](references/validar.md) |
| "Por que meu anúncio não vende?" | **C. Anúncio** | [references/anuncio.md](references/anuncio.md) |
| Pergunta geral ("analisa esse produto") | **A + B**, em versão curta | os dois |

Todos os modos usam [references/margem.md](references/margem.md) para o lucro e [references/coleta.md](references/coleta.md) para buscar os dados.

## Passo 2 — Identificar o produto

- **Link do ML** (`MLB…`), **link da Shopee** ou **link do fornecedor**: leia a página e pegue o nome, a variação e as medidas.
- **Só o nome**: monte de 1 a 3 termos de busca do jeito que o cliente digitaria ("touca gel enxaqueca").
- Compare **o mesmo produto**: mesmo tipo, tamanho e quantidade. Um kit de 2 não se compara com 1 unidade. Separe os parecidos dos iguais.

## Passo 3 — Coletar os dados (ver coleta.md)

Mínimo para um Raio-X:
- De 5 a 10 concorrentes no ML, com preço, frete grátis e, nos 3 principais, quantos venderam.
- Na Amazon Brasil, de 5 a 10 preços com nota e número de avaliações.
- Na Shopee, de 3 a 5 preços, se der (CAPTCHA é com o vendedor; se travar, siga sem ela e avise).
- O custo no fornecedor e se tem estoque.
- O "Você recebe" do ML no preço atual. Se não tiver, faça a estimativa da margem.md e marque com ≈.

Gaste pouco: uma busca por loja. Não abra 20 páginas.

## Passo 4 — Analisar

1. **Faixa que vende:** onde está a maioria dos concorrentes que **têm vendas**. Use a faixa, não a média, porque a média engana.
2. **Onde o vendedor está:** abaixo, dentro ou acima da faixa.
3. **Disputa:** quantos vendem o mesmo produto, se há loja oficial ou Full no topo e se os preços estão caindo (guerra de preço).
4. **Lucro:** use margem.md no preço atual e em mais 2 preços da faixa.
5. **Veredito:** use a tabela do modo escolhido.

## Passo 5 — Resposta (formato fixo)

```
**Veredito:** ✅ Vale / ⚠️ Cuidado / ❌ Não vale (confiança: alta, média ou baixa)
Uma frase explicando o motivo.

**Faça agora:** 1 a 3 ações, da mais importante para a menos importante.

| Loja | Faixa que vende | Mais barato | Seu preço |
| Lucro em cada preço (tabela da margem.md) |
| Top 3 concorrentes: preço, vendidos, frete, o que fazem melhor |

**Falta saber:** o que não deu para conferir.
```

Coloque o link de cada concorrente citado. Diga a data da coleta.

## Passo 6 — Guardar o histórico

Acrescente uma linha por loja em `historico.csv` (na pasta definida em `meu-negocio.md`, ou nesta pasta):
`data;produto;loja;faixa_min;faixa_max;mais_barato;seu_preco;lucro;veredito`

Na próxima análise do mesmo produto, compare com a linha anterior e diga o que mudou. É assim que se vê uma guerra de preço começando, sem assinatura.

## Passo 7 — Próximo passo

Ofereça **uma** ação concreta: mudar o preço, reescrever o título e a descrição (Modo C) ou analisar o próximo produto. Mudanças no anúncio só acontecem com o "sim" do vendedor.
