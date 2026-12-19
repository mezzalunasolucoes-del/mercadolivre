// Aviso no WhatsApp pela Evolution API: configuração, envio, falhas e integração com a triagem (tudo simulado).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { configWhatsApp, avisarWhatsApp, textoTriagem } from "../whatsapp.mjs";

const CFG = {
  EVOLUTION_URL: "https://evo.exemplo.com/",
  EVOLUTION_INSTANCIA: "loja samuel",
  EVOLUTION_APIKEY: "chave-teste",
  WHATSAPP_AVISO_NUMERO: "+55 (11) 99999-0000",
};

test("config: falta dado, número inválido, desligado e completa", () => {
  assert.match(configWhatsApp({}).motivo, /falta EVOLUTION_URL, EVOLUTION_INSTANCIA, EVOLUTION_APIKEY, WHATSAPP_AVISO_NUMERO/);
  assert.match(configWhatsApp({ ...CFG, WHATSAPP_AVISO_NUMERO: "999990000" }).motivo, /DDI \+ DDD/);
  assert.match(configWhatsApp({ ...CFG, EVOLUTION_URL: "evo.exemplo.com" }).motivo, /http/);
  assert.equal(configWhatsApp({ ...CFG, WHATSAPP_AVISOS: "off" }).motivo, "desligado");
  const c = configWhatsApp(CFG);
  assert.equal(c.ok, true);
  assert.equal(c.url, "https://evo.exemplo.com");
  assert.equal(c.numero, "5511999990000");
});

test("envio: endpoint, cabeçalho apikey e corpo no formato da Evolution v2", async () => {
  let pedido;
  const fetchFn = async (url, opt) => ((pedido = { url, ...opt }), { ok: true, status: 201 });
  const r = await avisarWhatsApp("oi", { env: CFG, fetchFn });
  assert.deepEqual(r, { enviado: true, motivo: "ok" });
  assert.equal(pedido.url, "https://evo.exemplo.com/message/sendText/loja%20samuel");
  assert.equal(pedido.method, "POST");
  assert.equal(pedido.headers.apikey, "chave-teste");
  assert.deepEqual(JSON.parse(pedido.body), { number: "5511999990000", text: "oi" });
});

test("envio: sem configuração não chama a rede", async () => {
  let chamou = false;
  const r = await avisarWhatsApp("oi", { env: {}, fetchFn: async () => ((chamou = true), { ok: true }) });
  assert.equal(r.enviado, false);
  assert.equal(chamou, false);
});

test("envio: erro HTTP, queda de conexão e demora viram motivo, sem lançar erro", async () => {
  assert.match((await avisarWhatsApp("x", { env: CFG, fetchFn: async () => ({ ok: false, status: 401 }) })).motivo, /401/);
  assert.match((await avisarWhatsApp("x", { env: CFG, fetchFn: async () => { throw new Error("ECONNREFUSED"); } })).motivo, /ECONNREFUSED/);
  const lento = (_u, opt) => new Promise((_, rej) => opt.signal.addEventListener("abort", () => rej(Object.assign(new Error("abort"), { name: "AbortError" }))));
  assert.match((await avisarWhatsApp("x", { env: CFG, fetchFn: lento, timeoutMs: 20 })).motivo, /a tempo/);
});

test("texto: só contagens, sem id de reclamação", () => {
  const t = textoTriagem({ p1: 1, p2: 2, p3: 0 }, { novos: [{ id: 987654 }], sairam: [] }, true);
  assert.match(t, /P1 1 · P2 2 · P3 0/);
  assert.doesNotMatch(t, /987654/);
});

// Integração: triagem com ML simulado + Evolution simulada.
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "fluxos", "triagem-diaria.mjs");
let ml, evo, dir, tokenFile, enviados = [], evoStatus = 201;
const futuro = (h) => new Date(Date.now() + h * 3600e3).toISOString();

function rotaML(p) {
  if (p === "/post-purchase/v1/claims/search") return [200, { data: [{ id: 555 }] }];
  if (/affects-reputation$/.test(p)) return [200, { affects_reputation: "affected" }];
  if (/detail$/.test(p)) return [200, { action_responsible: "seller", due_date: futuro(100) }];
  if (p === "/my/received_questions/search") return [200, { questions: [] }];
  if (p === "/messages/unread") return [200, { results: [] }];
  return [404, {}];
}
const servidor = (fn) =>
  createServer((req, res) => {
    let corpo = "";
    req.on("data", (c) => (corpo += c));
    req.on("end", () => {
      const [s, j] = fn(req, new URL(req.url, "http://x").pathname, corpo);
      res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(j));
    });
  });
const ouvir = (s) => new Promise((r) => s.listen(0, "127.0.0.1", r));
const rodar = (env = {}) =>
  new Promise((res) =>
    execFile(process.execPath, [SCRIPT], {
      env: {
        ...process.env,
        ML_API_BASE: `http://127.0.0.1:${ml.address().port}`,
        ML_TOKEN_FILE: tokenFile,
        ML_RETRY_MAX: "0",
        EVOLUTION_URL: `http://127.0.0.1:${evo.address().port}`,
        EVOLUTION_INSTANCIA: "loja",
        EVOLUTION_APIKEY: "k",
        WHATSAPP_AVISO_NUMERO: "5511999990000",
        ...env,
      },
    }, (err, stdout) => res({ codigo: err ? err.code : 0, saida: stdout }))
  );
const ultimoLog = async () => JSON.parse((await readFile(join(dir, "logs", "fluxos.jsonl"), "utf8")).trim().split("\n").at(-1));

before(async () => {
  ml = servidor((_req, p) => rotaML(p));
  evo = servidor((req, p, corpo) => (enviados.push({ p, apikey: req.headers.apikey, corpo: JSON.parse(corpo || "{}") }), [evoStatus, {}]));
  await ouvir(ml);
  await ouvir(evo);
  dir = await mkdtemp(join(tmpdir(), "mlwhats-"));
  tokenFile = join(dir, "tokens.json");
  await writeFile(tokenFile, JSON.stringify({ access_token: "A", refresh_token: "R", user_id: 42, expires_at: Date.now() + 3600e3 }));
});
after(() => (ml.close(), evo.close()));

test("triagem: P1 novo manda 1 aviso; rodada repetida não manda de novo", async () => {
  let r = await rodar();
  assert.equal(r.codigo, 2, r.saida);
  assert.match(r.saida, /Aviso enviado no WhatsApp/);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].p, "/message/sendText/loja");
  assert.equal(enviados[0].apikey, "k");
  assert.equal(enviados[0].corpo.number, "5511999990000");
  assert.doesNotMatch(enviados[0].corpo.text, /555/, "não vaza id da reclamação");
  assert.equal((await ultimoLog()).whatsapp, "enviado");
  r = await rodar();
  assert.equal(r.codigo, 0);
  assert.equal(enviados.length, 1, "sem aviso repetido");
});

test("triagem: WHATSAPP_RESUMO=1 manda resumo mesmo sem P1 novo", async () => {
  await rodar({ WHATSAPP_RESUMO: "1" });
  assert.equal(enviados.length, 2);
  assert.match(enviados[1].corpo.text, /resumo da triagem/);
});

test("triagem: Evolution fora do ar não derruba a triagem e fica no log", async () => {
  await writeFile(join(dir, "triagem-estado.json"), JSON.stringify({ fila: [] })); // força P1 novo
  evoStatus = 500;
  const r = await rodar();
  assert.equal(r.codigo, 2, r.saida);
  assert.match(r.saida, /WhatsApp: não enviado \(Evolution respondeu 500\)/);
  assert.equal((await ultimoLog()).whatsapp, "Evolution respondeu 500");
});
