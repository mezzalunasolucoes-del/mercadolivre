// Ferramentas do MCP. Leitura roda direto. Escrita exige confirmado=true;
// sem isso devolve uma prévia do que seria enviado e não muda nada.

import { readFile, stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import { api, userId, upload } from "./ml.mjs";
import { montarFila, normalizarMensagens, REGRAS } from "./triagem.mjs";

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
  repetir: {
    type: "boolean",
    description: "Só para enviar DE PROPÓSITO a mesma ação de novo em menos de 10 minutos (com novo 'sim' do Samuel).",
  },
};

// Trava contra envio em dobro: a mesma escrita (mesmos parâmetros) não sai duas vezes em 10 minutos,
// nem duas ao mesmo tempo. Protege contra repetição depois de erro de prazo ou "sim" dado duas vezes.
export const JANELA_DUPLICIDADE_MS = 10 * 60 * 1000;
const enviados = new Map();
const chaveEscrita = (name, args) =>
  name + JSON.stringify(Object.keys(args).filter((k) => k !== "confirmado" && k !== "repetir").sort().map((k) => [k, args[k]]));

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
          const chave = chaveEscrita(name, args);
          const antes = enviados.get(chave);
          if (antes && !args.repetir && (antes === "enviando" || Date.now() - antes < JANELA_DUPLICIDADE_MS)) {
            const quando = antes === "enviando" ? "está sendo enviada agora" : `já foi enviada há ${Math.max(1, Math.round((Date.now() - antes) / 60000))} min`;
            throw new Error(`Esta mesma ação ${quando}. Confira no Mercado Livre se entrou. Para enviar de novo de propósito, peça novo 'sim' ao Samuel e use repetir=true.`);
          }
          enviados.set(chave, "enviando");
          try {
            const r = await run(args, true);
            enviados.set(chave, Date.now());
            return r;
          } catch (e) {
            // erro de prazo ou de conexão: pode ter entrado no ML, então continua travado
            if (e?.status === 504 || e?.status === 0) enviados.set(chave, Date.now());
            else enviados.delete(chave);
            throw e;
          }
        }
      : run,
  };
}

const ITEM_FIELDS = [
  "id", "title", "price", "original_price", "available_quantity", "sold_quantity", "status",
  "listing_type_id", "catalog_listing", "category_id", "permalink", "health", "date_created", "last_updated",
];
const slimItem = (it) => Object.fromEntries(ITEM_FIELDS.filter((k) => k in it).map((k) => [k, it[k]]));

// Regras oficiais de anexo em reclamação: JPG, PNG ou PDF; até 5 MB; nome com até 125
// caracteres, só letras, números, ponto, hífen e sublinhado.
const PROVA_TIPOS = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".pdf": "application/pdf" };
export async function lerProva(caminho) {
  const mime = PROVA_TIPOS[extname(caminho).toLowerCase()];
  if (!mime) throw new Error("Formato não aceito. Use JPG, PNG ou PDF (vídeo não é aceito: tire fotos dos quadros principais).");
  const info = await stat(caminho);
  if (info.size > 5 * 1024 * 1024) throw new Error("Arquivo maior que 5 MB.");
  const filename = basename(caminho).replace(/[^a-zA-Z0-9_.-]/g, "_").slice(-125);
  return { bytes: await readFile(caminho), filename, mime, size: info.size };
}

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

const CABECALHOS_CONSULTA = new Set(["api-version", "x-format-new", "accept-language"]);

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
    description: "Perguntas recebidas nos anúncios do vendedor. Padrão: só as sem resposta, mais antigas primeiro.",
    props: {
      status: str("UNANSWERED (padrão), ANSWERED ou TODAS."),
      item_id: str("Filtrar por um anúncio (opcional)."),
      ...PAGE,
    },
    run: async ({ status = "UNANSWERED", item_id, limit = 50, offset = 0 }) => {
      // Endpoint documentado: /my/received_questions/search. O filtro de status é aplicado aqui
      // também, porque a documentação não garante que o parâmetro seja aceito.
      const r = await api("GET", "/my/received_questions/search", {
        query: { status: status === "TODAS" ? undefined : status, item: item_id, limit, offset, api_version: 4 },
      });
      const all = (r.questions || [])
        .filter((q) => status === "TODAS" || q.status === status)
        .filter((q) => !item_id || q.item_id === item_id)
        .sort((x, y) => String(x.date_created).localeCompare(String(y.date_created)));
      return {
        total: r.total,
        perguntas: all.map((q) => ({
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
    run: async ({ status = "opened", limit = 30, offset = 0 }) => {
      // Filtros como no exemplo oficial: vendedor como respondent + status.
      const id = await userId();
      return api("GET", "/post-purchase/v1/claims/search", {
        query: { "players.user_id": id, "players.role": "respondent", status, limit, offset },
      });
    },
  }),
  defineTool({
    name: "ml_reclamacao",
    description: "Tudo de uma reclamação: dados, detalhe, motivo, se afeta a reputação, mensagens, histórico de status e de ações, e devolução.",
    props: { claim_id: str("Id da reclamação.") },
    required: ["claim_id"],
    run: async ({ claim_id }) => {
      const base = `/post-purchase/v1/claims/${claim_id}`;
      const opt = (p) => api("GET", p).catch((e) => ({ erro: e.message, resposta: e.body }));
      const [claim, detalhe, afeta_reputacao, mensagens, historico_status, historico_acoes, devolucao] = await Promise.all([
        api("GET", base),
        opt(`${base}/detail`),
        opt(`${base}/affects-reputation`),
        opt(`${base}/messages`),
        opt(`${base}/status-history`),
        opt(`${base}/actions-history`),
        opt(`/post-purchase/v2/claims/${claim_id}/returns`),
      ]);
      const motivo = claim.reason_id ? await opt(`/post-purchase/v1/claims/reasons/${claim.reason_id}`) : null;
      return { claim, motivo, detalhe, afeta_reputacao, mensagens, historico_status, historico_acoes, devolucao };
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
      anexos: {
        type: "array",
        items: { type: "string" },
        description: "Nomes de arquivo devolvidos por ml_anexar_prova (opcional).",
      },
    },
    required: ["claim_id", "para", "texto"],
    run: async ({ claim_id, para, texto, anexos = [] }, go) => {
      if (!["complainant", "mediator"].includes(para)) throw new Error("para deve ser complainant ou mediator.");
      if (!go) return { preview: { claim_id, para, texto, anexos } };
      const body = { receiver_role: para, message: texto };
      if (anexos.length) body.attachments = anexos;
      return api("POST", `/post-purchase/v1/claims/${claim_id}/actions/send-message`, { body });
    },
  }),
  defineTool({
    name: "ml_anexar_prova",
    description:
      "Envia um arquivo de prova para uma reclamação (JPG, PNG ou PDF, até 5 MB; vídeo não é aceito pela API). Devolve o nome do arquivo para usar em ml_mensagem_reclamacao.",
    write: true,
    props: {
      claim_id: str("Id da reclamação."),
      caminho: str("Caminho do arquivo neste computador."),
    },
    required: ["claim_id", "caminho"],
    run: async ({ claim_id, caminho }, go) => {
      const prova = await lerProva(caminho);
      if (!go) return { preview: { claim_id, arquivo: prova.filename, tipo: prova.mime, tamanho_kb: Math.round(prova.size / 1024) } };
      return upload(`/post-purchase/v1/claims/${claim_id}/attachments`, prova);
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

  // ---------- Sentinela ----------
  defineTool({
    name: "ml_triagem",
    description:
      "Fila priorizada do que precisa de atenção: reclamações abertas (com impacto na reputação e prazo), perguntas sem resposta e mensagens não lidas. Só leitura. P1 = reclamação que afeta reputação ou com ação do vendedor vencendo em até 48 h; P2 = outra reclamação ou pergunta com mais de 12 h; P3 = resto.",
    props: { limite_reclamacoes: num("Máximo de reclamações analisadas (padrão 20).") },
    run: async ({ limite_reclamacoes = 20 }) => {
      const avisos = [];
      const tentar = async (nome, fn, vazio) => {
        try {
          return await fn();
        } catch (e) {
          if (e?.status === 401) throw e; // sem login: a triagem inteira não faz sentido
          avisos.push(`${nome}: ${e.message}`);
          return vazio;
        }
      };
      const id = await userId();
      const busca = await tentar(
        "reclamações",
        () => api("GET", "/post-purchase/v1/claims/search", {
          query: { "players.user_id": id, "players.role": "respondent", status: "opened", limit: limite_reclamacoes, offset: 0 },
        }),
        { data: [] }
      );
      const reclamacoes = await Promise.all(
        (busca.data || []).map(async (c) => {
          const base = `/post-purchase/v1/claims/${c.id}`;
          const [afeta, detalhe] = await Promise.all([
            tentar(`reclamação ${c.id} (reputação)`, () => api("GET", `${base}/affects-reputation`), null),
            tentar(`reclamação ${c.id} (detalhe)`, () => api("GET", `${base}/detail`), null),
          ]);
          return { id: c.id, afeta, detalhe };
        })
      );
      const perguntas = await tentar(
        "perguntas",
        async () => (await api("GET", "/my/received_questions/search", { query: { status: "UNANSWERED", limit: 50, api_version: 4 } })).questions || [],
        []
      );
      const mensagens = await tentar(
        "mensagens",
        async () => normalizarMensagens(await api("GET", "/messages/unread", { query: { role: "seller", tag: "post_sale" } })),
        []
      );
      return { gerado_em: new Date().toISOString(), regras: REGRAS, ...montarFila({ reclamacoes, perguntas, mensagens }), avisos };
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
      if (/oauth/i.test(decodeURIComponent(caminho))) throw new Error("Caminho não permitido.");
      const fora = Object.keys(cabecalhos || {}).filter((k) => !CABECALHOS_CONSULTA.has(k.toLowerCase()));
      if (fora.length) throw new Error(`Cabeçalho não permitido: ${fora.join(", ")}. Permitidos: ${[...CABECALHOS_CONSULTA].join(", ")}.`);
      return api("GET", caminho, { query: parametros, headers: cabecalhos });
    },
  }),
];
