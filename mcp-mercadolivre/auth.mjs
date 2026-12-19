#!/usr/bin/env node
// Login inicial: liga o MCP à conta do Mercado Livre.
//
// Jeito interativo:   npm run auth
// Jeito em 2 passos:  npm run auth -- --link          (mostra o link de autorização)
//                     npm run auth -- --code "<URL>"  (troca o código pelo token)
//
// App ID e chave secreta vêm, nesta ordem: variáveis ML_CLIENT_ID / ML_CLIENT_SECRET,
// o arquivo mcp-mercadolivre/.env (fora do GitHub) ou a pergunta no terminal.
// Os tokens ficam em ~/.config/mcp-mercadolivre/tokens.json (fora do projeto).

import { createInterface } from "node:readline/promises";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AUTH_BASE, TOKEN_FILE, exchangeCode, api } from "./ml.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PENDING = join(dirname(TOKEN_FILE), "pending.json");

function loadEnvFile() {
  try {
    for (const line of readFileSync(join(here, ".env"), "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
}
loadEnvFile();

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args[i + 1] ?? "";
};
const mode = args.includes("--link") ? "link" : args.includes("--code") ? "code" : "interactive";

let rl;
const ask = async (q, fallback) => {
  rl ??= createInterface({ input: process.stdin, output: process.stdout });
  return (await rl.question(q)).trim() || fallback || "";
};

// PKCE (S256). É opcional no ML, mas obrigatório se o app tiver PKCE ligado. ML_PKCE=0 desliga.
const PKCE = process.env.ML_PKCE !== "0";
const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function newPkce() {
  if (!PKCE) return {};
  const verifier = b64url(randomBytes(48));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

function authUrl(client_id, redirect_uri, state, challenge) {
  const url = new URL(`${AUTH_BASE}/authorization`);
  const q = { response_type: "code", client_id, redirect_uri, state };
  if (challenge) Object.assign(q, { code_challenge: challenge, code_challenge_method: "S256" });
  url.search = new URLSearchParams(q).toString();
  return url.toString();
}

function parseCode(pasted, expectedState) {
  let code = pasted.trim();
  try {
    const u = new URL(code);
    code = u.searchParams.get("code") || "";
    const back = u.searchParams.get("state");
    if (expectedState && back && back !== expectedState) throw new Error("O código não é deste login (state diferente). Gere o link de novo.");
  } catch (e) {
    if (e.message.startsWith("O código")) throw e;
  }
  if (!code) throw new Error("Não achei o código no que foi colado.");
  return code;
}

async function finish(code, redirect_uri, creds, verifier) {
  const saved = await exchangeCode(code, redirect_uri, creds, verifier);
  const me = await api("GET", "/users/me");
  rmSync(PENDING, { force: true });
  console.log(`\nPronto. Conectado como ${me.nickname} (id ${saved.user_id}).`);
  console.log("O token renova sozinho. Só repita o login se ficar 4 meses sem usar ou se trocar a chave do app.\n");
}

async function main() {
  const redirect_uri = process.env.ML_REDIRECT_URI || "https://localhost";

  if (mode === "link") {
    const client_id = process.env.ML_CLIENT_ID;
    if (!client_id) throw new Error("Falta ML_CLIENT_ID no arquivo mcp-mercadolivre/.env.");
    const state = randomBytes(8).toString("hex");
    const pkce = newPkce();
    mkdirSync(dirname(PENDING), { recursive: true });
    writeFileSync(PENDING, JSON.stringify({ state, redirect_uri, verifier: pkce.verifier }), { mode: 0o600 });
    console.log("Abra este link logado na conta da loja (usuário ADMINISTRADOR, não colaborador) e clique em Permitir:\n");
    console.log(authUrl(client_id, redirect_uri, state, pkce.challenge));
    console.log("\nDepois copie o endereço inteiro da barra (tem ?code=...).");
    return;
  }

  if (mode === "code") {
    const client_id = process.env.ML_CLIENT_ID;
    const client_secret = process.env.ML_CLIENT_SECRET;
    if (!client_id || !client_secret) throw new Error("Faltam ML_CLIENT_ID e ML_CLIENT_SECRET no arquivo mcp-mercadolivre/.env.");
    let pending = {};
    try {
      pending = JSON.parse(readFileSync(PENDING, "utf8"));
    } catch {}
    const code = parseCode(flag("--code") || "", pending.state);
    return finish(code, pending.redirect_uri || redirect_uri, { client_id, client_secret }, pending.verifier);
  }

  console.log("\nLogin do MCP do Mercado Livre\n");
  console.log("Os dados ficam só neste computador, em:", TOKEN_FILE, "\n");
  const client_id = process.env.ML_CLIENT_ID || (await ask("App ID (client_id): "));
  const client_secret = process.env.ML_CLIENT_SECRET || (await ask("Chave secreta (client_secret): "));
  const uri = process.env.ML_REDIRECT_URI || (await ask("URI de redirect cadastrada no app [https://localhost]: ", "https://localhost"));
  if (!client_id || !client_secret) throw new Error("Faltou o App ID ou a chave secreta.");
  const state = randomBytes(8).toString("hex");
  const pkce = newPkce();
  console.log("\n1) Abra este link no navegador, logado na conta da loja (usuário ADMINISTRADOR), e clique em Permitir:\n");
  console.log("   " + authUrl(client_id, uri, state, pkce.challenge) + "\n");
  console.log("2) O navegador vai para uma página que pode dar erro. Tudo bem.");
  console.log("   Copie o endereço inteiro da barra (tem ?code=...) e cole aqui.\n");
  const code = parseCode(await ask("Endereço ou código: "), state);
  return finish(code, uri, { client_id, client_secret }, pkce.verifier);
}

try {
  await main();
} catch (e) {
  console.error("\nNão deu certo:", e.message);
  if (e.body) console.error(JSON.stringify(e.body, null, 2));
  process.exitCode = 1;
} finally {
  rl?.close();
}
