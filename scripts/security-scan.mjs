#!/usr/bin/env node
// @ts-check
/**
 * Fase 9 — orquestrador de varredura de segurança (SCA + segredos + vulns OSV).
 *
 * Roda os scanners externos do plano de pentest e resume o resultado. Ferramentas
 * ausentes são PULADAS com instrução de instalação (não falham o run) — assim o
 * comando é útil na máquina do dev sem tudo instalado E no CI com tudo presente.
 *
 * Portão de falha (exit 1): apenas o `pnpm audit --prod` com achados CRÍTICOS/ALTOS.
 * Advisories moderados são reportados mas não quebram o build (política da Fase 9;
 * os moderados transitivos conhecidos estão fixados em `pnpm-workspace.yaml`).
 *
 * A varredura dinâmica (OWASP ZAP baseline) NÃO entra aqui: exige o app no ar em
 * localhost:3000 e roda via Docker — ver `docs/PENTEST.md` para o comando.
 *
 * Uso: `pnpm security`  (ou `node scripts/security-scan.mjs`)
 */
import { spawnSync } from "node:child_process";

const isWindows = process.platform === "win32";

/** Existe no PATH? (usa `where`/`which`). */
function hasTool(bin) {
  const probe = spawnSync(isWindows ? "where" : "which", [bin], {
    stdio: "ignore",
    shell: false,
  });
  return probe.status === 0;
}

/** Roda um comando herdando stdio; devolve o exit code (ou null se o spawn falhou). */
function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: isWindows });
  return r.status;
}

const results = [];
function record(name, status) {
  results.push({ name, status });
}

function header(title) {
  console.log(`\n${"─".repeat(64)}\n▶ ${title}\n${"─".repeat(64)}`);
}

// 1) SCA — dependências de produção. Falha só em CRÍTICO/ALTO.
header("pnpm audit --prod (SCA de dependências)");
{
  const high = spawnSync("pnpm", ["audit", "--prod", "--audit-level", "high"], {
    stdio: "inherit",
    shell: isWindows,
  });
  const critical = high.status !== 0;
  record("pnpm audit (high+)", critical ? "FAIL" : "OK");
  // Relatório informativo dos moderados (não altera o portão).
  header("pnpm audit --prod (inclui moderados — informativo)");
  spawnSync("pnpm", ["audit", "--prod"], { stdio: "inherit", shell: isWindows });
}

// 2) Segredos no histórico do git.
header("gitleaks (segredos no histórico git)");
if (hasTool("gitleaks")) {
  const code = run("gitleaks", ["detect", "--no-banner", "--redact"]);
  record("gitleaks", code === 0 ? "OK" : "FAIL");
} else {
  console.log(
    "PULADO — gitleaks não instalado.\n" +
      "  Instale: https://github.com/gitleaks/gitleaks/releases\n" +
      "  ou:      docker run --rm -v \"$PWD:/repo\" zricethezav/gitleaks:latest detect --source=/repo --redact",
  );
  record("gitleaks", "SKIP");
}

// 3) OSV — vulns em toda a árvore (dev incluso), complementa o pnpm audit.
header("osv-scanner (vulnerabilidades OSV no lockfile)");
if (hasTool("osv-scanner")) {
  // Sai != 0 quando encontra vulns; aqui é informativo (o portão é o audit).
  run("osv-scanner", ["--lockfile", "pnpm-lock.yaml"]);
  record("osv-scanner", "RAN");
} else {
  console.log(
    "PULADO — osv-scanner não instalado.\n" +
      "  Instale: https://google.github.io/osv-scanner/installation/\n" +
      "  ou:      docker run --rm -v \"$PWD:/src\" ghcr.io/google/osv-scanner:latest --lockfile=/src/pnpm-lock.yaml",
  );
  record("osv-scanner", "SKIP");
}

// ── Resumo ──────────────────────────────────────────────────────────────────
header("Resumo");
for (const { name, status } of results) {
  const mark = status === "FAIL" ? "✖" : status === "SKIP" ? "○" : "✔";
  console.log(`  ${mark} ${name.padEnd(22)} ${status}`);
}

const failed = results.some((r) => r.status === "FAIL");
if (failed) {
  console.log("\n✖ Varredura falhou: há achado CRÍTICO/ALTO. Ver acima.");
  process.exit(1);
}
console.log("\n✔ Sem achados críticos/altos. (Scanners ausentes foram pulados.)");
