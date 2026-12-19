// Fluxo de triagem diária contra um ML simulado: alerta, duplicidade, trava, desligamento, falha.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm, utimes } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { comparar } from "../fluxos/triagem-diaria.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "fluxos", "triagem-diaria.mjs");
let mock, dir, tokenFile, calls = [];
let reclamacoes = [{ id: 100 }];
const futuro = (h) => new Date(Date.now() + h * 3600e3).toISOString();

let fora = new Set(); // fontes simuladas fora do ar
function route(p) {
  calls.push(p);
  if ([...fora].some((f) => p.startsWith(f))) return [500, { message: "fora do ar" }];
  if (p === "/post-purchase/v1/claims/search") return [200, { data: reclamacoes }];
  if (/claims\/\d+\/affects-reputation$/.test(p)) return [200, { affects_reputation: p.includes("/100/") ? "affected" : "not_affected" }];
  if (/claims\/\d+\/detail$/.test(p)) return [200, { action_responsible: "seller", due_date: futuro(100) }];
  if (p === "/my/received_questions/search") return [200, { questions: [] }];
  if (p === "/messages/unread") return [200, { results: [] }];
  return [404, {}];
}

const rodar = (env = {}) =>
  new Promise((res) =>
    execFile(process.execPath, [SCRIPT], {
      env: { ...process.env, ML_API_BASE: `http://127.0.0.1:${mock.address().port}`, ML_TOKEN_FILE: tokenFile, ML_RETRY_MAX: "0", ...env },
    }, (err, stdout) => res({ codigo: err ? err.code : 0, saida: stdout }))
  );
const linhasLog = async () => (await readFile(join(dir, "logs", "fluxos.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));

before(async () => {
  mock = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const [s, j] = route(new URL(req.url, "http://x").pathname);
      res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(j));
    });
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  dir = await mkdtemp(join(tmpdir(), "mlfluxo-"));
  tokenFile = join(dir, "tokens.json");
  await writeFile(tokenFile, JSON.stringify({ access_token: "A", refresh_token: "R", user_id: 42, expires_at: Date.now() + 3600e3 }));
});
after(() => mock.close());

test("comparar: novos, subiram de prioridade e resolvidos", () => {
  const d = comparar([{ chave: "reclamacao:1", prioridade: 2 }, { chave: "pergunta:9", prioridade: 3 }], [
    { tipo: "reclamacao", id: 1, prioridade: 1 },
    { tipo: "pergunta", id: 5, prioridade: 3 },
  ]);
  assert.deepEqual(d.novos.map((i) => i.id), [5]);
  assert.deepEqual(d.subiram.map((i) => i.id), [1]);
  assert.deepEqual(d.sairam, ["pergunta:9"]);
});

test("1ª rodada: P1 novo gera alerta (código 2) e log sem dado pessoal", async () => {
  const r = await rodar();
  assert.equal(r.codigo, 2, r.saida);
  assert.match(r.saida, /ALERTA: P1 novo/);
  const ult = (await linhasLog()).at(-1);
  assert.equal(ult.resultado, "ok");
  assert.equal(ult.alerta, true);
});

test("2ª rodada igual: sem alerta repetido (duplicidade)", async () => {
  const r = await rodar();
  assert.equal(r.codigo, 0, r.saida);
  assert.match(r.saida, /Novos: 0/);
  assert.equal((await linhasLog()).at(-1).alerta, false);
});

test("reclamação nova sem impacto não alerta; a resolvida aparece como resolvida", async () => {
  reclamacoes = [{ id: 200 }];
  const r = await rodar();
  assert.equal(r.codigo, 0, r.saida);
  assert.match(r.saida, /Novos: 1\. Subiram: 0\. Resolvidos: 1\./);
});

test("trava: execução em andamento faz a segunda ser ignorada; trava velha é liberada", async () => {
  const trava = join(dir, "triagem.lock");
  await writeFile(trava, "123");
  const antes = calls.length;
  let r = await rodar();
  assert.match(r.saida, /Já há uma triagem rodando/);
  assert.equal(calls.length, antes, "não chamou a API");
  const velho = new Date(Date.now() - 20 * 60e3);
  await utimes(trava, velho, velho);
  r = await rodar();
  assert.match(r.saida, /Fila:/);
  assert.ok(!existsSync(trava), "trava liberada no fim");
});

test("desligamento: arquivo FLUXOS_DESLIGADOS ou ML_FLUXOS=off param tudo sem chamar a API", async () => {
  const antes = calls.length;
  assert.match((await rodar({ ML_FLUXOS: "off" })).saida, /desligados/);
  await writeFile(join(dir, "FLUXOS_DESLIGADOS"), "");
  assert.match((await rodar()).saida, /desligados/);
  await rm(join(dir, "FLUXOS_DESLIGADOS"));
  assert.equal(calls.length, antes);
});

test("sem login: código 1, estado anterior preservado", async () => {
  const estado = await readFile(join(dir, "triagem-estado.json"), "utf8");
  const r = await rodar({ ML_TOKEN_FILE: join(dir, "nao-existe.json"), ML_FLUXOS_DIR: dir });
  assert.equal(r.codigo, 1);
  assert.match(r.saida, /npm run auth/);
  assert.equal(await readFile(join(dir, "triagem-estado.json"), "utf8"), estado);
  assert.equal((await linhasLog()).at(-1).resultado, "erro");
});

test("nenhuma chamada de escrita em todas as rodadas", () => {
  assert.equal(calls.filter((p) => /answers|send-message|attachments|messages\/packs|items\//.test(p)).length, 0);
});

test("agendador: horários validados, plano com as tarefas certas, aviso só em P1 ou erro", async () => {
  const { validarHorarios, plano, nomeTarefa } = await import("../fluxos/agendar.mjs");
  const { comandoAviso } = await import("../fluxos/triagem-diaria.mjs");
  assert.deepEqual(validarHorarios("08:00, 14:00,08:00"), ["08:00", "14:00"]);
  assert.throws(() => validarHorarios("25:00"), /inválido/);
  assert.throws(() => validarHorarios("8h"), /inválido/);
  const p = plano({ horarios: ["08:00"], node: "C:\\node\\node.exe", script: "C:\\Users\\x\\Mercado livre\\t.mjs", pasta: "C:\\cfg" });
  assert.equal(nomeTarefa("08:00"), "MercadoLivre\\Triagem 08h00");
  assert.deepEqual(p.criar[0][1].slice(0, 6), ["/Create", "/F", "/SC", "DAILY", "/ST", "08:00"]);
  assert.match(p.conteudo, /"C:\\Users\\x\\Mercado livre\\t\.mjs" --notificar/);
  assert.equal(comandoAviso(0, "ok"), null);
  assert.match(comandoAviso(2, "ALERTA: P1 novo. Fila")[1].at(-1), /urgente/);
  assert.match(comandoAviso(1, "Triagem falhou: it's")[1].at(-1), /it''s/, "aspas escapadas");
});

test("fonte fora do ar: itens dela não viram resolvidos agora nem novos quando ela volta", async () => {
  reclamacoes = [{ id: 100 }]; // P1 (afeta a reputação)
  await rodar(); // estado com a reclamação 100
  fora = new Set(["/post-purchase"]);
  let r = await rodar();
  assert.match(r.saida, /Resolvidos: 0\./, r.saida);
  assert.match(r.saida, /reclamações:/);
  fora = new Set();
  r = await rodar();
  assert.equal(r.codigo, 0, "a mesma P1 não alerta de novo quando a fonte volta");
  assert.match(r.saida, /Novos: 0\./);
});

test("todas as fontes fora do ar: código 1 (aviso na tela) e estado preservado", async () => {
  const estado = await readFile(join(dir, "triagem-estado.json"), "utf8");
  fora = new Set(["/post-purchase", "/my/received_questions", "/messages"]);
  const r = await rodar();
  fora = new Set();
  assert.equal(r.codigo, 1, r.saida);
  assert.match(r.saida, /nenhuma fonte/);
  assert.equal(await readFile(join(dir, "triagem-estado.json"), "utf8"), estado);
});
