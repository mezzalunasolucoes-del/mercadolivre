// Teste de ponta a ponta contra um Mercado Livre simulado (não toca na conta real).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, truncate } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const calls = [];
let mock, child, tokenFile, buf = "", nextId = 1, flaky = 0, dir;
const pending = new Map();

function route(req, body) {
  const url = new URL(req.url, "http://x");
  calls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, auth: req.headers.authorization });
  if (url.pathname === "/oauth/token") {
    const p = new URLSearchParams(body);
    if (p.get("grant_type") === "refresh_token" && p.get("refresh_token") === "R1")
      return [200, { access_token: "A2", refresh_token: "R2", user_id: 42, expires_in: 21600 }];
    return [400, { error: "invalid_grant" }];
  }
  if (req.headers.authorization !== "Bearer A2") return [401, { message: "invalid token" }];
  if (url.pathname === "/my/received_questions/search")
    return [200, { total: 2, questions: [
      { id: 8, item_id: "MLB1", text: "Já respondida", status: "ANSWERED", date_created: "2026-12-01", from: { id: 9 } },
      { id: 7, item_id: "MLB1", text: "Funciona com pressão baixa?", status: "UNANSWERED", date_created: "2026-12-02", from: { id: 9, email: "x@y.com" } },
    ] }];
  if (url.pathname === "/users/42/flaky") {
    flaky += 1;
    return flaky < 3 ? [429, { message: "too many" }] : [200, { ok: true, tentativas: flaky }];
  }
  if (url.pathname === "/users/42/always429") return [429, { message: "too many" }];
  if (url.pathname === "/orders/1")
    return [200, { id: 1, buyer: { id: 9, nickname: "COMPRADOR", first_name: "Ana", last_name: "Silva", email: "a@b.com", phone: { area_code: "11", number: "9999" } } }];
  if (url.pathname === "/post-purchase/v1/claims/search") return [200, { data: [], paging: { total: 0 } }];
  if (url.pathname === "/post-purchase/v1/claims/77/attachments" && req.method === "POST")
    return [200, { user_id: 42, filename: "abc_42.jpg", recebido: { tipo: req.headers["content-type"]?.split(";")[0], tem_arquivo: body.includes('name="file"') } }];
  if (url.pathname === "/post-purchase/v1/claims/77/actions/send-message") return [201, { ok: true }];
  if (url.pathname === "/questions/7") return [200, { id: 7, item_id: "MLB1", text: "Funciona com pressão baixa?" }];
  if (url.pathname === "/answers" && req.method === "POST") return [200, { ok: true }];
  if (url.pathname === "/users/42/items/search") return [200, { paging: { total: 1 }, results: ["MLB1"] }];
  if (url.pathname === "/items" && url.searchParams.get("ids") === "MLB1")
    return [200, [{ code: 200, body: { id: "MLB1", title: "Purificador Electrolux PE12G", price: 719.9, available_quantity: 5, pictures: ["x"] } }]];
  if (url.pathname === "/advertising/advertisers") return [200, { advertisers: [{ advertiser_id: 555, site_id: "MLB" }] }];
  if (url.pathname === "/advertising/MLB/advertisers/555/product_ads/ads/search")
    return [200, { results: [{ item_id: "MLB1", metrics: { clicks: 10, acos: 12.5 } }] }];
  return [404, { message: "not found" }];
}

function rpc(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return new Promise((res) => pending.set(id, res));
}
const call = async (name, args = {}) => {
  const r = await rpc("tools/call", { name, arguments: args });
  return { ...r.result, data: JSON.parse(r.result.content[0].text) };
};

before(async () => {
  mock = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const [status, json] = route(req, body);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
    });
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  dir = await mkdtemp(join(tmpdir(), "mlmcp-"));
  tokenFile = join(dir, "tokens.json");
  // token vencido: o servidor precisa renovar sozinho
  await writeFile(tokenFile, JSON.stringify({ client_id: "C", client_secret: "S", access_token: "A1", refresh_token: "R1", user_id: 42, expires_at: 0 }));
  child = spawn(process.execPath, [join(here, "..", "server.mjs")], {
    env: { ...process.env, ML_API_BASE: `http://127.0.0.1:${mock.address().port}`, ML_TOKEN_FILE: tokenFile, ML_RETRY_BASE_MS: "1", ML_RETRY_MAX: "3" },
    stdio: ["pipe", "pipe", "inherit"],
  });
  child.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      pending.get(msg.id)?.(msg);
    }
  });
});

after(() => {
  child.kill();
  mock.close();
});

test("handshake e lista de ferramentas", async () => {
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } });
  assert.equal(init.result.serverInfo.name, "mercadolivre");
  const list = await rpc("tools/list", {});
  const names = list.result.tools.map((t) => t.name);
  for (const n of ["ml_perguntas", "ml_responder_pergunta", "ml_reclamacao", "ml_ads_anuncios", "ml_consulta"]) assert.ok(names.includes(n), n);
  const answer = list.result.tools.find((t) => t.name === "ml_responder_pergunta");
  assert.ok(answer.inputSchema.properties.confirmado);
});

test("renova o token vencido e lista perguntas", async () => {
  const r = await call("ml_perguntas");
  assert.equal(r.isError, undefined);
  assert.equal(r.data.perguntas[0].pergunta, "Funciona com pressão baixa?");
  const saved = JSON.parse(await readFile(tokenFile, "utf8"));
  assert.equal(saved.access_token, "A2");
  assert.equal(saved.refresh_token, "R2", "refresh token novo precisa ser salvo");
  assert.equal(r.data.perguntas.length, 1, "só as sem resposta");
  assert.equal(r.data.perguntas[0].comprador_id, 9);
});

test("escrita sem confirmado só mostra prévia", async () => {
  const r = await call("ml_responder_pergunta", { question_id: 7, texto: "Sim, a partir de 4 m.c.a." });
  assert.ok(r.data.previa);
  assert.equal(calls.filter((c) => c.path === "/answers").length, 0);
});

test("escrita com confirmado envia", async () => {
  const r = await call("ml_responder_pergunta", { question_id: 7, texto: "Sim, a partir de 4 m.c.a.", confirmado: true });
  assert.deepEqual(r.data, { ok: true });
  const sent = calls.find((c) => c.path === "/answers");
  assert.deepEqual(JSON.parse(sent.body), { question_id: 7, text: "Sim, a partir de 4 m.c.a." });
});

test("anúncios enxutos e Ads com advertiser automático", async () => {
  const a = await call("ml_listar_anuncios");
  assert.deepEqual(Object.keys(a.data.anuncios[0]).sort(), ["available_quantity", "id", "price", "title"]);
  const ads = await call("ml_ads_anuncios", { desde: "2026-11-18", ate: "2026-12-17" });
  assert.equal(ads.data.results[0].metrics.acos, 12.5);
});

test("erros voltam legíveis", async () => {
  const r = await call("ml_consulta", { caminho: "/nao/existe" });
  assert.equal(r.isError, true);
  assert.equal(r.data.status, 404);
  const miss = await call("ml_anuncio", {});
  assert.equal(miss.isError, true);
});

test("429: repete com espera e depois desiste com mensagem clara", async () => {
  const ok = await call("ml_consulta", { caminho: "/users/42/flaky" });
  assert.equal(ok.data.tentativas, 3);
  const fail = await call("ml_consulta", { caminho: "/users/42/always429" });
  assert.equal(fail.isError, true);
  assert.equal(fail.data.status, 429);
  assert.match(fail.data.erro, /limite de chamadas/);
});

test("dados pessoais do comprador são ocultados", async () => {
  const r = await call("ml_venda", { order_id: "1" });
  assert.equal(r.data.buyer.nickname, "COMPRADOR");
  for (const k of ["first_name", "last_name", "email", "phone"]) assert.equal(r.data.buyer[k], "[oculto]", k);
  const q = await call("ml_consulta", { caminho: "/my/received_questions/search" });
  assert.equal(q.data.questions[1].from.email, "[oculto]");
});

test("busca de reclamações usa os filtros da documentação", async () => {
  await call("ml_reclamacoes");
  const c = calls.filter((x) => x.path === "/post-purchase/v1/claims/search").pop();
  assert.deepEqual([c.query["players.user_id"], c.query["players.role"], c.query.status], ["42", "respondent", "opened"]);
});

test("anexar prova: valida formato e tamanho, prévia e envio multipart", async () => {
  const jpg = join(dir, "foto embalagem.jpg");
  await writeFile(jpg, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  const prev = await call("ml_anexar_prova", { claim_id: "77", caminho: jpg });
  assert.equal(prev.data.previa.arquivo, "foto_embalagem.jpg");
  assert.equal(calls.filter((c) => c.path.endsWith("/attachments")).length, 0);
  const sent = await call("ml_anexar_prova", { claim_id: "77", caminho: jpg, confirmado: true });
  assert.deepEqual(sent.data.recebido, { tipo: "multipart/form-data", tem_arquivo: true });
  const msg = await call("ml_mensagem_reclamacao", { claim_id: "77", para: "mediator", texto: "Segue a foto.", anexos: [sent.data.filename], confirmado: true });
  assert.deepEqual(msg.data, { ok: true });
  assert.deepEqual(JSON.parse(calls.find((c) => c.path.endsWith("/send-message")).body).attachments, ["abc_42.jpg"]);
  const mp4 = join(dir, "video.mp4");
  await writeFile(mp4, "x");
  const bad = await call("ml_anexar_prova", { claim_id: "77", caminho: mp4 });
  assert.match(bad.data.erro, /vídeo não é aceito/);
  const big = join(dir, "grande.pdf");
  await writeFile(big, "");
  await truncate(big, 5 * 1024 * 1024 + 1);
  assert.match((await call("ml_anexar_prova", { claim_id: "77", caminho: big })).data.erro, /5 MB/);
});

test("mensagem de reclamação sem confirmado não envia nada", async () => {
  const antes = calls.filter((c) => /send-message/.test(c.path)).length;
  const r = await call("ml_mensagem_reclamacao", { claim_id: "77", para: "mediator", texto: "Teste." });
  assert.ok(r.data.previa);
  assert.equal(calls.filter((c) => /send-message/.test(c.path)).length, antes);
});
