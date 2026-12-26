import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { KODAGENTER, forkontroll, gitIgnorerarEnv, handkommando, hittaCli, hittaPlattform, lasNyckel, planera, registrera, rensaDoman, sparaNyckel, tolkaArgument, vilkenKodagent } from "../cli.mjs";

const katalog = (filer = {}) => {
  const k = mkdtempSync(join(tmpdir(), "gse-"));
  for (const [namn, innehall] of Object.entries(filer)) {
    mkdirSync(join(k, namn, ".."), { recursive: true });
    writeFileSync(join(k, namn), typeof innehall === "string" ? innehall : JSON.stringify(innehall));
  }
  return k;
};

test("känner igen Next.js, Netlify och Vercel", () => {
  assert.equal(hittaPlattform(katalog({ "package.json": { dependencies: { next: "^16.1.0" } } })), "next");
  assert.equal(hittaPlattform(katalog({ "package.json": {}, "netlify.toml": "" })), "netlify");
  assert.equal(hittaPlattform(katalog({ "package.json": {}, "vercel.json": "{}" })), "vercel");
  assert.equal(hittaPlattform(katalog({ "package.json": {} })), null);
});

test("Next.js 16 får proxy.ts, äldre middleware.ts, och src/ används när appen ligger där", () => {
  const ny = planera(katalog({ "package.json": { dependencies: { next: "16.0.1" } }, "tsconfig.json": "{}" }), "next");
  assert.equal(ny.fil, "proxy.ts");
  assert.match(ny.innehall, /export \{ proxy \} from "getseeneverywhere\/next"/);
  const gammal = planera(katalog({ "package.json": { dependencies: { next: "15.3.0" } }, "src/app/page.js": "" }), "next");
  assert.equal(gammal.fil, join("src", "middleware.js"));
  assert.match(gammal.innehall, /export \{ middleware \}/);
});

test("matchern i den skrivna filen är ett giltigt mönster som släpper igenom sidor och utmaningen men inte bilder", async () => {
  const { innehall } = planera(katalog({ "package.json": { dependencies: { next: "16" } } }), "next");
  const k = katalog({ "proxy.mjs": innehall.replace(/^export \{.*$/m, "") });
  const { config } = await import(join(k, "proxy.mjs"));
  // Next.js gör om mönstret med path-to-regexp; (.*) och lookahead fungerar som i ett vanligt reguljärt uttryck.
  const re = new RegExp(`^${config.matcher[0]}$`);
  for (const vag of ["/", "/guider/valp", "/robots.txt", "/sitemap.xml", "/llms.txt", "/.well-known/getseeneverywhere"]) {
    assert.ok(re.test(vag), vag);
  }
  for (const vag of ["/_next/static/a.js", "/bild.png", "/api/x", "/stil.css"]) assert.ok(!re.test(vag), vag);
});

test("Netlify får en edge function under netlify/edge-functions", () => {
  const { fil, innehall } = planera(katalog({ "package.json": {} }), "netlify");
  assert.equal(fil, join("netlify", "edge-functions", "getseeneverywhere.js"));
  assert.match(innehall, /path: "\/\*"/);
  assert.match(innehall, /"\/\*\.png"/);
});

test("nyckeln skrivs en gång i .env.local och läses tillbaka", () => {
  const k = katalog({ ".env.local": "ANNAN=1" });
  const forsta = sparaNyckel(k);
  assert.equal(forsta.ny, true);
  assert.match(forsta.nyckel, /^[0-9a-f]{64}$/);
  const andra = sparaNyckel(k);
  assert.deepEqual(andra, { nyckel: forsta.nyckel, ny: false });
  assert.equal(readFileSync(join(k, ".env.local"), "utf8"), `ANNAN=1\nGSE_NYCKEL=${forsta.nyckel}\n`);
  assert.equal(lasNyckel(k, {}), forsta.nyckel);
  assert.equal(lasNyckel(k, { GSE_NYCKEL: "fran-miljon" }), "fran-miljon");
});

test("varnar när .env.local inte är undantagen i .gitignore", () => {
  assert.equal(gitIgnorerarEnv(katalog({ ".gitignore": "node_modules\n.env*.local\n" })), true);
  assert.equal(gitIgnorerarEnv(katalog({ ".gitignore": "node_modules\n" })), false);
});

test("registreringen skickar domän, nyckel och installation och ger tjänstens fel vidare", async () => {
  let kropp;
  const ok = await registrera("exempel.se", "n".repeat(64), async (url, init) => {
    assert.equal(url, "https://aibotlens.com/api/registrera");
    kropp = JSON.parse(init.body);
    return new Response(JSON.stringify({ doman: "exempel.se", dashboard: "https://x/sajt/#t" }));
  }, null);
  assert.deepEqual(kropp, { doman: "exempel.se", nyckel: "n".repeat(64), installation: "middleware" });
  assert.equal(ok.dashboard, "https://x/sajt/#t");
  await assert.rejects(
    registrera("exempel.se", "n".repeat(64), async () => new Response(JSON.stringify({ fel: "Sajten svarade fel på utmaningen." }), { status: 422 })),
    /svarade fel/
  );
});

test("registreringen skickar kodagentens namn när en kodagent kör kommandot (spec 017)", async () => {
  let kropp;
  await registrera("exempel.se", "n".repeat(64), async (url, init) => {
    kropp = JSON.parse(init.body);
    return new Response(JSON.stringify({ doman: "exempel.se", dashboard: "https://x/sajt/#t" }));
  }, "cursor");
  assert.equal(kropp.kodagent, "cursor");
});

test("vilkenKodagent känner igen agenterna på deras miljövariabler och inget annat", () => {
  assert.equal(vilkenKodagent({}), null);
  assert.equal(vilkenKodagent({ PATH: "/usr/bin", TERM: "xterm" }), null);
  assert.equal(vilkenKodagent({ CLAUDECODE: "1" }), "claude-code");
  assert.equal(vilkenKodagent({ AI_AGENT: "claude-code_2-1-346_agent", CLAUDECODE: "1" }), "claude-code");
  assert.equal(vilkenKodagent({ AI_AGENT: "github-copilot" }), "copilot");
  assert.equal(vilkenKodagent({ AI_AGENT: "något-nytt" }), "annan");
  assert.equal(vilkenKodagent({ AI_AGENT: "  " }), null);
  assert.equal(vilkenKodagent({ CURSOR_AGENT: "1" }), "cursor");
  assert.equal(vilkenKodagent({ CURSOR_TRACE_ID: "abc" }), "cursor");
  assert.equal(vilkenKodagent({ CODEX_SANDBOX: "seatbelt" }), "codex");
  assert.equal(vilkenKodagent({ GEMINI_CLI: "1" }), "gemini");
  assert.equal(vilkenKodagent({ COPILOT_AGENT_SESSION_ID: "x" }), "copilot");
  assert.equal(vilkenKodagent({ OPENCODE: "1" }), "opencode");
  assert.equal(vilkenKodagent({ OPENCODE: "0" }), null);
  for (const miljo of [{ CLAUDECODE: "1" }, { CURSOR_AGENT: "1" }, { CODEX_CI: "1" }, { GEMINI_CLI: "1" }, { COPILOT_CLI: "1" }, { ANTIGRAVITY_AGENT: "1" }, { AUGMENT_AGENT: "1" }, { REPL_ID: "x" }, { AI_AGENT: "x" }]) {
    assert.ok(KODAGENTER.includes(vilkenKodagent(miljo)), JSON.stringify(miljo));
  }
});

test("ett kommando som skriver direkt till terminalen räknas som lyckat", async () => {
  const { kor } = await import("../cli.mjs");
  assert.equal(kor("npm", ["install"], { stdio: "inherit" }, () => null), "");
  assert.equal(kor("vercel", ["whoami"], {}, () => "erik\n"), "erik\n");
  assert.equal(kor("npm", ["install"], {}, () => { throw new Error("misslyckades"); }), null);
});

test("webbhotellets CLI hittas globalt, annars via npx utan nedladdning", () => {
  assert.deepEqual(hittaCli("vercel", ["whoami"], () => "erik\n"), ["vercel"]);
  const anrop = [];
  const barNpx = (k, a) => (anrop.push([k, ...a]), k === "npx" ? "erik\n" : null);
  assert.deepEqual(hittaCli("vercel", ["whoami"], barNpx), ["npx", "--no-install", "vercel"]);
  assert.deepEqual(anrop[1], ["npx", "--no-install", "vercel", "whoami"]);
  assert.equal(hittaCli("vercel", ["whoami"], () => null), null);
});

test("handkommandot läser nyckeln ur .env.local och väljer webbhotell efter länken", () => {
  const vercel = handkommando(katalog({ "package.json": {}, ".vercel/project.json": "{}" }), "vercel");
  assert.match(vercel, /^grep '\^GSE_NYCKEL=' \.env\.local \| cut -d= -f2- \| npx vercel env add GSE_NYCKEL production$/);
  assert.match(handkommando(katalog({ "package.json": {}, "netlify.toml": "" }), "netlify"), /npx netlify env:set GSE_NYCKEL "\$\(grep .*" --secret --context production deploy-preview branch-deploy$/);
  assert.match(handkommando(katalog({ "package.json": {}, ".vercel/project.json": "{}" }), "next"), /npx vercel env add/);
  assert.equal(handkommando(katalog({ "package.json": {} }), "next"), null);
});

test("förkontrollen förklarar inloggningsskydd, saknad nyckel och 404, och släpper igenom resten", async () => {
  const svar = (status, text = "", huvud = {}) => async (url, init) => {
    assert.equal(url, "https://exempel.se/.well-known/getseeneverywhere?utmaning=forkontroll");
    assert.equal(init.redirect, "manual");
    return new Response(text, { status, headers: huvud });
  };
  assert.match(await forkontroll("exempel.se", svar(401, "<title>Login Redirect</title> app.netlify.com/edge-access", { server: "Netlify" })), /Netlify's password protection/);
  assert.match(await forkontroll("exempel.se", svar(401, "", { server: "Vercel" })), /Vercel Authentication/);
  assert.match(await forkontroll("exempel.se", svar(403)), /login/);
  assert.match(await forkontroll("exempel.se", svar(503, JSON.stringify({ fel: "GSE_NYCKEL is missing or the challenge is empty." }))), /missing GSE_NYCKEL/);
  assert.match(await forkontroll("exempel.se", svar(404)), /404/);
  assert.equal(await forkontroll("exempel.se", svar(200, JSON.stringify({ svar: "a".repeat(64) }))), null);
  assert.equal(await forkontroll("exempel.se", async () => { throw new Error("nät"); }), null);
});

test("register och --platform är namnen, och de svenska fungerar fortfarande (spec 110)", () => {
  for (const kommando of ["register", "registrera"]) {
    assert.deepEqual(tolkaArgument([kommando, "exempel.se"]), { kommando: "register", doman: "exempel.se", plattform: undefined });
  }
  for (const val of ["--platform", "--plattform"]) {
    assert.deepEqual(tolkaArgument([val, "vercel"]), { kommando: undefined, doman: undefined, plattform: "vercel" });
    assert.deepEqual(tolkaArgument([val, "vercel", "register", "exempel.se"]), { kommando: "register", doman: "exempel.se", plattform: "vercel" });
  }
  assert.deepEqual(tolkaArgument([]), { kommando: undefined, doman: undefined, plattform: undefined });
});

test("kommandot tar emot båda namnen när det körs på riktigt, och hjälpen visar det engelska", () => {
  const cli = fileURLToPath(new URL("../cli.mjs", import.meta.url));
  const korCli = (...argument) => spawnSync(process.execPath, [cli, ...argument], { cwd: katalog(), encoding: "utf8" });
  for (const kommando of ["register", "registrera"]) {
    const svar = korCli(kommando);
    assert.equal(svar.status, 1);
    assert.match(svar.stderr, /Give the domain: npx getseeneverywhere register example\.com/);
  }
  assert.match(korCli("hittepa").stderr, /Unknown command: hittepa.*register <domain>/);
});

test("hela adressen går lika bra som domänen", () => {
  for (const a of ["exempel.se", "https://exempel.se", "https://exempel.se/", "HTTP://Exempel.se/sida?a=1", "exempel.se/"]) {
    assert.equal(rensaDoman(a), "exempel.se", a);
    assert.equal(tolkaArgument(["register", a]).doman, "exempel.se", a);
  }
  assert.equal(rensaDoman(undefined), undefined);
  assert.equal(rensaDoman("inte en adress"), "inte en adress");
});

test("--help, -h och help visar kommandona och installerar inget", () => {
  const cli = fileURLToPath(new URL("../cli.mjs", import.meta.url));
  for (const argument of [["--help"], ["-h"], ["help"], ["register", "--help"], ["registrera", "-h"]]) {
    const r = spawnSync(process.execPath, [cli, ...argument], { cwd: katalog(), encoding: "utf8" });
    assert.equal(r.status, 0, argument.join(" "));
    assert.match(r.stdout, /npx getseeneverywhere register <domain>/);
    assert.equal(r.stderr, "");
  }
});
