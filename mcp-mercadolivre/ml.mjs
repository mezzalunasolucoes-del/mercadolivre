// Cliente da API oficial do Mercado Livre, com renovação automática do token.
// Sem dependências: usa o fetch do Node 18+.

import { readFile, writeFile, mkdir, chmod, rm, stat } from "node:fs/promises";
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
  const res = await chamar("POST", "/oauth/token", `${API_BASE}/oauth/token`, {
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

export async function exchangeCode(code, redirect_uri, creds, code_verifier) {
  const params = {
    grant_type: "authorization_code",
    client_id: creds.client_id,
    client_secret: creds.client_secret,
    code,
    redirect_uri,
  };
  if (code_verifier) params.code_verifier = code_verifier;
  const tok = await requestToken(params);
  const saved = toSaved(tok, creds);
  await saveTokens(saved);
  return saved;
}

let cache = null;
let refreshing = null;
const FRESCO_MS = 5 * 60 * 1000;
const fresco = (t, recusado) => t?.access_token && t.access_token !== recusado && t.expires_at - Date.now() > FRESCO_MS;

// Trava entre processos (o servidor do Claude e a triagem agendada usam o mesmo arquivo).
// O refresh token do ML só vale uma vez: dois processos renovando juntos derrubariam o login.
async function comTrava(fn) {
  const trava = `${TOKEN_FILE}.lock`;
  await mkdir(dirname(TOKEN_FILE), { recursive: true });
  const inicio = Date.now();
  for (;;) {
    try {
      await writeFile(trava, String(process.pid), { flag: "wx" });
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const idade = await stat(trava).then((s) => Date.now() - s.mtimeMs).catch(() => 0);
      if (idade > 30000) {
        await rm(trava, { force: true }); // processo anterior caiu no meio
        continue;
      }
      if (Date.now() - inicio > 15000) throw new MLError("Outro processo está renovando o login do Mercado Livre. Tente de novo em instantes.", 503);
      await sleep(150);
    }
  }
  try {
    return await fn();
  } finally {
    await rm(trava, { force: true });
  }
}

// Renova o token. Antes, relê o arquivo: se outro processo já renovou, usa o token dele
// (e o refresh token mais novo) em vez de gastar um refresh token velho.
async function refresh(saved, recusado) {
  return comTrava(async () => {
    const disco = await loadTokens();
    if (fresco(disco, recusado)) return disco;
    return renovar(disco || saved);
  });
}

async function renovar(saved) {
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
  if (!force && fresco(cache)) return cache;
  if (!refreshing) {
    refreshing = refresh(cache, force ? cache?.access_token : null).finally(() => {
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

export const TIMEOUT_MS = Number(process.env.ML_TIMEOUT_MS ?? 30000);

// fetch com prazo. API travada ou sem internet vira MLError legível em vez de travar para sempre.
// Escrita que passou do prazo pode ter entrado no ML: a mensagem manda conferir antes de repetir.
async function chamar(method, path, url, init) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const conferir = method === "GET" ? "" : " Confira no site do Mercado Livre se a ação entrou antes de repetir.";
    if (e?.name === "TimeoutError" || e?.name === "AbortError")
      throw new MLError(`Mercado Livre não respondeu em ${Math.round(TIMEOUT_MS / 1000)} s (${method} ${path}).${conferir}`, 504);
    throw new MLError(`Sem conexão com o Mercado Livre (${e?.cause?.code || e?.message}).${conferir}`, 0);
  }
}

export const RETRY = { max: Number(process.env.ML_RETRY_MAX ?? 3), baseMs: Number(process.env.ML_RETRY_BASE_MS ?? 1000) };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Espera antes de repetir um 429: respeita Retry-After; senão, backoff exponencial com jitter
// (recomendação oficial do ML para o erro 429).
function backoff(res, attempt) {
  const after = Number(res.headers.get("retry-after"));
  if (after > 0) return Math.min(after * 1000, 30000);
  const exp = RETRY.baseMs * 2 ** attempt;
  return Math.min(exp / 2 + Math.random() * (exp / 2), 30000);
}

async function parse(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return text;
  }
}

// Faz a chamada com o token, renova uma vez se vier 401 e repete com espera se vier 429.
async function send(method, path, { query, headers, body, contentType }) {
  for (let attempt = 0, renewed = false; ; attempt++) {
    const s = await session();
    const res = await chamar(method, path, buildUrl(path, query), {
      method,
      headers: {
        authorization: `Bearer ${s.access_token}`,
        accept: "application/json",
        ...(contentType ? { "content-type": contentType } : {}),
        ...headers,
      },
      body,
    });
    if (res.status === 401 && !renewed) {
      renewed = true;
      await session({ force: true });
      continue;
    }
    if (res.status === 429 && attempt < RETRY.max) {
      await sleep(backoff(res, attempt));
      continue;
    }
    const data = await parse(res);
    if (!res.ok) {
      const extra =
        res.status === 429 ? " (limite de chamadas do ML; tente de novo em alguns minutos)"
        : res.status === 401 ? " (login recusado mesmo depois de renovar: rode `npm run auth` de novo)"
        : res.status === 403 ? " (sem permissão: o login precisa ser do usuário ADMINISTRADOR da conta e o app precisa ter as permissões de leitura e escrita)"
        : "";
      throw new MLError(`Mercado Livre respondeu ${res.status} em ${method} ${path}${extra}`, res.status, data);
    }
    return data;
  }
}

export async function api(method, path, { query, body, headers } = {}) {
  return send(method, path, {
    query,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    contentType: body !== undefined ? "application/json" : undefined,
  });
}

// Envio de arquivo (multipart/form-data, campo "file"), usado para provas em reclamação.
export async function upload(path, { bytes, filename, mime }) {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mime }), filename);
  return send("POST", path, { body: form });
}
