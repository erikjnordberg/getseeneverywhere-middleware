#!/usr/bin/env node
/**
 * npx getseeneverywhere (spec 009).
 *
 *   npx getseeneverywhere                     installerar i sajtens repo
 *   npx getseeneverywhere register <domän>    efter deployen: registrerar sajten
 *                                             och skriver ut dashboardlänken
 *
 *   npx getseeneverywhere --help              visar kommandona
 *
 * De svenska namnen från före 0.1.10, registrera och --plattform, fungerar
 * fortfarande och får inte tas bort: de står i äldre guider (spec 110).
 *
 * Installationen känner igen plattformen, lägger in middlewaret, slumpar
 * fram sajtnyckeln och skriver den i .env.local. Är Vercels eller Netlifys
 * CLI inloggat sätts nyckeln där också; annars skrivs det enda steget som
 * behövs för hand ut. En fil som redan finns ändras aldrig: då skrivs de
 * rader som ska läggas till ut i stället.
 */

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

export const TJANST = "https://aibotlens.com";
export const PAKET = "getseeneverywhere";
const NYCKEL_RAD = /^GSE_NYCKEL=([A-Za-z0-9_-]{32,128})\s*$/m;

const FILANDELSER = "png|jpe?g|gif|svg|webp|avif|ico|css|js|map|woff2?|ttf|otf|eot|mp4|webm|json";
export const MATCHER = `/((?!_next/|api/|.*\\\\.(?:${FILANDELSER})$).*)`;

const lasJson = (fil) => {
  try {
    return JSON.parse(readFileSync(fil, "utf8"));
  } catch {
    return null;
  }
};

/** next, vercel eller netlify, eller null om plattformen inte går att se. */
export function hittaPlattform(katalog) {
  const pkg = lasJson(join(katalog, "package.json"));
  const beroenden = { ...pkg?.dependencies, ...pkg?.devDependencies };
  if (beroenden.next) return "next";
  if (existsSync(join(katalog, "netlify.toml")) || existsSync(join(katalog, ".netlify"))) return "netlify";
  if (existsSync(join(katalog, "vercel.json")) || existsSync(join(katalog, ".vercel"))) return "vercel";
  return null;
}

/** Next.js-versionens huvudnummer ur package.json, eller null. */
export function nextVersion(katalog) {
  const pkg = lasJson(join(katalog, "package.json"));
  const v = pkg?.dependencies?.next ?? pkg?.devDependencies?.next;
  const m = /(\d+)/.exec(String(v ?? ""));
  return m ? Number(m[1]) : null;
}

/** Var filen ska ligga, och vad den ska innehålla. */
export function planera(katalog, plattform) {
  const ts = existsSync(join(katalog, "tsconfig.json"));
  const andelse = ts ? "ts" : "js";
  if (plattform === "next") {
    const proxy = (nextVersion(katalog) ?? 16) >= 16;
    const namn = proxy ? "proxy" : "middleware";
    const iSrc = existsSync(join(katalog, "src", "app")) || existsSync(join(katalog, "src", "pages"));
    const fil = join(...(iSrc ? ["src"] : []), `${namn}.${andelse}`);
    const exportRad = proxy ? `export { proxy } from "${PAKET}/next";` : `export { middleware } from "${PAKET}/next";`;
    return { fil, innehall: `${exportRad}\n\nexport const config = {\n  matcher: ["${MATCHER}"],\n};\n` };
  }
  if (plattform === "vercel") {
    return {
      fil: `middleware.${andelse}`,
      innehall: `export { default } from "${PAKET}/vercel";\n\nexport const config = {\n  matcher: ["${MATCHER}"],\n};\n`,
    };
  }
  if (plattform === "netlify") {
    const uteslut = FILANDELSER.replace("jpe?g", "jpg|jpeg").replace("woff2?", "woff|woff2").split("|").map((a) => `"/*.${a}"`);
    return {
      fil: join("netlify", "edge-functions", `getseeneverywhere.${andelse}`),
      innehall: `export { default } from "${PAKET}/netlify";\n\nexport const config = {\n  path: "/*",\n  excludedPath: [${uteslut.join(", ")}],\n};\n`,
    };
  }
  throw new Error(`Unknown platform: ${plattform}`);
}

/** Sajtnyckeln ur miljön eller .env.local, eller null. */
export function lasNyckel(katalog, miljo = process.env) {
  if (miljo.GSE_NYCKEL) return miljo.GSE_NYCKEL;
  for (const namn of [".env.local", ".env"]) {
    const fil = join(katalog, namn);
    if (!existsSync(fil)) continue;
    const m = NYCKEL_RAD.exec(readFileSync(fil, "utf8"));
    if (m) return m[1];
  }
  return null;
}

export const nyNyckel = () => randomBytes(32).toString("hex");

/** Skriver nyckeln i .env.local om den inte redan finns där. Ger nyckeln. */
export function sparaNyckel(katalog) {
  const fil = join(katalog, ".env.local");
  const finns = existsSync(fil) ? NYCKEL_RAD.exec(readFileSync(fil, "utf8")) : null;
  if (finns) return { nyckel: finns[1], ny: false };
  const nyckel = nyNyckel();
  const fore = existsSync(fil) ? readFileSync(fil, "utf8") : "";
  appendFileSync(fil, `${fore && !fore.endsWith("\n") ? "\n" : ""}GSE_NYCKEL=${nyckel}\n`);
  return { nyckel, ny: true };
}

/** Om .env.local är undantagen i .gitignore, så att nyckeln inte checkas in. */
export function gitIgnorerarEnv(katalog) {
  const fil = join(katalog, ".gitignore");
  if (!existsSync(fil)) return false;
  return readFileSync(fil, "utf8")
    .split(/\r?\n/)
    .map((r) => r.trim())
    .some((r) => [".env.local", ".env*", ".env*.local", "*.local", ".env.*"].includes(r));
}

/**
 * Kodagenterna som tjänsten känner igen (spec 017), samma lista som
 * KODAGENTER i app/src/sajter.mjs. Miljövariablerna är de som agenterna själva
 * sätter i sin terminal, enligt Vercels paket @vercel/detect-agent 2.0.0.
 * AI_AGENT är en gemensam variabel som agenten fyller i med sitt namn.
 */
export const KODAGENTER = ["claude-code", "cursor", "codex", "gemini", "copilot", "opencode", "antigravity", "augment", "replit", "annan"];
const AI_AGENT_NAMN = { claude: "claude-code", "claude-code": "claude-code", cursor: "cursor", "cursor-cli": "cursor", codex: "codex", gemini: "gemini", "github-copilot": "copilot", "github-copilot-cli": "copilot", copilot: "copilot", opencode: "opencode", antigravity: "antigravity", "augment-cli": "augment", replit: "replit" };

/**
 * Vilken kodagent som kör kommandot, eller null. Bara namnet skickas till
 * tjänsten. CURSOR_TRACE_ID sätts i hela Cursors terminal, så en person som
 * kör kommandot själv i Cursor räknas också som cursor.
 */
export function vilkenKodagent(miljo = process.env) {
  // Claude Code sätter till exempel AI_AGENT=claude-code_2-1-346_agent: namnet står före första _.
  const ai = (miljo.AI_AGENT ?? "").trim().toLowerCase().split("_")[0];
  if (ai) return AI_AGENT_NAMN[ai] ?? "annan";
  if (miljo.CLAUDECODE || miljo.CLAUDE_CODE) return "claude-code";
  if (miljo.CURSOR_AGENT || miljo.CURSOR_TRACE_ID || miljo.CURSOR_EXTENSION_HOST_ROLE === "agent-exec") return "cursor";
  if (miljo.CODEX_SANDBOX || miljo.CODEX_CI || miljo.CODEX_THREAD_ID) return "codex";
  if (miljo.GEMINI_CLI) return "gemini";
  if (miljo.COPILOT_CLI || miljo.COPILOT_AGENT_SESSION_ID) return "copilot";
  if (miljo.OPENCODE === "1" || miljo.OPENCODE_CLIENT) return "opencode";
  if (miljo.ANTIGRAVITY_AGENT) return "antigravity";
  if (miljo.AUGMENT_AGENT) return "augment";
  if (miljo.REPL_ID) return "replit";
  return null;
}

/** Registrerar sajten hos tjänsten. Tjänsten ringer tillbaka till sajtens utmaning. */
export async function registrera(doman, nyckel, fetchFn = fetch, kodagent = vilkenKodagent()) {
  const svar = await fetchFn(`${TJANST}/api/registrera`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ doman, nyckel, installation: "middleware", ...(kodagent ? { kodagent } : {}) }),
  });
  const data = await svar.json().catch(() => ({}));
  if (!svar.ok) throw new Error(data.fel ?? `The service returned ${svar.status}.`);
  return data;
}

/**
 * Prövar sajtens utmaning innan registreringen, så att ett vanligt fel kan
 * förklaras i stället för att tjänsten bara säger att sajten svarade fel.
 * Ger en förklaring, eller null när inget fel syntes (då får tjänsten avgöra).
 * Nya sajter på Netlify ärver ofta teamets inloggningsskydd och svarar 401
 * för alla (provet på Netlify 2026-12-10).
 */
export async function forkontroll(doman, fetchFn = fetch) {
  let svar;
  let text = "";
  try {
    svar = await fetchFn(`https://${doman}/.well-known/getseeneverywhere?utmaning=forkontroll`, { redirect: "manual" });
    text = await svar.text().catch(() => "");
  } catch {
    return null;
  }
  const s = svar.status;
  if (s === 401 || s === 403 || (s >= 300 && s < 400)) {
    const plats = svar.headers.get("location") ?? "";
    const netlify = /netlify/i.test(`${svar.headers.get("server") ?? ""} ${plats} ${text}`);
    const vercel = /vercel/i.test(`${svar.headers.get("server") ?? ""} ${plats}`);
    if (netlify) {
      return `The site returned ${s}: Netlify's password protection blocks everyone who isn't logged in to your Netlify team, including the service. ` +
        "Change the protection for production under Project configuration → Access & security → Visitor access and choose to protect preview deploys only. Then run register again.";
    }
    if (vercel) {
      return `The site returned ${s}: Vercel Authentication blocks the service. ` +
        "Turn off protection for the production URL under Settings → Deployment Protection, then run register again.";
    }
    return `The site returned ${s} for ${doman}/.well-known/getseeneverywhere. Is the site password protected or behind a login? The service needs to reach that URL.`;
  }
  if (s === 503 && /GSE_NYCKEL/.test(text)) {
    return "The site is missing GSE_NYCKEL. Add the environment variable on your host with the value from .env.local, redeploy, then run register again.";
  }
  if (s === 404) {
    return `The site returned 404 for ${doman}/.well-known/getseeneverywhere. Is the site deployed with the middleware?`;
  }
  return null;
}

/**
 * Kör ett kommando. Ger utskriften, eller "" när den gick direkt till
 * terminalen (stdio: "inherit"), och null bara om kommandot misslyckades.
 */
export const kor = (kommando, argument, alternativ = {}, exec = execFileSync) => {
  try {
    return exec(kommando, argument, { stdio: ["pipe", "pipe", "ignore"], encoding: "utf8", timeout: 120000, ...alternativ }) ?? "";
  } catch {
    return null;
  }
};

/**
 * Webbhotellets CLI: det globala kommandot, annars ett som npx redan har
 * (i projektet eller i npx-cachen). Många kör CLI:t bara med npx, och då
 * finns inget globalt kommando (provet på Vercel 2026-12-10).
 */
export function hittaCli(namn, prova, korFn = kor) {
  if (korFn(namn, prova) !== null) return [namn];
  if (korFn("npx", ["--no-install", namn, ...prova]) !== null) return ["npx", "--no-install", namn];
  return null;
}

/** Sätter nyckeln hos webbhotellet med dess CLI, om det är inloggat. */
function sattHosWebbhotellet(katalog, plattform, nyckel) {
  const baraNetlify = plattform === "next" && existsSync(join(katalog, ".netlify")) && !existsSync(join(katalog, ".vercel"));
  if (plattform !== "netlify" && !baraNetlify) {
    const cli = hittaCli("vercel", ["whoami"]);
    if (cli) return kor(cli[0], [...cli.slice(1), "env", "add", "GSE_NYCKEL", "production"], { input: nyckel }) !== null;
  }
  if (plattform !== "vercel") {
    const cli = hittaCli("netlify", ["status"]);
    if (cli) return kor(cli[0], [...cli.slice(1), "env:set", "GSE_NYCKEL", nyckel, ...NETLIFY_HEMLIG]) !== null;
  }
  return false;
}

/** Netlify kräver en kontext utan development för hemliga variabler (provet 2026-12-10). */
export const NETLIFY_HEMLIG = ["--secret", "--context", "production", "deploy-preview", "branch-deploy"];

/**
 * Kommandot som lägger nyckeln hos webbhotellet för hand, utan att nyckeln
 * syns i terminalen eller hamnar i skalets historik. Null när webbhotellet
 * inte går att se.
 */
export function handkommando(katalog, plattform) {
  const varde = "grep '^GSE_NYCKEL=' .env.local | cut -d= -f2-";
  const vercel = plattform === "vercel" || existsSync(join(katalog, ".vercel")) || existsSync(join(katalog, "vercel.json"));
  const netlify = plattform === "netlify" || existsSync(join(katalog, ".netlify")) || existsSync(join(katalog, "netlify.toml"));
  if (vercel) return `${varde} | npx vercel env add GSE_NYCKEL production`;
  if (netlify) return `npx netlify env:set GSE_NYCKEL "$(${varde})" ${NETLIFY_HEMLIG.join(" ")}`;
  return null;
}

function installeraPaketet(katalog) {
  const pkg = lasJson(join(katalog, "package.json"));
  if (pkg?.dependencies?.[PAKET]) return true;
  const [kommando, argument] = existsSync(join(katalog, "pnpm-lock.yaml"))
    ? ["pnpm", ["add", PAKET]]
    : existsSync(join(katalog, "yarn.lock"))
      ? ["yarn", ["add", PAKET]]
      : ["npm", ["install", PAKET]];
  return kor(kommando, argument, { cwd: katalog, stdio: "inherit" }) !== null;
}

/** Hjälpen, som --help, -h och help skriver ut. */
export const HJALP = `Usage:

  npx ${PAKET}                       install in your site's repo
  npx ${PAKET} register <domain>     after deploying: register the site and get the dashboard link
  npx ${PAKET} --help                show this help

Options:

  --platform next|vercel|netlify             pick the platform yourself

Guide: ${TJANST}/developers/`;

/** Domänen ur det användaren skrev: https://example.com/sida blir example.com. */
export function rensaDoman(inmatning) {
  if (!inmatning) return inmatning;
  try {
    return new URL(/^https?:\/\//i.test(inmatning) ? inmatning : `https://${inmatning}`).host || inmatning;
  } catch {
    return inmatning;
  }
}

const PLATTFORMSVAL = ["--platform", "--plattform"];

/** Kommandot, domänen och den valda plattformen ur argumenten. Svenska namn översätts (spec 110). */
export function tolkaArgument(argument) {
  const plats = argument.findIndex((a) => PLATTFORMSVAL.includes(a));
  const [kommando, doman] = argument.filter((_, i) => plats === -1 || (i !== plats && i !== plats + 1));
  return {
    kommando: argument.some((a) => a === "--help" || a === "-h") ? "help" : kommando === "registrera" ? "register" : kommando,
    doman: rensaDoman(doman),
    plattform: plats === -1 ? undefined : argument[plats + 1],
  };
}

async function installera(katalog, vald) {
  const plattform = vald ?? hittaPlattform(katalog);
  if (!plattform) {
    console.error(
      "Found no Next.js, Vercel or Netlify project here. Run this in your site's repo, or pass --platform next|vercel|netlify.\n" +
        "A static site on Vercel is only detected once it is linked (npx vercel link) or has a vercel.json.",
    );
    process.exit(1);
  }
  console.log(`Platform: ${plattform}`);

  if (!installeraPaketet(katalog)) console.log(`Add the package yourself: npm install ${PAKET}`);

  const { fil, innehall } = planera(katalog, plattform);
  const sokvag = join(katalog, fil);
  if (!existsSync(sokvag)) {
    mkdirSync(dirname(sokvag), { recursive: true });
    writeFileSync(sokvag, innehall, { flag: "wx" });
    console.log(`Wrote ${fil}.`);
  } else if (readFileSync(sokvag, "utf8").includes(PAKET)) {
    console.log(`${fil} already uses ${PAKET}.`);
  } else {
    console.log(`${fil} already exists and was not changed. Add this yourself, or ask your coding agent to:\n\n${innehall}`);
  }

  const { nyckel, ny } = sparaNyckel(katalog);
  console.log(ny ? "Generated a site key and wrote it to .env.local." : "The site key is already in .env.local.");
  if (!gitIgnorerarEnv(katalog)) console.log("Warning: .env.local is not in .gitignore. Add it so the key isn't committed.");

  if (sattHosWebbhotellet(katalog, plattform, nyckel)) {
    console.log("Set GSE_NYCKEL on your host.");
  } else {
    const hand = handkommando(katalog, plattform);
    console.log(
      hand
        ? `\nOne manual step left: add the key on your host, then redeploy. Run this in this folder:\n\n  ${hand}\n`
        : `\nOne manual step left: add the environment variable GSE_NYCKEL on your host, with the value from .env.local.`,
    );
  }
  console.log(`\nDeploy the site, then run:\n\n  npx ${PAKET} register <your-domain>\n`);
}

async function huvud() {
  const katalog = process.cwd();
  const { kommando, doman, plattform } = tolkaArgument(process.argv.slice(2));
  if (kommando === "help") {
    console.log(HJALP);
    return;
  }
  if (kommando === "register") {
    const nyckel = lasNyckel(katalog);
    if (!doman || !nyckel) {
      console.error(!doman ? `Give the domain: npx ${PAKET} register example.com` : "No GSE_NYCKEL found in the environment or .env.local. Run npx getseeneverywhere first.");
      process.exit(1);
    }
    const fel = await forkontroll(doman);
    if (fel) {
      console.error(`Registration failed. ${fel}`);
      process.exit(1);
    }
    try {
      const { dashboard } = await registrera(doman, nyckel);
      console.log(
        `Done. Your dashboard (save the link, it is only shown now):\n\n  ${dashboard}\n\n` +
          "Open it once and your browser will remember it. From the dashboard you can also\n" +
          "create a weekly feed for your feed reader.\n"
      );
    } catch (e) {
      console.error(`Registration failed: ${e.message}`);
      process.exit(1);
    }
    return;
  }
  if (kommando && kommando !== "installera") {
    console.error(`Unknown command: ${kommando}. Use npx ${PAKET} or npx ${PAKET} register <domain>.`);
    process.exit(1);
  }
  await installera(katalog, plattform);
}

const startadSomKommando = () => {
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
};
if (startadSomKommando()) huvud();
