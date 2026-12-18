// Ferramentas do MCP. Leitura roda direto. Escrita exige confirmado=true;
// sem isso devolve uma prévia do que seria enviado e não muda nada.

import { api, userId } from "./ml.mjs";

const str = (description) => ({ type: "string", description });
const num = (description) => ({ type: "number", description });
const PAGE = {
  limit: num("Quantos itens trazer (padrão 50)."),
  offset: num("A partir de qual item (padrão 0)."),
};
const CONFIRM = {
  confirmado: {
    type: "boolean",
    description:
      "true só depois do 'sim' explícito do Samuel. Sem true, a ferramenta só mostra a prévia e não muda nada.",
  },
};

function defineTool({ name, description, props = {}, required = [], write = false, run }) {
  return {
    name,
    description: write ? `${description} [ESCRITA: precisa de confirmado=true]` : description,
    inputSchema: {
      type: "object",
      properties: write ? { ...props, ...CONFIRM } : props,
      required,
      additionalProperties: false,
    },
    annotations: write
      ? { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
      : { readOnlyHint: true, openWorldHint: true },
    run: write
      ? async (args) => {
          const plan = await run(args, false);
          if (args.confirmado !== true) {
            return { previa: plan.preview, aviso: "Nada foi enviado. Peça o 'sim' do Samuel e chame de novo com confirmado=true." };
          }
          return run(args, true);
        }
      : run,
  };
}

const ITEM_FIELDS = [
  "id", "title", "price", "original_price", "available_quantity", "sold_quantity", "status",
  "listing_type_id", "catalog_listing", "category_id", "permalink", "health", "date_created", "last_updated",
];
const slimItem = (it) => Object.fromEntries(ITEM_FIELDS.filter((k) => k in it).map((k) => [k, it[k]]));

async function multigetItems(ids, attributes) {
  const out = [];
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    const res = await api("GET", "/items", { query: { ids: chunk.join(","), attributes } });
    for (const r of res) out.push(r.code === 200 ? r.body : { id: r.body?.id, erro: r.code });
  }
  return out;
}

const ADS_METRICS =
  "clicks,prints,ctr,cost,cpc,acos,roas,cvr,units_quantity,direct_units_quantity,indirect_units_quantity,direct_amount,indirect_amount,total_amount";

async function advertiserId(given) {
  if (given) return given;
  const res = await api("GET", "/advertising/advertisers", {
    query: { product_id: "PADS" },
    headers: { "api-version": "1" },
  });
  const adv = res?.advertisers?.find((a) => a.site_id === "MLB") || res?.advertisers?.[0];
  if (!adv) throw new Error("Nenhuma conta de Product Ads encontrada para este vendedor.");
  return adv.advertiser_id;
}

export const tools = [
  // ---------- Conta ----------
  defineTool({
    name: "ml_eu",
    description: "Dados da conta logada: id, apelido, reputação (cor, nível, reclamações, atrasos, cancelamentos) e status de vendedor.",
    run: async () => {
      const id = await userId();
      const u = await api("GET", `/users/${id}`);
      return {
        id: u.id,
        nickname: u.nickname,
        site_id: u.site_id,
        permalink: u.permalink,
        seller_reputation: u.seller_reputation,
        status: u.status,
      };
    },
  }),

  // ---------- Anúncios ----------
  defineTool({
    name: "ml_listar_anuncios",
    description: "Lista os anúncios do vendedor com preço, estoque, vendidos, tipo e status.",
    props: { status: str("active, paused ou closed (padrão active)."), ...PAGE },
    run: async ({ status = "active", limit = 50, offset = 0 }) => {
      const id = await userId();
      const s = await api("GET", `/users/${id}/items/search`, { query: { status, limit, offset } });
      const items = s.results?.length ? await multigetItems(s.results) : [];
      return { total: s.paging?.total, offset, anuncios: items.map((it) => (it.erro ? it : slimItem(it))) };
    },
  }),
  defineTool({
    name: "ml_anuncio",
    description: "Detalhe completo de um anúncio (atributos, fotos, frete, garantia) e a descrição.",
    props: { item_id: str("Ex.: MLB1234567890.") },
    required: ["item_id"],
    run: async ({ item_id }) => {
      const [item, desc] = await Promise.all([
        api("GET", `/items/${item_id}`),
        api("GET", `/items/${item_id}/description`).catch(() => null),
      ]);
      return { ...item, descricao: desc?.plain_text ?? null };
    },
  }),
  defineTool({
    name: "ml_visitas",
    description: "Visitas de um ou mais anúncios por dia nos últimos N dias.",
    props: { item_id: str("Um id de anúncio."), dias: num("Últimos N dias (padrão 30).") },
    required: ["item_id"],
    run: async ({ item_id, dias = 30 }) =>
      api("GET", `/items/${item_id}/visits/time_window`, { query: { last: dias, unit: "day" } }),
  }),
  defineTool({
    name: "ml_tarifas",
    description: "Tarifa de venda do ML para um preço, categoria e tipo de anúncio (gold_special = Clássico, gold_pro = Premium).",
    props: {
      preco: num("Preço de venda em reais."),
      category_id: str("Categoria do anúncio (vem em ml_anuncio)."),
      listing_type_id: str("gold_special ou gold_pro (opcional)."),
    },
    required: ["preco", "category_id"],
    run: async ({ preco, category_id, listing_type_id }) =>
      api("GET", "/sites/MLB/listing_prices", { query: { price: preco, category_id, listing_type_id } }),
  }),
  defineTool({
    name: "ml_alterar_anuncio",
    description: "Muda preço, estoque ou status (active/paused) de um anúncio.",
    write: true,
    props: {
      item_id: str("Id do anúncio."),
      preco: num("Novo preço (opcional)."),
      estoque: num("Nova quantidade disponível (opcional)."),
      status: str("active ou paused (opcional)."),
    },
    required: ["item_id"],
    run: async ({ item_id, preco, estoque, status }, go) => {
      const body = {};
      if (preco !== undefined) body.price = preco;
      if (estoque !== undefined) body.available_quantity = estoque;
      if (status !== undefined) body.status = status;
      if (!Object.keys(body).length) throw new Error("Informe preco, estoque ou status.");
      if (!go) {
        const atual = await api("GET", `/items/${item_id}`, { query: { attributes: "id,title,price,available_quantity,status" } });
        return { preview: { anuncio: atual, mudar_para: body } };
      }
      return slimItem(await api("PUT", `/items/${item_id}`, { body }));
    },
  }),
  defineTool({
    name: "ml_alterar_descricao",
    description: "Troca a descrição (texto puro) de um anúncio. Substitui a descrição inteira.",
    write: true,
    props: { item_id: str("Id do anúncio."), texto: str("Descrição nova completa, sem HTML.") },
    required: ["item_id", "texto"],
    run: async ({ item_id, texto }, go) => {
      if (!go) return { preview: { item_id, descricao_nova: texto } };
      return api("PUT", `/items/${item_id}/description`, { query: { api_version: 2 }, body: { plain_text: texto } });
    },
  }),

  // ---------- Perguntas ----------
  defineTool({
    name: "ml_perguntas",
    description: "Perguntas de compradores nos anúncios. Padrão: só as sem resposta, mais antigas primeiro.",
    props: {
      status: str("UNANSWERED (padrão), ANSWERED ou vazio para todas."),
      item_id: str("Filtrar por um anúncio (opcional)."),
      ...PAGE,
    },
    run: async ({ status = "UNANSWERED", item_id, limit = 50, offset = 0 }) => {
      const id = await userId();
      const r = await api("GET", "/questions/search", {
        query: { seller_id: id, status, item: item_id, limit, offset, api_version: 4, sort_fields: "date_created", sort_types: "ASC" },
      });
      return {
        total: r.total,
        perguntas: (r.questions || []).map((q) => ({
          id: q.id,
          item_id: q.item_id,
          data: q.date_created,
          pergunta: q.text,
          status: q.status,
          resposta: q.answer?.text ?? null,
          comprador_id: q.from?.id,
        })),
      };
    },
  }),
  defineTool({
    name: "ml_responder_pergunta",
    description: "Publica a resposta de uma pergunta. Fica pública no anúncio e não dá para editar.",
    write: true,
    props: { question_id: num("Id da pergunta."), texto: str("Resposta, até 2.000 caracteres, sem contato externo.") },
    required: ["question_id", "texto"],
    run: async ({ question_id, texto }, go) => {
      if (!go) {
        const q = await api("GET", `/questions/${question_id}`, { query: { api_version: 4 } });
        return { preview: { pergunta: q.text, item_id: q.item_id, resposta: texto } };
      }
      return api("POST", "/answers", { body: { question_id, text: texto } });
    },
  }),

  // ---------- Vendas e envios ----------
  defineTool({
    name: "ml_vendas",
    description: "Vendas recentes do vendedor (mais novas primeiro), com itens, valor, status e id do envio.",
    props: {
      status: str("paid, cancelled etc. (opcional)."),
      desde: str("Data inicial ISO, ex.: 2026-12-01T00:00:00.000-03:00 (opcional)."),
      ...PAGE,
    },
    run: async ({ status, desde, limit = 50, offset = 0 }) => {
      const id = await userId();
      const r = await api("GET", "/orders/search", {
        query: { seller: id, sort: "date_desc", "order.status": status, "order.date_created.from": desde, limit, offset },
      });
      return {
        total: r.paging?.total,
        vendas: (r.results || []).map((o) => ({
          id: o.id,
          pack_id: o.pack_id,
          data: o.date_created,
          status: o.status,
          total: o.total_amount,
          itens: o.order_items?.map((i) => ({ id: i.item?.id, titulo: i.item?.title, qtd: i.quantity, preco: i.unit_price, tarifa: i.sale_fee })),
          envio_id: o.shipping?.id,
          comprador_id: o.buyer?.id,
          tags: o.tags,
        })),
      };
    },
  }),
  defineTool({
    name: "ml_venda",
    description: "Detalhe de uma venda (pedido), incluindo pagamentos e tarifas.",
    props: { order_id: str("Id do pedido.") },
    required: ["order_id"],
    run: async ({ order_id }) => api("GET", `/orders/${order_id}`),
  }),
  defineTool({
    name: "ml_envio",
    description: "Detalhe e histórico do envio: status, rastreio, datas de postagem e entrega. Útil como prova em reclamação.",
    props: { shipment_id: str("Id do envio (vem em ml_vendas).") },
    required: ["shipment_id"],
    run: async ({ shipment_id }) => {
      const h = { "x-format-new": "true" };
      const [envio, historico] = await Promise.all([
        api("GET", `/shipments/${shipment_id}`, { headers: h }),
        api("GET", `/shipments/${shipment_id}/history`, { headers: h }).catch(() => null),
      ]);
      return { envio, historico };
    },
  }),

  // ---------- Mensagens pós-venda ----------
  defineTool({
    name: "ml_mensagens_nao_lidas",
    description: "Conversas pós-venda com mensagens não lidas.",
    run: async () => api("GET", "/messages/unread", { query: { role: "seller", tag: "post_sale" } }),
  }),
  defineTool({
    name: "ml_mensagens",
    description: "Conversa pós-venda de uma venda (use o pack_id; se não houver, o id do pedido). Não marca como lida.",
    props: { pack_id: str("pack_id ou id do pedido.") },
    required: ["pack_id"],
    run: async ({ pack_id }) => {
      const id = await userId();
      return api("GET", `/messages/packs/${pack_id}/sellers/${id}`, { query: { tag: "post_sale", mark_as_read: false } });
    },
  }),
  defineTool({
    name: "ml_enviar_mensagem",
    description: "Envia mensagem pós-venda ao comprador. Sem telefone, e-mail ou link externo.",
    write: true,
    props: {
      pack_id: str("pack_id ou id do pedido."),
      comprador_id: num("Id do comprador (vem em ml_vendas)."),
      texto: str("Mensagem, até 350 caracteres."),
    },
    required: ["pack_id", "comprador_id", "texto"],
    run: async ({ pack_id, comprador_id, texto }, go) => {
      if (!go) return { preview: { pack_id, para: comprador_id, texto } };
      const id = await userId();
      return api("POST", `/messages/packs/${pack_id}/sellers/${id}`, {
        query: { tag: "post_sale" },
        body: { from: { user_id: id }, to: { user_id: comprador_id }, text: texto },
      });
    },
  }),

  // ---------- Reclamações ----------
  defineTool({
    name: "ml_reclamacoes",
    description: "Reclamações e mediações do vendedor. Padrão: abertas.",
    props: { status: str("opened (padrão) ou closed."), ...PAGE },
    run: async ({ status = "opened", limit = 30, offset = 0 }) =>
      api("GET", "/post-purchase/v1/claims/search", { query: { status, limit, offset, sort: "date_created:desc" } }),
  }),
  defineTool({
    name: "ml_reclamacao",
    description: "Tudo de uma reclamação: dados, detalhe, motivo, se afeta a reputação, resoluções esperadas e mensagens.",
    props: { claim_id: str("Id da reclamação.") },
    required: ["claim_id"],
    run: async ({ claim_id }) => {
      const base = `/post-purchase/v1/claims/${claim_id}`;
      const opt = (p) => api("GET", p).catch((e) => ({ erro: e.message, resposta: e.body }));
      const [claim, detalhe, afeta_reputacao, resolucoes, mensagens, devolucao] = await Promise.all([
        api("GET", base),
        opt(`${base}/detail`),
        opt(`${base}/affects-reputation`),
        opt(`${base}/expected-resolutions`),
        opt(`${base}/messages`),
        opt(`/post-purchase/v2/claims/${claim_id}/returns`),
      ]);
      const motivo = claim.reason_id ? await opt(`/post-purchase/v1/claims/reasons/${claim.reason_id}`) : null;
      return { claim, motivo, detalhe, afeta_reputacao, resolucoes, mensagens, devolucao };
    },
  }),
  defineTool({
    name: "ml_mensagem_reclamacao",
    description: "Envia mensagem dentro de uma reclamação, para o comprador ou para o mediador do ML.",
    write: true,
    props: {
      claim_id: str("Id da reclamação."),
      para: str("complainant (comprador) ou mediator (mediador)."),
      texto: str("Mensagem com os fatos, sem acusar o comprador."),
    },
    required: ["claim_id", "para", "texto"],
    run: async ({ claim_id, para, texto }, go) => {
      if (!["complainant", "mediator"].includes(para)) throw new Error("para deve ser complainant ou mediator.");
      if (!go) return { preview: { claim_id, para, texto } };
      return api("POST", `/post-purchase/v1/claims/${claim_id}/actions/send-message`, {
        body: { receiver_role: para, message: texto },
      });
    },
  }),

  // ---------- Mercado Ads ----------
  defineTool({
    name: "ml_ads_campanhas",
    description: "Campanhas de Product Ads com métricas do período: impressões, cliques, CTR, custo, ACOS, ROAS, vendas.",
    props: {
      desde: str("Data inicial AAAA-MM-DD."),
      ate: str("Data final AAAA-MM-DD."),
      advertiser_id: str("Opcional; descoberto sozinho."),
      metricas: str(`Lista separada por vírgula (padrão: ${ADS_METRICS}).`),
    },
    required: ["desde", "ate"],
    run: async ({ desde, ate, advertiser_id, metricas = ADS_METRICS }) => {
      const adv = await advertiserId(advertiser_id);
      return api("GET", `/advertising/MLB/advertisers/${adv}/product_ads/campaigns/search`, {
        query: { limit: 50, offset: 0, date_from: desde, date_to: ate, metrics: metricas, metrics_summary: true },
        headers: { "api-version": "2" },
      });
    },
  }),
  defineTool({
    name: "ml_ads_anuncios",
    description: "Métricas de Product Ads anúncio por anúncio no período (funil completo por anúncio).",
    props: {
      desde: str("Data inicial AAAA-MM-DD."),
      ate: str("Data final AAAA-MM-DD."),
      campaign_id: str("Filtrar por campanha (opcional)."),
      advertiser_id: str("Opcional; descoberto sozinho."),
      metricas: str("Lista separada por vírgula (opcional)."),
      ...PAGE,
    },
    required: ["desde", "ate"],
    run: async ({ desde, ate, campaign_id, advertiser_id, metricas = ADS_METRICS, limit = 50, offset = 0 }) => {
      const adv = await advertiserId(advertiser_id);
      return api("GET", `/advertising/MLB/advertisers/${adv}/product_ads/ads/search`, {
        query: {
          limit, offset, date_from: desde, date_to: ate, metrics: metricas, metrics_summary: true,
          "filters[campaign_id]": campaign_id,
        },
        headers: { "api-version": "2" },
      });
    },
  }),

  // ---------- Genérica ----------
  defineTool({
    name: "ml_consulta",
    description:
      "Consulta livre (só GET) em qualquer endpoint da API do Mercado Livre, para o que as outras ferramentas não cobrem. Ex.: /users/{id}, /items/{id}/prices.",
    props: {
      caminho: str("Começa com /, ex.: /sites/MLB/search."),
      parametros: { type: "object", description: "Parâmetros da URL (opcional).", additionalProperties: true },
      cabecalhos: { type: "object", description: "Cabeçalhos extras, ex.: {\"api-version\": \"2\"} (opcional).", additionalProperties: { type: "string" } },
    },
    required: ["caminho"],
    run: async ({ caminho, parametros, cabecalhos }) => {
      if (/oauth/i.test(caminho)) throw new Error("Caminho não permitido.");
      return api("GET", caminho, { query: parametros, headers: cabecalhos });
    },
  }),
];
