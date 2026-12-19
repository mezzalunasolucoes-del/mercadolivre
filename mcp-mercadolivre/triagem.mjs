// Triagem da Sentinela: regras determinísticas de prioridade, sem chamar a API.
// Campos usados conferidos na documentação oficial (19/12/2026):
//   /claims/{id}/affects-reputation -> affects_reputation (affected | not_affected | not_applies), has_incentive, due_date
//   /claims/{id}/detail             -> due_date, action_responsible (seller | buyer | mediator)
// Mensagens não lidas: formato da resposta NÃO verificado; lido de forma tolerante.

const HORA = 3600 * 1000;
export const REGRAS = {
  prazoUrgenteHoras: 48, // reclamação com ação do vendedor vencendo em até 48 h é P1
  perguntaAtrasadaHoras: 12, // pergunta sem resposta há mais de 12 h é P2
};

// Horas exatas para comparar; arredondado (0,1 h) só para mostrar. Data inválida vira null ("—").
const horas = (ms) => (Number.isFinite(ms) ? ms / HORA : null);
const horasEntre = (de, ate) => (de ? horas(ate - new Date(de).getTime()) : null);
const horasAte = (data, agora) => (data ? horas(new Date(data).getTime() - agora) : null);
const mostrar = (h) => (h === null ? null : Math.round(h * 10) / 10);

export function priorizarReclamacao(c, agora) {
  const afeta = c.afeta?.affects_reputation;
  const incentivo = c.afeta?.has_incentive === true;
  const responsavel = c.detalhe?.action_responsible;
  const prazo = c.detalhe?.due_date || c.afeta?.due_date || null;
  const faltam = horasAte(prazo, agora);
  const motivos = [];
  if (afeta === "affected") motivos.push("afeta a reputação");
  if (incentivo) motivos.push("respondendo bem em 48 h não afeta a reputação");
  if (responsavel === "seller" && faltam !== null && faltam <= REGRAS.prazoUrgenteHoras)
    motivos.push(`ação do vendedor vence em ${mostrar(faltam)} h`);
  return {
    prioridade: motivos.length ? 1 : 2,
    tipo: "reclamacao",
    id: String(c.id),
    agente: "reclamacoes",
    motivo: motivos.join("; ") || "reclamação aberta",
    prazo,
    horas_para_o_prazo: mostrar(faltam),
    quem_age: responsavel ?? null,
  };
}

export function priorizarPergunta(q, agora) {
  const idade = horasEntre(q.date_created, agora);
  const atrasada = idade !== null && idade > REGRAS.perguntaAtrasadaHoras;
  return {
    prioridade: atrasada ? 2 : 3,
    tipo: "pergunta",
    id: String(q.id),
    agente: "atendimento",
    motivo: atrasada ? `sem resposta há ${mostrar(idade)} h` : "pergunta nova",
    item_id: q.item_id,
    idade_horas: mostrar(idade),
  };
}

// Aceita lista simples ou { results: [...] }; cada item precisa de algo que identifique a conversa.
export function normalizarMensagens(resp) {
  const lista = Array.isArray(resp) ? resp : Array.isArray(resp?.results) ? resp.results : [];
  return lista
    .map((m) => {
      const id = m.pack_id ?? m.resource ?? m.order_id ?? m.id;
      return id === undefined ? null : { id: String(id).replace(/^\/?packs\//, ""), quantidade: m.count ?? m.quantity ?? null };
    })
    .filter(Boolean);
}

export function priorizarMensagem(m) {
  return {
    prioridade: 3,
    tipo: "mensagem",
    id: m.id,
    agente: "atendimento",
    motivo: m.quantidade ? `${m.quantidade} mensagem(ns) não lida(s)` : "mensagem não lida",
  };
}

export function montarFila({ reclamacoes = [], perguntas = [], mensagens = [], agora = Date.now() }) {
  const itens = [
    ...reclamacoes.map((c) => priorizarReclamacao(c, agora)),
    ...perguntas.filter((q) => q.status === "UNANSWERED").map((q) => priorizarPergunta(q, agora)),
    ...mensagens.map(priorizarMensagem),
  ];
  const vistos = new Set();
  const fila = itens.filter((i) => {
    const chave = `${i.tipo}:${i.id}`;
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
  // P1 primeiro; na mesma prioridade, reclamação antes de pergunta antes de mensagem;
  // depois, prazo mais próximo e pergunta mais antiga primeiro.
  const ORDEM_TIPO = { reclamacao: 0, pergunta: 1, mensagem: 2 };
  fila.sort(
    (a, b) =>
      a.prioridade - b.prioridade ||
      ORDEM_TIPO[a.tipo] - ORDEM_TIPO[b.tipo] ||
      (a.horas_para_o_prazo ?? Infinity) - (b.horas_para_o_prazo ?? Infinity) ||
      (b.idade_horas ?? -1) - (a.idade_horas ?? -1)
  );
  const contagem = { p1: 0, p2: 0, p3: 0 };
  for (const i of fila) contagem[`p${i.prioridade}`] += 1;
  return { contagem, fila };
}
