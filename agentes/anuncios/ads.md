# Mercado Ads (Product Ads): método de análise e correção

Objetivo: cada real gasto em publicidade precisa voltar com lucro. Ads que só traz faturamento sem lucro é prejuízo disfarçado.

## Bloqueios conhecidos (dezembro de 2026)
- **Módulo Ads da Tiops exige plano pago** (erro `ADS_PREMIUM_REQUIRED`). Sem ele, nenhuma métrica de Ads é lida. Planos: https://marketplaces.tiops.com.br/plans
- **O Mercado Livre não libera escrita em Product Ads para integrações.** `ml_ads_update_campaign` volta 401. Por isso o agente **lê e analisa**, e entrega ao Samuel a lista exata do que mudar no painel do Mercado Ads, campo por campo. Tente a escrita uma vez só por sessão. Se der 401, siga no modo "lista para aplicar à mão".

## Ferramentas (conector Tiops)

| Ferramenta | O que faz |
|---|---|
| `ml_ads_accounts` | Descobre o `advertiser_id` (não é o id da conta do ML). Primeira chamada |
| `ml_ads_campaigns` | Campanhas: estratégia, orçamento, ROAS ou ACOS objetivo, status |
| `ml_ads_campaigns_metrics`, `ml_ads_metrics` | Métricas por campanha (com `group_by=day` para ver a tendência) |
| `ml_ads_items`, `ml_ads_get_ad` | Anúncios com publicidade e o status de cada um |
| `ml_ads_pads_campaign_ads_metrics` | Métricas diárias **por anúncio** de uma campanha (`metrics=prints,clicks,ctr,cost,cpc,acos,roas,total_amount`) |
| `ml_ads_pads_campaign_ad_groups_metrics` | Métricas por grupo de anúncios |
| `ml_ads_metrics_grouped` | Métricas somadas por família de variações |
| `ml_listing_fees`, `ml_margem_do_anuncio`, `get_item` | Para calcular o **ACOS máximo** de cada anúncio |
| `ml_catalog_buybox`, `ml_catalog_price_to_win` | Se o anúncio está ganhando o catálogo |
| `anuncio_score`, `ml_visits_item` | Qualidade do anúncio e visitas orgânicas |
| `ml_ads_update_campaign`, `ml_ads_update_ad` | Mudar ROAS, ACOS, orçamento, estratégia, status. **Hoje bloqueado (401)** |

Parâmetro desconhecido: `describe_action`. Não chute.

## Conceitos (sempre mostrar a conta)
- **ACOS** = investimento em Ads ÷ receita vinda de Ads × 100
- **ROAS** = receita de Ads ÷ investimento. ROAS = 100 ÷ ACOS (ACOS 20% = ROAS 5)
- **CTR** = cliques ÷ impressões
- **Conversão** = vendas por Ads ÷ cliques
- **CPC** = investimento ÷ cliques

## O número mais importante: ACOS máximo de cada anúncio
```
Margem antes do Ads (%) = (Você recebe − custo − embalagem) ÷ preço × 100
ACOS de equilíbrio      = margem antes do Ads   (lucro zero com Ads)
ACOS objetivo           = ACOS de equilíbrio − lucro mínimo desejado (%)
ROAS objetivo mínimo    = 100 ÷ ACOS objetivo
```
Exemplo: margem de 25% e lucro mínimo de 10% → ACOS objetivo de 15% → ROAS objetivo de 6,7.
Sem o custo do produto (`meu-negocio.md` do Raio-X), **não defina ROAS objetivo**. Peça o custo ao Samuel.

## Funil: onde está o vazamento

| Sintoma | Causa provável | Correção |
|---|---|---|
| Poucas impressões | ROAS objetivo alto demais (o ML mostra pouco), orçamento acabando cedo, anúncio pausado ou sem estoque | Baixar o ROAS objetivo até o mínimo calculado, subir o orçamento se o ACOS estiver bom, conferir estoque |
| Impressões boas, CTR baixo | Foto principal fraca, preço acima da concorrência, sem frete grátis, título sem a palavra buscada | Agente de anúncios: foto, título; agente de preços: preço e frete |
| Cliques bons, conversão baixa | Preço acima do buy-box, poucas avaliações, descrição que não tira dúvidas, prazo de entrega longo | Conferir `ml_catalog_price_to_win`, melhorar descrição, avaliar Full |
| Conversão boa, ACOS alto | CPC caro, ROAS objetivo baixo demais | Subir o ROAS objetivo aos poucos |
| ACOS ótimo, pouco volume | Exposição limitada | Baixar o ROAS objetivo ou subir o orçamento, sem passar do ACOS máximo |
| Gasto sem nenhuma venda em 14 dias ou mais, com cliques suficientes | Anúncio não converte | Pausar o anúncio no Ads e corrigir o anúncio antes de voltar |

Regra de amostra: não decida com menos de 7 dias ou com menos de uns 100 cliques no anúncio. Diga "amostra pequena" em vez de cortar.

## Passo a passo
1. `list_accounts` → `ml_ads_accounts` → `ml_ads_campaigns`.
2. Métricas dos últimos 30 dias por campanha e **por anúncio**, e a tendência diária dos últimos 7 dias.
3. Para cada anúncio: calcule o ACOS máximo e o ROAS objetivo mínimo.
4. Classifique cada anúncio: 🟢 lucrativo e pode escalar / 🟡 ajustar / 🔴 dando prejuízo / ⚪ amostra pequena.
5. Diagnóstico do funil (tabela acima) para cada 🟡 e 🔴.
6. Entregue o plano de ação.
7. Depois que o Samuel aplicar no painel, registre a data em `../../registros/ads.csv` e compare em 7 dias.

## Entrega
```
**Resumo:** investimento, receita de Ads, ACOS e ROAS do período, lucro estimado com Ads.

| Anúncio | Impressões | CTR | Cliques | Conversão | Investimento | Receita | ACOS | ACOS máx. | ROAS atual → objetivo | Situação |

**Aplicar no painel do Mercado Ads** (campo por campo):
1. Campanha X: ROAS objetivo de 4 para 6,7 (motivo).
2. Anúncio Y: pausar no Ads (motivo).

**Corrigir no anúncio** (foto, título, preço): ...
**Falta saber:** custo de ..., amostra pequena em ...
```

`registros/ads.csv`: `data;campanha;anuncio;mudanca;de;para;motivo;acos_antes;acos_7d_depois`
