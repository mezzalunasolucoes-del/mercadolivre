#!/usr/bin/env node
// Agenda a triagem diária no Agendador de Tarefas do Windows.
//   node fluxos/agendar.mjs                 mostra o que vai ser feito (não muda nada)
//   node fluxos/agendar.mjs --instalar      cria as tarefas (padrão 08:00 e 14:00)
//   node fluxos/agendar.mjs --instalar --horarios 09:00,15:30
//   node fluxos/agendar.mjs --remover       apaga as tarefas
//   node fluxos/agendar.mjs --status        mostra se as tarefas existem
// A tarefa roda a triagem (só leitura) e mostra um aviso na tela se houver reclamação P1 nova ou erro.
import { writeFile, mkdir, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TOKEN_FILE } from "../ml.mjs";

const PASTA_TAREFAS = "MercadoLivre";
export const nomeTarefa = (h) => `${PASTA_TAREFAS}\\Triagem ${h.replace(":", "h")}`;

export function validarHorarios(txt) {
  const hs = String(txt).split(",").map((s) => s.trim()).filter(Boolean);
  if (!hs.length || hs.length > 6) throw new Error("Informe de 1 a 6 horários, ex.: 08:00,14:00");
  for (const h of hs) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) throw new Error(`Horário inválido: ${h} (use HH:MM)`);
  return [...new Set(hs)];
}

export function plano({ horarios, node, script, pasta }) {
  const cmd = join(pasta, "triagem.cmd");
  const saida = join(pasta, "logs", "triagem-saida.txt");
  const conteudo = `@echo off\r\n"${node}" "${script}" --notificar >> "${saida}" 2>&1\r\n`;
  const criar = horarios.map((h) => ["schtasks", ["/Create", "/F", "/SC", "DAILY", "/ST", h, "/TN", nomeTarefa(h), "/TR", `"${cmd}"`]]);
  return { cmd, conteudo, criar };
}

function tarefasExistentes() {
  const r = spawnSync("schtasks", ["/Query", "/FO", "CSV", "/NH"], { encoding: "utf8", windowsHide: true });
  return (r.stdout || "").split(/\r?\n/).map((l) => l.split(",")[0]?.replace(/"/g, "")).filter((n) => n?.startsWith(`\\${PASTA_TAREFAS}\\Triagem`));
}

function rodar([exe, args]) {
  const r = spawnSync(exe, args, { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error(`${exe} ${args[0]} falhou: ${(r.stderr || r.stdout || "").trim()}`);
  return r.stdout.trim();
}

async function main(argv) {
  const pasta = process.env.ML_FLUXOS_DIR || dirname(TOKEN_FILE);
  const script = resolve(dirname(fileURLToPath(import.meta.url)), "triagem-diaria.mjs");
  const i = argv.indexOf("--horarios");
  const horarios = validarHorarios(i >= 0 ? argv[i + 1] : "08:00,14:00");
  const p = plano({ horarios, node: process.execPath, script, pasta });
  const windows = process.platform === "win32";

  if (argv.includes("--status")) {
    if (!windows) return "Só funciona no Windows.";
    const t = tarefasExistentes();
    return t.length ? `Tarefas agendadas:\n${t.join("\n")}` : "Nenhuma tarefa de triagem agendada.";
  }
  if (argv.includes("--remover")) {
    if (!windows) return "Só funciona no Windows.";
    const t = tarefasExistentes();
    for (const n of t) rodar(["schtasks", ["/Delete", "/F", "/TN", n]]);
    await rm(p.cmd, { force: true });
    return t.length ? `Removidas: ${t.join(", ")}` : "Nada para remover.";
  }
  const descricao = [
    `Arquivo: ${p.cmd}`,
    ...p.criar.map(([, a]) => `Tarefa "${a[a.indexOf("/TN") + 1]}" todo dia às ${a[a.indexOf("/ST") + 1]}`),
    "A tarefa só lê o Mercado Livre. Aviso na tela se houver reclamação P1 nova ou erro.",
    `Resultado da última rodada: ${join(pasta, "ultima-triagem.txt")}`,
    `Desligar sem apagar: crie o arquivo ${join(pasta, "FLUXOS_DESLIGADOS")}`,
  ];
  if (!argv.includes("--instalar")) return `Prévia (nada foi feito):\n${descricao.join("\n")}\n\nPara criar: node fluxos/agendar.mjs --instalar`;
  if (!windows) return "O agendamento automático só foi feito para Windows.";
  await mkdir(join(pasta, "logs"), { recursive: true });
  await writeFile(p.cmd, p.conteudo);
  // horários antigos que não estão mais na lista saem
  const manter = new Set(horarios.map((h) => `\\${nomeTarefa(h)}`));
  for (const n of tarefasExistentes()) if (!manter.has(n)) rodar(["schtasks", ["/Delete", "/F", "/TN", n]]);
  for (const c of p.criar) rodar(c);
  return `Agendado:\n${descricao.join("\n")}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await main(process.argv.slice(2)));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
