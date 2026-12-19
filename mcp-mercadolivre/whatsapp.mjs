// Aviso no WhatsApp do Samuel pela Evolution API (servidor próprio dele).
// Só para avisos ao próprio Samuel: nunca para comprador (regra 4 do CLAUDE.md da raiz).
// O texto leva só contagens: nada de nome, apelido, id de pedido ou de reclamação.
// Configuração no arquivo mcp-mercadolivre/.env (fora do GitHub):
//   EVOLUTION_URL       endereço do servidor, ex.: https://evolution.seudominio.com.br
//   EVOLUTION_INSTANCIA nome da instância criada no painel da Evolution
//   EVOLUTION_APIKEY    chave da API (global ou da instância)
//   WHATSAPP_AVISO_NUMERO  número que recebe os avisos, só dígitos com DDI e DDD, ex.: 5511999999999
//   WHATSAPP_RESUMO=1   (opcional) manda resumo em toda rodada, não só quando há P1 novo
//   WHATSAPP_AVISOS=off (opcional) desliga os avisos sem apagar a configuração
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function carregarEnv() {
  try {
    for (const line of readFileSync(join(here, ".env"), "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
}
carregarEnv();

// Devolve a configuração ou null (com o motivo) se faltar algo.
export function configWhatsApp(env = process.env) {
  if (env.WHATSAPP_AVISOS === "off") return { ok: false, motivo: "desligado" };
  const url = (env.EVOLUTION_URL || "").replace(/\/+$/, "");
  const instancia = env.EVOLUTION_INSTANCIA || "";
  const chave = env.EVOLUTION_APIKEY || "";
  const numero = (env.WHATSAPP_AVISO_NUMERO || "").replace(/\D/g, "");
  const faltam = [
    !url && "EVOLUTION_URL",
    !instancia && "EVOLUTION_INSTANCIA",
    !chave && "EVOLUTION_APIKEY",
    !numero && "WHATSAPP_AVISO_NUMERO",
  ].filter(Boolean);
  if (faltam.length) return { ok: false, motivo: `não configurado (falta ${faltam.join(", ")})` };
  if (!/^https?:\/\//.test(url)) return { ok: false, motivo: "EVOLUTION_URL precisa começar com http:// ou https://" };
  if (numero.length < 12 || numero.length > 13) return { ok: false, motivo: "WHATSAPP_AVISO_NUMERO precisa ter DDI + DDD + número (12 ou 13 dígitos)" };
  return { ok: true, url, instancia, chave, numero, resumoSempre: env.WHATSAPP_RESUMO === "1" };
}

// Envia um texto. Nunca lança erro: devolve { enviado, motivo }. Não repete o envio (a próxima rodada avisa de novo se preciso).
export async function avisarWhatsApp(texto, { env = process.env, fetchFn = fetch, timeoutMs = 15000 } = {}) {
  const cfg = configWhatsApp(env);
  if (!cfg.ok) return { enviado: false, motivo: cfg.motivo };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchFn(`${cfg.url}/message/sendText/${encodeURIComponent(cfg.instancia)}`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: cfg.chave },
      body: JSON.stringify({ number: cfg.numero, text: texto }),
      signal: ctrl.signal,
    });
    if (!r.ok) return { enviado: false, motivo: `Evolution respondeu ${r.status}` };
    return { enviado: true, motivo: "ok" };
  } catch (e) {
    return { enviado: false, motivo: e.name === "AbortError" ? "Evolution não respondeu a tempo" : `falha de conexão: ${e.message}` };
  } finally {
    clearTimeout(timer);
  }
}

// Lê as últimas mensagens da conversa entre o chip da loja e o número do Samuel (Evolution v2: POST /chat/findMessages).
// Devolve só as que o Samuel mandou (fromMe=false), do mais antigo para o mais novo: { id, ts, texto, tipo }.
// Lança erro em falha: quem chama decide (o atendente tenta de novo na próxima volta).
export async function buscarMensagensDoSamuel({ env = process.env, fetchFn = fetch, quantidade = 20, timeoutMs = 15000 } = {}) {
  const cfg = configWhatsApp(env);
  if (!cfg.ok) throw new Error(`WhatsApp ${cfg.motivo}`);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchFn(`${cfg.url}/chat/findMessages/${encodeURIComponent(cfg.instancia)}`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: cfg.chave },
      body: JSON.stringify({ where: { key: { remoteJid: `${cfg.numero}@s.whatsapp.net` } }, page: 1, offset: quantidade }),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error(`Evolution respondeu ${r.status}`);
    const j = await r.json();
    const registros = j?.messages?.records || [];
    return registros
      .filter((m) => m?.key?.fromMe === false && m.key.remoteJid === `${cfg.numero}@s.whatsapp.net`)
      .map((m) => ({
        id: m.key.id || m.id,
        ts: Number(m.messageTimestamp) || 0,
        tipo: m.messageType,
        texto: (m.message?.conversation || m.message?.extendedTextMessage?.text || "").trim(),
      }))
      .sort((a, b) => a.ts - b.ts);
  } finally {
    clearTimeout(timer);
  }
}

// Texto do aviso da triagem: só contagens.
export function textoTriagem(contagem, dif, alerta) {
  return [
    alerta ? "🔴 Mercado Livre: item URGENTE (P1) novo na fila." : "Mercado Livre: resumo da triagem.",
    `Fila: P1 ${contagem.p1} · P2 ${contagem.p2} · P3 ${contagem.p3}. Novos: ${dif.novos.length}. Resolvidos: ${dif.sairam.length}.`,
    "Abra o Claude e peça: \"o que tem para hoje?\". Nada foi respondido nem enviado ao comprador.",
  ].join("\n");
}
