// Login em 2 passos com PKCE (S256) contra um Mercado Livre simulado.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const auth = join(dirname(fileURLToPath(import.meta.url)), "..", "auth.mjs");
const b64url = (b) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
let mock, env, lastToken;

before(async () => {
  mock = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url === "/oauth/token") {
        lastToken = Object.fromEntries(new URLSearchParams(body));
        return res.end(JSON.stringify({ access_token: "A", refresh_token: "R", user_id: 42, expires_in: 21600 }));
      }
      if (req.url === "/users/me") return res.end(JSON.stringify({ id: 42, nickname: "LOJA" }));
      res.statusCode = 404;
      res.end("{}");
    });
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  const dir = await mkdtemp(join(tmpdir(), "mlauth-"));
  env = {
    ...process.env,
    ML_API_BASE: `http://127.0.0.1:${mock.address().port}`,
    ML_TOKEN_FILE: join(dir, "tokens.json"),
    ML_CLIENT_ID: "123",
    ML_CLIENT_SECRET: "SEG",
  };
});
after(() => mock.close());

const linkOf = (out) => new URL(out.match(/https:\/\/\S+/)[0]);

test("PKCE: o verificador enviado bate com o desafio do link", async () => {
  const link = linkOf((await run(process.execPath, [auth, "--link"], { env })).stdout);
  assert.equal(link.searchParams.get("code_challenge_method"), "S256");
  const challenge = link.searchParams.get("code_challenge");
  const state = link.searchParams.get("state");
  const { stdout } = await run(process.execPath, [auth, "--code", `https://localhost/?code=TG-1&state=${state}`], { env });
  assert.match(stdout, /Conectado como LOJA/);
  assert.equal(b64url(createHash("sha256").update(lastToken.code_verifier).digest()), challenge);
  assert.equal(lastToken.code, "TG-1");
  assert.equal(JSON.parse(await readFile(env.ML_TOKEN_FILE, "utf8")).refresh_token, "R");
});

test("ML_PKCE=0 desliga o PKCE", async () => {
  const e = { ...env, ML_PKCE: "0" };
  const link = linkOf((await run(process.execPath, [auth, "--link"], { env: e })).stdout);
  assert.equal(link.searchParams.get("code_challenge"), null);
  await run(process.execPath, [auth, "--code", `https://localhost/?code=TG-2&state=${link.searchParams.get("state")}`], { env: e });
  assert.equal(lastToken.code_verifier, undefined);
});
