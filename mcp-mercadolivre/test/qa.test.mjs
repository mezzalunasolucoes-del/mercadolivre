// QA e segurança: atraso, corrida de token entre processos, permissão, duplicidade, cabeçalhos, dados pessoais.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = join(dirname(fileURLToPath(import.meta.url)), "..", "server.mjs");
let mock, dir, tokenFile;
const calls = [];
let validRefresh = "R1";
let validAccess = "A1";
let n = 0;

function route(req, body) {
  const u = new URL(req.url, "http://x");
  calls.push({ method: req.method, path: u.pathname, headers: req.headers, body });
  if (u.pathname === "/oauth/token") {
    const p = new URLSearchParams(body);
    if (p.get("refresh_token") !== validRefresh) return [400, { error: "invalid_grant" }];
    n++;
    validRefresh = `R${n + 1}`;
    validAccess = `A${n + 1}`;
    return [200, { access_token: validAccess, refresh_token: validRefresh, expires_in: 21600, user_id: 42 }];
  }
  if (req.headers.authorization !== `Bearer ${validAccess}`) return [401, { message: "invalid_token" }];
  if (u.pathname === "/lento") return null; // nunca responde
  if (u.pathname === "/proibido") return [403, { message: "forbidden", code: "PA_UNAUTHORIZED_RESULT_FROM_POLICIES" }];
  if (u.pathname === "/users/42") return [200, { id: 42, nickname: "LOJA" }];
  if (u.pathname === "/orders/9") return [200, { id: 9, shipping: { receiver_address: { city: { name: "Cidade X" }, neighborhood: { name: "Bairro Y" }, comment: "casa azul" } } }];
  if (u.pathname === "/answers") return JSON.parse(body).question_id === 500 ? null : [200, { ok: true }];
  return [200, {}];
}

function startServer(env = {}) {
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, ML_API_BASE: `http://127.0.0.1:${mock.address().port}`, ML_TOKEN_FILE: tokenFile, ML_RETRY_MAX: "0", ML_TIMEOUT_MS: "400", ...env },
    stdio: ["pipe", "pipe", "ignore"],
  });
  let buf = "", id = 0;
  const pending = new Map();
  child.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      pending.get(msg.id)?.(msg);
    }
  });
  const call = (name, args = {}) =>
    new Promise((r) => {
      const k = ++id;
      const t = setTimeout(() => r({ isError: true, data: { erro: "TESTE: sem resposta em 5 s (travou)" } }), 5000);
      pending.set(k, (m) => (clearTimeout(t), r({ isError: m.result.isError, data: JSON.parse(m.result.content[0].text) })));
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: k, method: "tools/call", params: { name, arguments: args } }) + "\n");
    });
  return { child, call };
}

before(async () => {
  mock = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const r = route(req, body);
      if (!r) return; // simula API travada
      res.writeHead(r[0], { "content-type": "application/json" }).end(JSON.stringify(r[1]));
    });
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  dir = await mkdtemp(join(tmpdir(), "mlqa-"));
  tokenFile = join(dir, "tokens.json");
  await writeFile(tokenFile, JSON.stringify({ client_id: "C", client_secret: "S", access_token: "A1", refresh_token: "R1", user_id: 42, expires_at: Date.now() + 3600e3 }));
});
after(() => {
  mock.closeAllConnections();
  mock.close();
});

test("atraso: API travada vira erro com prazo, não trava para sempre", async () => {
  const s = startServer();
  const t0 = Date.now();
  const r = await s.call("ml_consulta", { caminho: "/lento" });
  s.child.kill();
  assert.equal(r.isError, true);
  assert.ok(Date.now() - t0 < 5000, "respondeu dentro do prazo");
  assert.match(r.data.erro, /não respondeu/i);
});

test("corrida de token: dois processos não queimam o refresh token um do outro", async () => {
  const a = startServer();
  const b = startServer();
  assert.equal((await a.call("ml_eu")).isError, undefined); // os dois carregam A1/R1
  assert.equal((await b.call("ml_eu")).isError, undefined);
  validAccess = "A-expirado"; // o ML invalida o access token: A renova e gira o refresh (R1 -> R2)
  assert.equal((await a.call("ml_eu")).isError, undefined, "A renovou");
  const rb = await b.call("ml_eu"); // B ainda tem R1 na memória
  a.child.kill();
  b.child.kill();
  assert.equal(rb.isError, undefined, `B devia ler o token novo do disco: ${JSON.stringify(rb.data)}`);
  const disco = JSON.parse(await readFile(tokenFile, "utf8"));
  assert.equal(disco.refresh_token, validRefresh, "o arquivo guarda o refresh token válido");
});

test("permissão insuficiente (403): mensagem diz o que fazer", async () => {
  const s = startServer();
  const r = await s.call("ml_consulta", { caminho: "/proibido" });
  s.child.kill();
  assert.equal(r.data.status, 403);
  assert.match(r.data.erro, /permissão/i);
});

test("ml_consulta: só aceita cabeçalhos da lista (sem trocar método nem token)", async () => {
  const s = startServer();
  const r = await s.call("ml_consulta", { caminho: "/users/42", cabecalhos: { "X-HTTP-Method-Override": "DELETE" } });
  const ok = await s.call("ml_consulta", { caminho: "/users/42", cabecalhos: { "api-version": "2" } });
  s.child.kill();
  assert.equal(r.isError, true);
  assert.match(r.data.erro, /cabeçalho/i);
  assert.equal(ok.isError, undefined);
});

test("duplicidade: a mesma escrita confirmada duas vezes é barrada na segunda", async () => {
  const s = startServer();
  const args = { question_id: 77, texto: "Sim.", confirmado: true };
  const r1 = await s.call("ml_responder_pergunta", args);
  const r2 = await s.call("ml_responder_pergunta", args);
  const r3 = await s.call("ml_responder_pergunta", { ...args, repetir: true });
  s.child.kill();
  assert.deepEqual(r1.data, { ok: true });
  assert.equal(r2.isError, true);
  assert.match(r2.data.erro, /já foi enviad/i);
  assert.deepEqual(r3.data, { ok: true }, "com repetir=true passa");
  assert.equal(calls.filter((c) => c.path === "/answers").length, 2);
});

test("dados pessoais: bairro, cidade e complemento do endereço também saem", async () => {
  const s = startServer();
  const r = await s.call("ml_consulta", { caminho: "/orders/9" });
  s.child.kill();
  const txt = JSON.stringify(r.data);
  assert.ok(!/Cidade X|Bairro Y|casa azul/.test(txt), txt);
});

test("escrita que passa do prazo: avisa para conferir e não deixa reenviar às cegas", async () => {
  const s = startServer();
  const args = { question_id: 500, texto: "Sim.", confirmado: true };
  const r1 = await s.call("ml_responder_pergunta", args);
  const r2 = await s.call("ml_responder_pergunta", args);
  s.child.kill();
  assert.equal(r1.data.status, 504);
  assert.match(r1.data.erro, /Confira no site/);
  assert.match(r2.data.erro, /já foi enviad/);
});

test("segredos: nenhuma resposta ou erro mostra token, refresh token ou client secret", async () => {
  const s = startServer();
  const saidas = [
    await s.call("ml_eu"),
    await s.call("ml_consulta", { caminho: "/proibido" }),
    await s.call("ml_consulta", { caminho: "/oauth/token" }),
    await s.call("ml_consulta", { caminho: "/%6Fauth/token" }),
  ];
  s.child.kill();
  const txt = JSON.stringify(saidas);
  for (const segredo of [validAccess, validRefresh, '"S"', "Bearer"]) assert.ok(!txt.includes(segredo), `vazou ${segredo}`);
  assert.match(JSON.stringify(saidas[3]), /não permitido/);
});
