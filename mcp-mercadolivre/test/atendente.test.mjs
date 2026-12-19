// Atendente de orçamentos: rodada com WhatsApp e Claude simulados, leitura de mensagens e chamada do Claude Code.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let A, W, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "atendente-"));
  process.env.ML_FLUXOS_DIR = dir; // antes do import: ARQ usa esta pasta
  A = await import("../fluxos/atendente-orcamentos.mjs");
  W = await import("../whatsapp.mjs");
});

const CFG = { EVOLUTION_URL: "https://evo.x", EVOLUTION_INSTANCIA: "loja", EVOLUTION_APIKEY: "k", WHATSAPP_AVISO_NUMERO: "5511999990000" };

test("buscarMensagensDoSamuel: só mensagens do Samuel, em ordem, com texto", async () => {
  let pedido;
  const fetchFn = async (url, opt) => {
    pedido = { url, body: JSON.parse(opt.body), apikey: opt.headers.apikey };
    return {
      ok: true,
      json: async () => ({
        messages: {
          records: [
            { key: { id: "B", fromMe: false, remoteJid: "5511999990000@s.whatsapp.net" }, messageType: "extendedTextMessage", message: { extendedTextMessage: { text: " segunda " } }, messageTimestamp: 20 },
            { key: { id: "X", fromMe: true, remoteJid: "5511999990000@s.whatsapp.net" }, messageType: "conversation", message: { conversation: "resposta do robô" }, messageTimestamp: 15 },
            { key: { id: "Z", fromMe: false, remoteJid: "5521888880000@s.whatsapp.net" }, messageType: "conversation", message: { conversation: "outra pessoa" }, messageTimestamp: 16 },
            { key: { id: "A", fromMe: false, remoteJid: "5511999990000@s.whatsapp.net" }, messageType: "conversation", message: { conversation: "primeira" }, messageTimestamp: 10 },
          ],
        },
      }),
    };
  };
  const msgs = await W.buscarMensagensDoSamuel({ env: CFG, fetchFn });
  assert.equal(pedido.url, "https://evo.x/chat/findMessages/loja");
  assert.equal(pedido.apikey, "k");
  assert.deepEqual(pedido.body.where, { key: { remoteJid: "5511999990000@s.whatsapp.net" } });
  assert.deepEqual(msgs.map((m) => [m.id, m.texto]), [["A", "primeira"], ["B", "segunda"]]);
});

test("buscarMensagensDoSamuel: erro HTTP vira exceção (o laço tenta de novo)", async () => {
  await assert.rejects(W.buscarMensagensDoSamuel({ env: CFG, fetchFn: async () => ({ ok: false, status: 401 }) }), /401/);
  await assert.rejects(W.buscarMensagensDoSamuel({ env: {} }), /não configurado/);
});

test("dividir: corta mensagens longas em partes", () => {
  const partes = A.dividir("a".repeat(5000) + "\n" + "b".repeat(100), 3500);
  assert.equal(partes.length, 2);
  assert.ok(partes.every((p) => p.length <= 3500));
});

test("rodada: fluxo completo com WhatsApp e Claude simulados", async () => {
  let caixa = [];
  const enviados = [];
  const pedidos = [];
  const deps = {
    buscar: async () => caixa,
    enviar: async (t) => (enviados.push(t), { enviado: true }),
    pesquisar: async (p) => (pedidos.push(p), { ok: true, texto: "*Orçamento: refil (10)*\n1. Loja X – R$ 50,00" }),
    agora: () => 1000 * 1000,
  };
  // 1ª rodada: cria estado, manda ajuda, não responde nada antigo
  caixa = [{ id: "velha", ts: 500, texto: "pedido antigo" }];
  assert.equal((await A.rodada(deps)).processadas, 0);
  assert.match(enviados.at(-1), /atendente de orçamentos/);

  // pedido novo: avisa que está pesquisando e responde
  caixa = [{ id: "velha", ts: 500, texto: "pedido antigo" }, { id: "m1", ts: 1001, texto: "refil Acqua Pure, 10 unidades" }];
  assert.equal((await A.rodada(deps)).processadas, 1);
  assert.match(enviados.at(-2), /Pesquisando/);
  assert.match(enviados.at(-1), /Orçamento: refil/);
  assert.equal(pedidos.length, 1);
  assert.match(pedidos[0], /refil Acqua Pure, 10 unidades/);
  assert.doesNotMatch(pedidos[0], /pedido antigo/);

  // mesma caixa de novo: não repete
  assert.equal((await A.rodada(deps)).processadas, 0);
  assert.equal(pedidos.length, 1);

  // continuação leva o histórico
  caixa = [...caixa, { id: "m2", ts: 1002, texto: "e com frete?" }];
  await A.rodada(deps);
  assert.match(pedidos[1], /Conversa anterior[\s\S]*refil Acqua Pure[\s\S]*e com frete\?/);

  // comandos e mensagens sem texto não chamam o Claude
  caixa = [...caixa, { id: "m3", ts: 1003, texto: "Ajuda" }, { id: "m4", ts: 1004, texto: "", tipo: "imageMessage" }, { id: "m5", ts: 1005, texto: "novo" }];
  await A.rodada(deps);
  assert.equal(pedidos.length, 2);
  assert.match(enviados.join("\n"), /só entendo mensagem de texto/);
  assert.match(enviados.at(-1), /esqueci a conversa/);
  assert.deepEqual((await A.lerEstado()).historico, []);

  // falha do Claude vira aviso
  deps.pesquisar = async () => ({ ok: false, motivo: "o limite de uso do seu plano do Claude acabou por agora; tente mais tarde" });
  caixa = [...caixa, { id: "m6", ts: 1006, texto: "orçamento de 50 caixas" }];
  await A.rodada(deps);
  assert.match(enviados.at(-1), /Não consegui fazer o orçamento: o limite de uso/);

  const log = (await readFile(join(dir, "logs", "atendente.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(log.some((l) => l.resultado === "respondida"));
  assert.ok(!JSON.stringify(log).includes("Acqua"), "log não guarda o texto das mensagens");
});

// Claude Code simulado: um script rodado pelo Node (funciona também no Windows) que lê a entrada e confere os argumentos.
async function falsoClaude(corpo) {
  const arq = join(dir, `falso-claude-${Math.random().toString(36).slice(2)}.mjs`);
  await writeFile(arq, `${corpo}\n`);
  return { bin: process.execPath, binArgs: [arq] };
}

test("pesquisarComClaude: só WebSearch/WebFetch, pedido pela entrada padrão", async () => {
  const falso = await falsoClaude(`let e="";process.stdin.on("data",c=>e+=c).on("end",()=>{const a=process.argv.slice(2);const i=a.indexOf("--tools");process.stdout.write(JSON.stringify({tools:a[i+1],allowed:a[a.indexOf("--allowedTools")+1],p:a.includes("-p"),entrada:e}));});`);
  const r = await A.pesquisarComClaude("orçamento \"teste\" & | ; $(x)", { ...falso, cwd: join(dir, "vazia") });
  assert.equal(r.ok, true, r.motivo);
  const j = JSON.parse(r.texto);
  assert.equal(j.tools, "WebSearch,WebFetch");
  assert.equal(j.allowed, "WebSearch,WebFetch");
  assert.equal(j.p, true);
  assert.equal(j.entrada, "orçamento \"teste\" & | ; $(x)", "texto chega intacto, sem shell");
});

test("pesquisarComClaude: sem login, limite de uso, programa ausente e demora", async () => {
  const semLogin = await falsoClaude(`process.stdin.resume();process.stdin.on("end",()=>{process.stderr.write("Invalid API key · Please run /login");process.exit(1);});`);
  assert.match((await A.pesquisarComClaude("x", { ...semLogin })).motivo, /não está logado/);
  const limite = await falsoClaude(`process.stdin.resume();process.stdin.on("end",()=>{process.stdout.write("Claude usage limit reached");process.exit(1);});`);
  assert.match((await A.pesquisarComClaude("x", { ...limite })).motivo, /limite de uso/);
  assert.match((await A.pesquisarComClaude("x", { bin: join(dir, "nao-existe") })).motivo, /não consegui abrir o Claude Code/);
  const lento = await falsoClaude(`setTimeout(()=>{},60000);`);
  assert.match((await A.pesquisarComClaude("x", { ...lento, limiteMs: 200 })).motivo, /tempo limite/);
});

test("início automático: arquivos .cmd e .vbs certos, caminho com espaço, acento recusado", async () => {
  const { caminhos, arquivos } = await import("../fluxos/atendente-auto.mjs");
  const c = caminhos({ pasta: "C:\\Users\\x\\.config\\mcp-mercadolivre", appdata: "C:\\Users\\x\\AppData\\Roaming", node: "C:\\node\\node.exe", script: "C:\\Users\\x\\Mercado livre\\a.mjs" });
  assert.match(c.vbs, /Start Menu\\Programs\\Startup\\MercadoLivre-atendente\.vbs$/);
  const f = arquivos(c);
  assert.equal(f.cmd, '@echo off\r\n"C:\\node\\node.exe" "C:\\Users\\x\\Mercado livre\\a.mjs" >> "C:\\Users\\x\\.config\\mcp-mercadolivre\\logs\\atendente-saida.txt" 2>&1\r\n');
  assert.equal(f.vbs, 'Set sh = CreateObject("WScript.Shell")\r\nsh.Run """C:\\Users\\x\\.config\\mcp-mercadolivre\\atendente.cmd""", 0, False\r\n', "0 = sem janela");
  assert.throws(() => arquivos({ ...c, script: "C:\\Users\\João\\a.mjs" }), /acento/);
});
