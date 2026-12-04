#!/usr/bin/env node
/**
 * Safe Cloudflare deploy for SitaRam Weddings:  npm run deploy
 *
 *   1. npm test                         — abort on any failing test
 *   2. npm run build                    — regenerate public/ (abort on errors)
 *   3. wrangler versions upload         — new version, NOT serving traffic yet
 *   4. smoke-test the version's preview URL (pages, health, Supabase)
 *   5. wrangler versions deploy         — switch 100 % of traffic (atomic,
 *                                         zero downtime: old isolates finish
 *                                         their requests, new ones get the new code)
 *   6. smoke-test production; on failure roll back to the previous version
 *
 * Options:  --skip-build   reuse the current public/ output
 *           --dry-run      stop after step 4 (nothing goes live)
 *
 * Manual rollback at any time:  npx wrangler rollback
 * Needs: `npx wrangler login` done once on this machine.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROD = process.env.SITE_URL || "https://sita.ramweddings.workers.dev";
const args = new Set(process.argv.slice(2));
const isWin = process.platform === "win32";

function run(cmd, cmdArgs, { capture = false } = {}) {
  console.log(`\n$ ${cmd} ${cmdArgs.join(" ")}`);
  // With shell:true (needed on Windows for npm/npx) arguments are joined by
  // spaces, so quote any argument that contains whitespace.
  if (isWin) cmdArgs = cmdArgs.map((a) => (/\s/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a));
  const res = spawnSync(cmd, cmdArgs, { cwd: ROOT, shell: isWin, encoding: "utf8", stdio: capture ? "pipe" : "inherit" });
  if (capture) process.stdout.write((res.stdout || "") + (res.stderr || ""));
  if (res.status !== 0) throw new Error(`${cmd} ${cmdArgs[0] || ""} failed (exit ${res.status})`);
  return (res.stdout || "") + (res.stderr || "");
}

const CHECKS = [
  { path: "/", expect: 200, contains: "SitaRam" },
  { path: "/create/", expect: 200 },
  { path: "/templates/ram-mandir/", expect: 200 },
  { path: "/templates/baraat/", expect: 200 },
  { path: "/sita-ram/", expect: 200 },
  { path: "/api/health?deep=1", expect: 200, contains: '"ok":true' },
  { path: "/preview/" + "0".repeat(64), expect: 410 },
];

async function smoke(base) {
  const failures = [];
  for (const c of CHECKS) {
    try {
      const res = await fetch(base + c.path, { redirect: "manual", signal: AbortSignal.timeout(20000) });
      const body = await res.text();
      const ok = res.status === c.expect && (!c.contains || body.includes(c.contains));
      console.log(`  ${ok ? "ok  " : "FAIL"} ${res.status} ${c.path}`);
      if (!ok) failures.push(`${c.path} -> ${res.status}`);
    } catch (e) {
      console.log(`  FAIL ${c.path} (${e.message})`);
      failures.push(`${c.path} -> ${e.message}`);
    }
  }
  return failures;
}

function currentVersionId() {
  const out = run("npx", ["--no-install", "wrangler", "deployments", "status"], { capture: true });
  const m = /\(100%\)\s+([0-9a-f-]{36})/.exec(out);
  return m ? m[1] : null;
}

async function main() {
  run("npm", ["test"]);
  if (!args.has("--skip-build")) run("npm", ["run", "build"]);

  const previous = currentVersionId();
  console.log(`\nCurrently live version: ${previous || "unknown"}`);

  const upload = run("npx", ["--no-install", "wrangler", "versions", "upload", "--message", `deploy ${new Date().toISOString()}`], { capture: true });
  const versionId = (/Worker Version ID:\s*([0-9a-f-]{36})/.exec(upload) || [])[1];
  const previewUrl = (/Version Preview URL:\s*(\S+)/.exec(upload) || [])[1];
  if (!versionId) throw new Error("Could not read the uploaded version id.");

  if (previewUrl) {
    console.log(`\nSmoke-testing preview ${previewUrl}`);
    const failures = await smoke(previewUrl.replace(/\/$/, ""));
    if (failures.length) throw new Error(`Preview checks failed — nothing was deployed:\n  ${failures.join("\n  ")}`);
  } else {
    console.log("\n(No preview URL — enable preview URLs on workers.dev to test before going live.)");
  }
  if (args.has("--dry-run")) {
    console.log(`\nDry run: version ${versionId} uploaded but NOT deployed.`);
    return;
  }

  run("npx", ["--no-install", "wrangler", "versions", "deploy", `${versionId}@100%`, "--yes", "--message", "npm run deploy"]);
  console.log(`\nSmoke-testing production ${PROD}`);
  const failures = await smoke(PROD);
  if (failures.length) {
    console.error(`\nProduction checks failed:\n  ${failures.join("\n  ")}`);
    if (previous) {
      console.error(`Rolling back to ${previous} …`);
      run("npx", ["--no-install", "wrangler", "versions", "deploy", `${previous}@100%`, "--yes", "--message", "auto-rollback"]);
    }
    process.exit(1);
  }
  console.log(`\nDeployed version ${versionId}. Previous version ${previous || "?"} is the rollback target (npx wrangler rollback).`);
}

main().catch((e) => {
  console.error("\nDeploy aborted: " + e.message);
  process.exit(1);
});
