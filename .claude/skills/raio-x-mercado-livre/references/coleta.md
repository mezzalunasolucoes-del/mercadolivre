# Coleta de dados (grátis)

Use a ferramenta mais barata que resolve. Testado em novembro de 2026.

## Mercado Livre

**O ML bloqueia robôs.** Em novembro de 2026: o Firecrawl passou na busca uma vez e caiu no CAPTCHA nas três seguintes; o navegador interno do app pede login; a API pública responde 403. **O caminho confiável é o Claude in Chrome, com o vendedor logado.** Tente o Firecrawl **uma vez**; se der CAPTCHA, vá para o Chrome. Sem Chrome, escreva "ML: não conferido" e siga com as outras lojas.

| O que | Como | Observação |
|---|---|---|
| Preços da busca | 1º Chrome: abra `https://lista.mercadolivre.com.br/<termo-com-hifens>` e use `get_page_text`. 2º (reserva) `firecrawl_scrape` na mesma URL, com `formats: ["query"]`, pedindo título, preço, frete grátis e link dos 10 primeiros | O Firecrawl é instável (cerca de 5 créditos por tentativa) e não mostra quantos venderam |
| Mais barato primeiro | Acrescente `_OrderId_PRICE` no fim da URL da busca | Útil para achar o piso |
| Quantos venderam | **Na própria busca**, no Chrome logado: cada card mostra "+X vendidos" e a nota. Não precisa abrir produto por produto | No Firecrawl, a página de produto cai num CAPTCHA |

**Extração rápida no Chrome:** a página demora para montar (o `get_page_text` pode vir vazio). Espere uns 2 segundos e rode no `javascript_tool` (até uns 8 itens por vez, porque respostas longas são cortadas):

```js
[...document.querySelectorAll('li.ui-search-layout__item')].slice(0,8).map((li,i)=>{const t=li.innerText.replace(/\s+/g,' ');const title=((li.querySelector('h3')||{}).innerText||'').slice(0,45);const vend=(t.match(/\+[\d.]+(mil)? vendidos/)||[''])[0];const cur=li.querySelector('.poly-price__current .andes-money-amount');return `${i+1}. ${title} | ${cur?cur.innerText.replace(/\s+/g,''):''} | ${vend}`}).join('\n')
```

O preço mostrado pode ser o do Pix ou de uma "Oferta do dia". Anote isso quando aparecer.
| "Você recebe" | No editar anúncio do vendedor (Chrome), ao lado do preço. Ou na lista de anúncios do projeto (ver meu-negocio.md) | É o número mais importante: já desconta a comissão, a tarifa fixa e o frete |
| Loja oficial ou Full | Na busca ou na página: selo "Loja oficial" ou o raio "FULL" | Concorrente com Full ou loja oficial é mais difícil de bater |

Se o Chrome não responder, peça ao vendedor que abra o Chrome e entre na extensão Claude. Enquanto isso, adiante a Amazon e o fornecedor.

## Amazon Brasil

- Fonte de dados `amazon-com-br`, capacidade `products/search` (via `alexandria_library_read`), com `{"query": "<termo>"}`.
- Traz de cerca de 48 itens o preço, o preço antigo, a nota e o número de avaliações (cerca de 5 créditos).
- Muitas avaliações indicam que o produto vende. Use como prova de demanda.
- Ignore itens que não são o mesmo produto (a busca mistura coisas parecidas).

## Shopee

- Busca: `https://shopee.com.br/search?keyword=<termo>` no Chrome. Pode pedir CAPTCHA, e quem resolve é o vendedor.
- Leia o preço e os "vendidos" de 3 a 5 itens. A Shopee arredonda os vendidos ("1mil+"), então não compare diferenças pequenas.
- Travou? Siga sem a Shopee e escreva "Shopee: não conferido".

## Fornecedor (custo)

- A página do produto no site do fornecedor: `firecrawl_scrape` com `formats: ["query"]`, perguntando o preço de atacado e o estoque. Ou use o script de estoque do projeto, se houver (ver meu-negocio.md).
- Confira se é a **mesma variação** (cor, tamanho e voltagem).

## Regras

- Uma busca por loja. Só abra uma página de produto para ver os vendidos (os 3 primeiros).
- Anote a data e a hora da coleta. Preço muda todo dia.
- Nunca faça login, compra ou pergunta em nome do vendedor durante a coleta.
