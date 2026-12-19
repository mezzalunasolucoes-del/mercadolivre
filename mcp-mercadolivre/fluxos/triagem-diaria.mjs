#!/usr/bin/env node
// Fluxo 1: triagem diária. Só leitura no Mercado Livre.
// Gatilho: manual (`npm run fluxo:triagem`) ou agendador. Não responde, não envia mensagem, não muda anúncio.
// Estado, trava e log ficam ao lado do token (fora do repositório, modo 600).
import { readFile, writeFile, appendFile, mkdir, rm, chmod, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { TOKEN_FILE } from "../ml.mjs";
import { tools } from "../tools.mjs";
import { avisarWhatsApp, configWhatsApp, textoTriagem } from "../whatsapp.mjs";

const PASTA = process.env.ML_FLUXOS_DIR || dirname(TOKEN_FILE);
export const ARQ = {
  desligado: join(PASTA, "FLUXOS_DESLIGADOS"),
  trava: join(PASTA, "triagem.lock"),
  estado: join(PASTA, "triagem-estado.json"),
  log: join(PASTA, "logs", "fluxos.jsonl"),
};
const TRAVA_VELHA_MS = 15 * 60 * 1000; // trava de execução que caiu no meio

const chave = (i) => `${i.tipo}:${i.id}`;

// Compara a fila de agora com a última: o que é novo, o que subiu de prioridade, o que saiu.
export function comparar(anterior, fila) {
  const antes = new Map((anterior || []).map((i) => [i.chave, i.prioridade]));
  const agora = new Set(fila.map(chave));
  const novos = fila.filter((i) => !antes.has(chave(i)));
  const subiram = fila.filter((i) => antes.has(chave(i)) && i.prioridade < antes.get(chave(i)));
  const sairam = [...antes.keys()].filter((k) => !agora.has(k));
  return { novos, subiram, sairam };
}

async function log(evento) {
  await mkdir(dirname(ARQ.log), { recursive: true });
  await appendFile(ARQ.log, JSON.stringify({ quando: new Date().toISOString(), fluxo: "triagem-diaria", ...evento }) + "\n");
  await chmod(ARQ.log, 0o600).catch(() => {});
}

async function pegarTrava() {
  try {
    await writeFile(ARQ.trava, String(process.pid), { flag: "wx" });
    return true;
  } catch {
    const idade = await stat(ARQ.trava).then((s) => Date.now() - s.mtimeMs).catch(() => Infinity); // sumiu no meio: tenta de novo
    if (idade < TRAVA_VELHA_MS) return false;
    await rm(ARQ.trava, { force: true }); // execução anterior morreu: libera
    return pegarTrava();
  }
}

export async function rodar() {
  if (process.env.ML_FLUXOS === "off" || existsSync(ARQ.desligado)) {
    await log({ resultado: "desligado" }).catch(() => {});
    return { codigo: 0, texto: "Fluxos desligados. Nada foi lido." };
  }
  await mkdir(PASTA, { recursive: true });
  if (!(await pegarTrava())) {
    await log({ resultado: "ignorado", motivo: "outra execução em andamento" });
    return { codigo: 0, texto: "Já há uma triagem rodando. Esta foi ignorada." };
  }
  try {
    const ferramenta = tools.find((t) => t.name === "ml_triagem");
    let r;
    try {
      r = await ferramenta.run({});
    } catch (e) {
      await log({ resultado: "erro", status: e?.status ?? null, erro: e.message });
      // sem login ou erro geral: avisa e não toca no estado (a próxima rodada compara com a última boa)
      return { codigo: 1, texto: `Triagem falhou: ${e.message}` };
    }
    // Fonte que falhou não é "zero": seus itens da rodada anterior continuam guardados
    // (não viram "resolvidos" agora nem "novos" quando a fonte voltar).
    const falhou = {
      reclamacao: r.avisos.some((a) => a.startsWith("reclamações:")),
      pergunta: r.avisos.some((a) => a.startsWith("perguntas:")),
      mensagem: r.avisos.some((a) => a.startsWith("mensagens:")),
    };
    if (falhou.reclamacao && falhou.pergunta && falhou.mensagem) {
      await log({ resultado: "erro", erro: "nenhuma fonte respondeu", avisos: r.avisos });
      return { codigo: 1, texto: `Triagem falhou: o Mercado Livre não respondeu em nenhuma fonte. Nada foi comparado.\n${r.avisos.join("\n")}` };
    }
    const lido = existsSync(ARQ.estado) ? JSON.parse(await readFile(ARQ.estado, "utf8")).fila : [];
    const tipoDe = (i) => i.chave.split(":")[0];
    const guardados = lido.filter((i) => falhou[tipoDe(i)]);
    const dif = comparar(lido.filter((i) => !falhou[tipoDe(i)]), r.fila);
    const filaSalva = [...r.fila.map((i) => ({ chave: chave(i), prioridade: i.prioridade })), ...guardados];
    await writeFile(ARQ.estado, JSON.stringify({ gerado_em: r.gerado_em, fila: filaSalva }));
    await chmod(ARQ.estado, 0o600).catch(() => {});
    const p1Novo = [...dif.novos, ...dif.subiram].some((i) => i.prioridade === 1);
    // Aviso no WhatsApp do Samuel (Evolution API): só contagens, só se configurado. Falha no envio não derruba a triagem.
    let whatsapp = { enviado: false, motivo: configWhatsApp().motivo || "sem P1 novo" };
    if (p1Novo || configWhatsApp().resumoSempre) whatsapp = await avisarWhatsApp(textoTriagem(r.contagem, dif, p1Novo));
    await log({
      resultado: r.avisos.length ? "parcial" : "ok",
      contagem: r.contagem,
      novos: dif.novos.length,
      subiram: dif.subiram.length,
      sairam: dif.sairam.length,
      avisos: r.avisos,
      alerta: p1Novo,
      whatsapp: whatsapp.enviado ? "enviado" : whatsapp.motivo,
    });
    const texto = resumo(r, dif, p1Novo) + (whatsapp.enviado ? "\nAviso enviado no WhatsApp." : p1Novo ? `\nWhatsApp: não enviado (${whatsapp.motivo}).` : "");
    return { codigo: p1Novo ? 2 : 0, texto, dados: { ...r, ...dif } };
  } finally {
    await rm(ARQ.trava, { force: true });
  }
}

function resumo(r, dif, alerta) {
  const c = r.contagem;
  const linhas = [
    `${alerta ? "ALERTA: P1 novo. " : ""}Fila: ${r.fila.length} (P1 ${c.p1} · P2 ${c.p2} · P3 ${c.p3}). Novos: ${dif.novos.length}. Subiram: ${dif.subiram.length}. Resolvidos: ${dif.sairam.length}.`,
    ...r.fila.slice(0, 10).map((i, n) => `${n + 1}. P${i.prioridade} ${i.tipo} ${i.id}${i.prazo ? ` · prazo ${i.prazo}` : ""} → ${i.agente}${dif.novos.includes(i) ? " (novo)" : ""}`),
  ];
  if (r.avisos.length) linhas.push(`Avisos (fonte que falhou não é "zero"): ${r.avisos.join(" | ")}`);
  linhas.push("Nada foi respondido nem enviado. Próximo passo: chamar o agente dono do item 1.");
  return linhas.join("\n");
}

// Aviso na tela do próprio computador (nada sai para a internet). Só no Windows.
export function comandoAviso(codigo, texto) {
  if (codigo === 0) return null;
  const titulo = codigo === 2 ? "Mercado Livre: reclamação urgente (P1)" : "Mercado Livre: triagem falhou";
  const corpo = texto.split("\n")[0].replace(/'/g, "''").slice(0, 200);
  const ps = [
    "Add-Type -AssemblyName System.Windows.Forms",
    "$n = New-Object System.Windows.Forms.NotifyIcon",
    "$n.Icon = [System.Drawing.SystemIcons]::Information",
    "$n.Visible = $true",
    `$n.ShowBalloonTip(15000, '${titulo}', '${corpo}', 'Warning')`,
    "Start-Sleep -Seconds 16",
    "$n.Dispose()",
  ].join("; ");
  return ["powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", ps]];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await rodar();
  console.log(r.texto);
  process.exitCode = r.codigo;
  await mkdir(PASTA, { recursive: true }).catch(() => {});
  await writeFile(join(PASTA, "ultima-triagem.txt"), `${new Date().toLocaleString("pt-BR")}\n${r.texto}\n`).catch(() => {});
  const aviso = process.argv.includes("--notificar") && process.platform === "win32" && comandoAviso(r.codigo, r.texto);
  if (aviso) spawnSync(aviso[0], aviso[1], { stdio: "ignore", windowsHide: true });
}
