// Permissões dos agentes: cada um só vê a própria lista, e toda escrita pede aprovação.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, mkdtemp } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tools } from "../tools.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const raiz = join(here, "..", "..");
const P = "mcp__mercadolivre__";
const ESPERADOS = ["ads", "anuncios", "atendimento", "conta", "precos", "reclamacoes", "sentinela"];

async function agentes() {
  const dir = join(raiz, ".claude", "agents");
  const out = {};
  for (const f of await readdir(dir)) {
    const txt = await readFile(join(dir, f), "utf8");
    const fm = txt.split("---")[1] || "";
    const linha = fm.split("\n").find((l) => l.startsWith("tools:"));
    out[f.replace(/\.md$/, "")] = linha ? linha.slice(6).split(",").map((s) => s.trim()) : null;
  }
  return out;
}

test("os 7 agentes existem, sem duplicado, e todos têm lista fechada de ferramentas", async () => {
  const a = await agentes();
  assert.deepEqual(Object.keys(a).sort(), ESPERADOS);
  for (const [nome, lista] of Object.entries(a)) {
    assert.ok(lista, `${nome} sem tools: (teria acesso a tudo)`);
    assert.ok(!lista.includes("Bash"), `${nome} não deve ter Bash`);
    assert.ok(!lista.includes(P + "ml_consulta"), `${nome} não deve ter consulta livre`);
    for (const t of lista.filter((t) => t.startsWith(P)))
      assert.ok(tools.some((x) => P + x.name === t), `${nome}: ferramenta inexistente ${t}`);
  }
});

test("sentinela só lê; toda ferramenta de escrita usada por agente pede aprovação", async () => {
  const a = await agentes();
  const escrita = tools.filter((t) => t.inputSchema?.properties?.confirmado).map((t) => P + t.name);
  assert.ok(escrita.length >= 6);
  assert.deepEqual(a.sentinela.filter((t) => escrita.includes(t)), []);
  const ask = JSON.parse(await readFile(join(raiz, ".claude", "settings.json"), "utf8")).permissions.ask;
  for (const t of escrita) assert.ok(ask.includes(t), `${t} fora de permissions.ask`);
});

test("sem login: a triagem para e manda rodar npm run auth", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mlsem-"));
  const child = spawn(process.execPath, [join(here, "..", "server.mjs")], {
    env: { ...process.env, ML_TOKEN_FILE: join(dir, "nao-existe.json"), ML_API_BASE: "http://127.0.0.1:9" },
    stdio: ["pipe", "pipe", "inherit"],
  });
  let buf = "";
  const resp = new Promise((r) => child.stdout.on("data", (d) => { buf += d; if (buf.includes("\n")) r(JSON.parse(buf.split("\n")[0])); }));
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "ml_triagem", arguments: {} } }) + "\n");
  const r = await resp;
  child.kill();
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /npm run auth/);
});
