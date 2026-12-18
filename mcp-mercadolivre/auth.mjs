#!/usr/bin/env node
// Login inicial: liga o MCP à conta do Mercado Livre. Rode uma vez com `npm run auth`.
// Os tokens ficam em ~/.config/mcp-mercadolivre/tokens.json (fora do projeto e do GitHub).

import { createInterface } from "node:readline/promises";
import { randomBytes } from "node:crypto";
import { AUTH_BASE, TOKEN_FILE, exchangeCode, api } from "./ml.mjs";

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q, fallback) => (await rl.question(q)).trim() || fallback || "";

console.log("\nLogin do MCP do Mercado Livre\n");
console.log("Os dados ficam só neste computador, em:", TOKEN_FILE, "\n");

const client_id = process.env.ML_CLIENT_ID || (await ask("App ID (client_id): "));
const client_secret = process.env.ML_CLIENT_SECRET || (await ask("Chave secreta (client_secret): "));
const redirect_uri = process.env.ML_REDIRECT_URI || (await ask("URI de redirect cadastrada no app [https://localhost]: ", "https://localhost"));

if (!client_id || !client_secret) {
  console.error("Faltou o App ID ou a chave secreta.");
  process.exit(1);
}

const state = randomBytes(8).toString("hex");
const url = new URL(`${AUTH_BASE}/authorization`);
url.search = new URLSearchParams({ response_type: "code", client_id, redirect_uri, state }).toString();

console.log("\n1) Abra este link no navegador, logado na conta da loja, e clique em Permitir:\n");
console.log("   " + url.toString() + "\n");
console.log("2) O navegador vai para uma página que pode dar erro. Tudo bem.");
console.log("   Copie o endereço inteiro da barra (tem ?code=...) e cole aqui.\n");

const pasted = await ask("Endereço ou código: ");
let code = pasted;
try {
  const u = new URL(pasted);
  code = u.searchParams.get("code") || "";
  const back = u.searchParams.get("state");
  if (back && back !== state) {
    console.error("O código não é deste login (state diferente). Rode de novo.");
    process.exit(1);
  }
} catch {}
if (!code) {
  console.error("Não achei o código no que foi colado.");
  process.exit(1);
}

try {
  const saved = await exchangeCode(code, redirect_uri, { client_id, client_secret });
  const me = await api("GET", "/users/me");
  console.log(`\nPronto. Conectado como ${me.nickname} (id ${saved.user_id}).`);
  console.log("O token renova sozinho. Só repita este login se ficar 6 meses sem usar ou se trocar a senha do app.\n");
} catch (e) {
  console.error("\nNão deu certo:", e.message);
  if (e.body) console.error(JSON.stringify(e.body, null, 2));
  process.exit(1);
} finally {
  rl.close();
}
