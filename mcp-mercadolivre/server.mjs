#!/usr/bin/env node
// Servidor MCP (stdio, JSON-RPC 2.0) para a conta do Samuel no Mercado Livre.
// Sem dependências. Tudo que não for resposta vai para stderr.

import { createInterface } from "node:readline";
import { tools } from "./tools.mjs";
import { MLError } from "./ml.mjs";
import { sanitize } from "./privacy.mjs";

const SERVER_INFO = { name: "mercadolivre", version: "1.0.0" };
const LATEST = "2025-06-18";
const MAX_CHARS = 60000;

const byName = new Map(tools.map((t) => [t.name, t]));

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function missingRequired(tool, args) {
  return (tool.inputSchema.required || []).filter(
    (k) => args[k] === undefined || args[k] === null || args[k] === ""
  );
}

function asText(value) {
  let text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  if (text.length > MAX_CHARS) {
    text =
      text.slice(0, MAX_CHARS) +
      `\n\n[cortado: a resposta tinha ${text.length} caracteres. Use limit/offset ou filtros.]`;
  }
  return text;
}

async function callTool(name, args) {
  const tool = byName.get(name);
  if (!tool) return { content: [{ type: "text", text: asText({ erro: `Ferramenta desconhecida: ${name}` }) }], isError: true };
  const missing = missingRequired(tool, args);
  if (missing.length) {
    return { content: [{ type: "text", text: asText({ erro: `Faltam parâmetros: ${missing.join(", ")}` }) }], isError: true };
  }
  try {
    const result = sanitize(await tool.run(args));
    return { content: [{ type: "text", text: asText(result) }] };
  } catch (e) {
    const detail = e instanceof MLError ? { erro: e.message, status: e.status, resposta: sanitize(e.body) } : { erro: String(e?.message || e) };
    return { content: [{ type: "text", text: asText(detail) }], isError: true };
  }
}

async function handle(msg) {
  const { id, method, params } = msg;
  const isRequest = id !== undefined && id !== null;
  try {
    switch (method) {
      case "initialize":
        return isRequest &&
          send({
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: params?.protocolVersion || LATEST,
              capabilities: { tools: { listChanged: false } },
              serverInfo: SERVER_INFO,
              instructions:
                "Acesso direto à conta do vendedor no Mercado Livre (API oficial). Ferramentas que escrevem só executam com confirmado=true; sem isso devolvem uma prévia. Só confirme depois do 'sim' do Samuel.",
            },
          });
      case "ping":
        return isRequest && send({ jsonrpc: "2.0", id, result: {} });
      case "tools/list":
        return (
          isRequest &&
          send({
            jsonrpc: "2.0",
            id,
            result: {
              tools: tools.map(({ name, description, inputSchema, annotations }) => ({
                name,
                description,
                inputSchema,
                ...(annotations ? { annotations } : {}),
              })),
            },
          })
        );
      case "tools/call": {
        const result = await callTool(params?.name, params?.arguments || {});
        return isRequest && send({ jsonrpc: "2.0", id, result });
      }
      default:
        if (method?.startsWith("notifications/")) return;
        return isRequest && send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Método não suportado: ${method}` } });
    }
  } catch (e) {
    if (isRequest) send({ jsonrpc: "2.0", id, error: { code: -32603, message: String(e?.message || e) } });
  }
}

const inflight = new Set();
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } });
  }
  for (const m of Array.isArray(msg) ? msg : [msg]) {
    const p = handle(m).finally(() => inflight.delete(p));
    inflight.add(p);
  }
});
rl.on("close", async () => {
  await Promise.allSettled([...inflight]);
  process.exit(0);
});
console.error(`[mcp-mercadolivre] pronto, ${tools.length} ferramentas`);
