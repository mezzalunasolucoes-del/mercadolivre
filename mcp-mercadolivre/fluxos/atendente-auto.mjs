#!/usr/bin/env node
// Faz o atendente de orçamentos abrir sozinho, sem janela, quando o Samuel entra no Windows.
// Usa a pasta "Inicializar" do usuário (não precisa de administrador).
//   node fluxos/atendente-auto.mjs              mostra o que vai ser feito (não muda nada)
//   node fluxos/atendente-auto.mjs --instalar   instala
//   node fluxos/atendente-auto.mjs --ligar      instala e já abre agora (sem esperar reiniciar)
//   node fluxos/atendente-auto.mjs --remover    tira do início automático
//   node fluxos/atendente-auto.mjs --status     mostra se está instalado e se está rodando
// Para parar sem desinstalar: crie FLUXOS_DESLIGADOS na pasta do token (o atendente fica em espera).
import { writeFile, mkdir, rm, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join, resolve, win32 } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

export function caminhos({ pasta, appdata, node, script }) {
  return {
    cmd: win32.join(pasta, "atendente.cmd"),
    vbs: win32.join(appdata, "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "MercadoLivre-atendente.vbs"),
    saida: win32.join(pasta, "logs", "atendente-saida.txt"),
    trava: win32.join(pasta, "atendente.lock"),
    node,
    script,
  };
}

// .cmd: roda o atendente e guarda o que ele escreve na tela num arquivo.
// .vbs: abre o .cmd escondido (0 = sem janela; False = não espera terminar).
export function arquivos(c) {
  const naoAscii = [c.node, c.script, c.cmd, c.saida].find((p) => /[^\x20-\x7e]/.test(p));
  if (naoAscii) throw new Error(`Caminho com acento ou caractere especial (${naoAscii}). Mova a pasta para um caminho sem acento.`);
  return {
    cmd: `@echo off\r\n"${c.node}" "${c.script}" >> "${c.saida}" 2>&1\r\n`,
    vbs: `Set sh = CreateObject("WScript.Shell")\r\nsh.Run """${c.cmd}""", 0, False\r\n`,
  };
}

async function rodando(c) {
  if (!existsSync(c.trava)) return false;
  const pid = Number(await readFile(c.trava, "utf8").catch(() => "0"));
  try {
    return pid > 0 && (process.kill(pid, 0), true);
  } catch {
    return false;
  }
}

async function main(argv) {
  if (process.platform !== "win32") return "Só funciona no Windows.";
  const pasta = process.env.ML_FLUXOS_DIR || join(homedir(), ".config", "mcp-mercadolivre");
  const appdata = process.env.APPDATA || join(homedir(), "AppData", "Roaming");
  const script = resolve(dirname(fileURLToPath(import.meta.url)), "atendente-orcamentos.mjs");
  const c = caminhos({ pasta, appdata, node: process.execPath, script });

  if (argv.includes("--status")) {
    return [
      `Início automático: ${existsSync(c.vbs) ? "instalado" : "não instalado"}`,
      `Atendente rodando agora: ${(await rodando(c)) ? "sim" : "não"}`,
      `Pausado (FLUXOS_DESLIGADOS): ${existsSync(join(pasta, "FLUXOS_DESLIGADOS")) ? "sim" : "não"}`,
      `Saída: ${c.saida}`,
    ].join("\n");
  }
  if (argv.includes("--remover")) {
    const tinha = existsSync(c.vbs);
    await rm(c.vbs, { force: true });
    await rm(c.cmd, { force: true });
    const vivo = await rodando(c);
    return `${tinha ? "Tirado do início automático." : "Não estava instalado."}${vivo ? "\nO atendente que já está aberto continua até reiniciar o Windows (ou feche o node.exe no Gerenciador de Tarefas)." : ""}`;
  }
  const f = arquivos(c);
  const descricao = [
    `Arquivo de início: ${c.vbs}`,
    `Comando: ${c.cmd}`,
    "Abre sem janela toda vez que você entrar no Windows. Só fala com o seu número; só pesquisa preços.",
    `O que ele escreve fica em: ${c.saida}`,
    "Ver se está rodando: npm run atendente:status. Tirar: npm run atendente:remover.",
  ];
  if (!argv.includes("--instalar") && !argv.includes("--ligar")) return `Prévia (nada foi feito):\n${descricao.join("\n")}`;
  await mkdir(join(pasta, "logs"), { recursive: true });
  await mkdir(dirname(c.vbs), { recursive: true });
  await writeFile(c.cmd, f.cmd);
  await writeFile(c.vbs, f.vbs);
  let extra = "";
  if (argv.includes("--ligar")) {
    if (await rodando(c)) extra = "\nO atendente já estava rodando: não abri outro.";
    else {
      spawn("wscript.exe", [c.vbs], { detached: true, stdio: "ignore", windowsHide: true }).unref();
      extra = "\nAtendente aberto agora (sem janela).";
    }
  }
  return `Instalado:\n${descricao.join("\n")}${extra}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await main(process.argv.slice(2)));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
