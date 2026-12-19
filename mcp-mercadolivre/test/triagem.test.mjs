// Triagem da Sentinela: regras puras e a ferramenta ml_triagem contra um ML simulado.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { montarFila, normalizarMensagens } from "../triagem.mjs";

const AGORA = new Date("2026-12-19T12:00:00Z").getTime();
const h = (n) => new Date(AGORA + n * 3600 * 1000).toISOString();

test("regras: P1 afeta reputação ou prazo do vendedor ≤ 48 h; P2 resto; ordem por prazo", () => {
  const { fila, contagem } = montarFila({
    agora: AGORA,
    reclamacoes: [
      { id: 1, afeta: { affects_reputation: "not_affected" }, detalhe: { action_responsible: "mediator", due_date: h(10) } },
      { id: 2, afeta: { affects_reputation: "affected" }, detalhe: { action_responsible: "buyer", due_date: h(100) } },
      { id: 3, afeta: { affects_reputation: "not_affected" }, detalhe: { action_responsible: "seller", due_date: h(20) } },
      { id: 4, afeta: null, detalhe: null },
    ],
    perguntas: [
      { id: 10, status: "UNANSWERED", date_created: h(-30), item_id: "MLB1" },
      { id: 11, status: "UNANSWERED", date_created: h(-2), item_id: "MLB1" },
      { id: 12, status: "ANSWERED", date_created: h(-50) },
      { id: 10, status: "UNANSWERED", date_created: h(-30) },
    ],
    mensagens: [{ id: "P9", quantidade: 2 }],
  });
  assert.deepEqual(fila.map((i) => `${i.tipo}:${i.id}:P${i.prioridade}`), [
    "reclamacao:3:P1", // vence em 20 h e quem age é o vendedor
    "reclamacao:2:P1", // afeta a reputação
    "reclamacao:1:P2",
    "reclamacao:4:P2",
    "pergunta:10:P2", // 30 h sem resposta; duplicata removida
    "pergunta:11:P3",
    "mensagem:P9:P3",
  ]);
  assert.deepEqual(contagem, { p1: 2, p2: 3, p3: 2 });
  assert.equal(fila[0].agente, "reclamacoes");
  assert.equal(fila.find((i) => i.tipo === "pergunta").agente, "atendimento");
});

test("has_incentive vira P1 (48 h para responder sem afetar a reputação)", () => {
  const { fila } = montarFila({ agora: AGORA, reclamacoes: [{ id: 5, afeta: { affects_reputation: "not_affected", has_incentive: true } }] });
  assert.equal(fila[0].prioridade, 1);
});

test("mensagens: formato não verificado é lido de forma tolerante", () => {
  assert.deepEqual(normalizarMensagens({ results: [{ resource: "/packs/123", count: 1 }, { foo: 1 }] }), [{ id: "123", quantidade: 1 }]);
  assert.deepEqual(normalizarMensagens(null), []);
});

// ---- ferramenta completa contra ML simulado ----
let mock, child, buf = "", nextId = 1;
const pending = new Map();
const calls = [];

function route(url) {
  const p = url.pathname;
  calls.push(p);
  if (p === "/post-purchase/v1/claims/search") return [200, { data: [{ id: 100 }, { id: 200 }, { id: 300 }] }];
  if (p === "/post-purchase/v1/claims/100/affects-reputation") return [200, { affects_reputation: "affected", has_incentive: false }];
  if (p === "/post-purchase/v1/claims/100/detail") return [200, { action_responsible: "seller", due_date: h(5) }];
  if (p === "/post-purchase/v1/claims/200/affects-reputation") return [200, { affects_reputation: "not_affected" }];
  if (p === "/post-purchase/v1/claims/200/detail") return [200, { action_responsible: "mediator", due_date: h(200) }];
  if (p === "/post-purchase/v1/claims/300/affects-reputation") return [500, { message: "erro interno" }];
  if (p === "/post-purchase/v1/claims/300/detail") return [200, { action_responsible: "buyer" }];
  if (p === "/my/received_questions/search")
    return [200, { questions: [{ id: 7, status: "UNANSWERED", date_created: "2000-01-01T00:00:00Z", item_id: "MLB1", from: { id: 9, email: "x@y.z" } }] }];
  if (p === "/messages/unread") return [503, { message: "indisponível" }];
  return [404, {}];
}

function rpc(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return new Promise((r) => pending.set(id, r));
}

before(async () => {
  mock = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const [status, json] = route(new URL(req.url, "http://x"));
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
    });
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  const dir = await mkdtemp(join(tmpdir(), "mltri-"));
  const tokenFile = join(dir, "tokens.json");
  await writeFile(tokenFile, JSON.stringify({ access_token: "A", refresh_token: "R", user_id: 42, expires_at: Date.now() + 3600e3 }));
  child = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "..", "server.mjs")], {
    env: { ...process.env, ML_API_BASE: `http://127.0.0.1:${mock.address().port}`, ML_TOKEN_FILE: tokenFile, ML_RETRY_MAX: "0" },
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

test("ml_triagem: fila completa, falha parcial vira aviso, nada é escrito", async () => {
  const r = await rpc("tools/call", { name: "ml_triagem", arguments: {} });
  const data = JSON.parse(r.result.content[0].text);
  assert.equal(r.result.isError, undefined);
  assert.deepEqual(data.fila.map((i) => `${i.tipo}:${i.id}:P${i.prioridade}`), [
    "reclamacao:100:P1",
    "reclamacao:200:P2",
    "reclamacao:300:P2",
    "pergunta:7:P2",
  ]);
  assert.equal(data.avisos.length, 2, "reputação da 300 e mensagens falharam");
  assert.ok(data.avisos.some((a) => a.startsWith("mensagens")));
  assert.ok(!JSON.stringify(data).includes("x@y.z"), "sem dados pessoais");
  assert.equal(calls.filter((p) => /answers|send-message|attachments/.test(p)).length, 0, "só leitura");
});

test("cálculo de prazo nos limites exatos (exemplos para o Samuel conferir)", async () => {
  const { priorizarReclamacao, priorizarPergunta } = await import("../triagem.mjs");
  const agora = new Date("2026-12-19T12:00:00Z").getTime();
  const min = (m) => new Date(agora + m * 60000).toISOString();
  const rec = (due, quem = "seller", afeta = "not_affected") => priorizarReclamacao({ id: 1, afeta: { affects_reputation: afeta }, detalhe: { action_responsible: quem, due_date: due } }, agora);
  const casos = [
    [rec(min(48 * 60)), 1, "vence em exatamente 48 h: urgente"],
    [rec(min(48 * 60 + 2)), 2, "vence em 48 h e 2 min: não urgente"],
    [rec(min(-60)), 1, "venceu há 1 h e é a vez do vendedor: urgente"],
    [rec(min(60), "buyer"), 2, "vence em 1 h mas é a vez do comprador: não urgente"],
    [rec(min(500 * 60), "mediator", "affected"), 1, "prazo longe, mas afeta a reputação: urgente"],
    [rec("data-quebrada"), 2, "data inválida: não urgente, prazo —"],
  ];
  for (const [r, p, txt] of casos) assert.equal(r.prioridade, p, txt);
  assert.equal(rec("data-quebrada").horas_para_o_prazo, null);
  assert.equal(rec(min(-60)).horas_para_o_prazo, -1);
  const perg = (m) => priorizarPergunta({ id: 2, date_created: min(-m) }, agora);
  assert.equal(perg(12 * 60).prioridade, 3, "exatamente 12 h: ainda nova");
  assert.equal(perg(12 * 60 + 2).prioridade, 2, "12 h e 2 min: atrasada");
  assert.equal(perg(12 * 60 + 2).idade_horas, 12, "mostra 12 h (arredondado), mas já conta como atrasada");
});
