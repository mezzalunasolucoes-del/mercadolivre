// Cliente da API oficial do Mercado Livre, com renovação automática do token.
// Sem dependências: usa o fetch do Node 18+.

import { readFile, writeFile, mkdir, chmod } from "node:fs/promises";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

export const API_BASE = process.env.ML_API_BASE || "https://api.mercadolibre.com";
export const AUTH_BASE = process.env.ML_AUTH_BASE || "https://auth.mercadolivre.com.br";
export const TOKEN_FILE =
  process.env.ML_TOKEN_FILE || join(homedir(), ".config", "mcp-mercadolivre", "tokens.json");

export class MLError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function loadTokens() {
  try {
    return JSON.parse(await readFile(TOKEN_FILE, "utf8"));
  } catch {
    return null;
  }
}

export async function saveTokens(t) {
  await mkdir(dirname(TOKEN_FILE), { recursive: true });
  await writeFile(TOKEN_FILE, JSON.stringify(t, null, 2));
  await chmod(TOKEN_FILE, 0o600).catch(() => {});
}

function credentials(saved) {
  const client_id = process.env.ML_CLIENT_ID || saved?.client_id;
  const client_secret = process.env.ML_CLIENT_SECRET || saved?.client_secret;
  return { client_id, client_secret };
}

// Troca código ou refresh token por um token novo. O refresh token do ML só vale uma vez:
// o novo precisa ser salvo sempre.
export async function requestToken(params) {
  const res = await fetch(`${API_BASE}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(params).toString(),
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!res.ok) throw new MLError(`Falha ao obter token (${res.status})`, res.status, body);
  return body;
}

function toSaved(tok, creds) {
  return {
    client_id: creds.client_id,
    client_secret: creds.client_secret,
    access_token: tok.access_token,
    refresh_token: tok.refresh_token,
    user_id: tok.user_id,
    expires_at: Date.now() + (tok.expires_in ?? 21600) * 1000,
  };
}

export async function exchangeCode(code, redirect_uri, creds) {
  const tok = await requestToken({
    grant_type: "authorization_code",
    client_id: creds.client_id,
    client_secret: creds.client_secret,
    code,
    redirect_uri,
  });
  const saved = toSaved(tok, creds);
  await saveTokens(saved);
  return saved;
}

let cache = null;
let refreshing = null;

async function refresh(saved) {
  const creds = credentials(saved);
  const refresh_token = saved?.refresh_token || process.env.ML_REFRESH_TOKEN;
  if (!creds.client_id || !creds.client_secret || !refresh_token) {
    throw new MLError(
      "MCP do Mercado Livre sem login. Rode `npm run auth` na pasta mcp-mercadolivre (veja o README).",
      401
    );
  }
  const tok = await requestToken({
    grant_type: "refresh_token",
    client_id: creds.client_id,
    client_secret: creds.client_secret,
    refresh_token,
  });
  const next = toSaved(tok, creds);
  await saveTokens(next);
  return next;
}

export async function session({ force = false } = {}) {
  if (!cache) cache = await loadTokens();
  const fresh = cache?.access_token && cache.expires_at - Date.now() > 5 * 60 * 1000;
  if (fresh && !force) return cache;
  if (!refreshing) {
    refreshing = refresh(cache).finally(() => {
      refreshing = null;
    });
  }
  cache = await refreshing;
  return cache;
}

export async function userId() {
  const s = await session();
  if (s.user_id) return s.user_id;
  const me = await api("GET", "/users/me");
  cache.user_id = me.id;
  await saveTokens(cache);
  return me.id;
}

function buildUrl(path, query) {
  if (!path.startsWith("/")) throw new MLError("O caminho precisa começar com /", 400);
  const url = new URL(API_BASE + path);
  for (const [k, v] of Object.entries(query || {})) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  return url;
}

export async function api(method, path, { query, body, headers } = {}, retried = false) {
  const s = await session();
  const res = await fetch(buildUrl(path, query), {
    method,
    headers: {
      authorization: `Bearer ${s.access_token}`,
      accept: "application/json",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !retried) {
    await session({ force: true });
    return api(method, path, { query, body, headers }, true);
  }
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = text;
  }
  if (!res.ok) {
    throw new MLError(`Mercado Livre respondeu ${res.status} em ${method} ${path}`, res.status, data);
  }
  return data;
}
