#!/usr/bin/env node
/**
 * npx getseeneverywhere (spec 009).
 *
 *   npx getseeneverywhere                     installerar i sajtens repo
 *   npx getseeneverywhere registrera <domän>  efter deployen: registrerar sajten
 *                                             och skriver ut dashboardlänken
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

export const TJANST = "https://getseeneverywhere.pages.dev";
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
  throw new Error(`Okänd plattform: ${plattform}`);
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

/** Registrerar sajten hos tjänsten. Tjänsten ringer tillbaka till sajtens utmaning. */
export async function registrera(doman, nyckel, fetchFn = fetch) {
  const svar = await fetchFn(`${TJANST}/api/registrera`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ doman, nyckel, installation: "middleware" }),
  });
  const data = await svar.json().catch(() => ({}));
  if (!svar.ok) throw new Error(data.fel ?? `Tjänsten svarade ${svar.status}.`);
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
      return `Sajten svarade ${s}: Netlifys inloggningsskydd stänger ute alla som inte är inloggade i ditt Netlify-team, också tjänsten. ` +
        "Ställ om skyddet för produktion: Project configuration → Access & security → Visitor access, välj att bara skydda förhandsdeployer. Kör sedan registrera igen.";
    }
    if (vercel) {
      return `Sajten svarade ${s}: Vercels inloggningsskydd (Vercel Authentication) stänger ute tjänsten. ` +
        "Slå av skyddet för produktionsadressen under Settings → Deployment Protection, och kör sedan registrera igen.";
    }
    return `Sajten svarade ${s} på ${doman}/.well-known/getseeneverywhere. Är sajten lösenordsskyddad eller bakom en inloggning? Tjänsten måste kunna nå den adressen.`;
  }
  if (s === 503 && /GSE_NYCKEL/.test(text)) {
    return "Sajten saknar GSE_NYCKEL. Lägg in miljövariabeln hos webbhotellet med värdet i .env.local, deploya om och kör sedan registrera igen.";
  }
  if (s === 404) {
    return `Sajten svarade 404 på ${doman}/.well-known/getseeneverywhere. Är sajten deployad med middlewaret?`;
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

/** Sätter nyckeln hos webbhotellet med dess CLI, om det är inloggat. */
function sattHosWebbhotellet(plattform, nyckel) {
  if (plattform !== "netlify" && kor("vercel", ["whoami"]) !== null) {
    return kor("vercel", ["env", "add", "GSE_NYCKEL", "production"], { input: nyckel }) !== null;
  }
  if (plattform === "netlify" && kor("netlify", ["status"]) !== null) {
    return kor("netlify", ["env:set", "GSE_NYCKEL", nyckel, "--secret"]) !== null;
  }
  return false;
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

async function installera(katalog) {
  const plattform = process.argv.includes("--plattform")
    ? process.argv[process.argv.indexOf("--plattform") + 1]
    : hittaPlattform(katalog);
  if (!plattform) {
    console.error("Hittade varken Next.js, Vercel eller Netlify här. Kör i sajtens repo, eller ange --plattform next|vercel|netlify.");
    process.exit(1);
  }
  console.log(`Plattform: ${plattform}`);

  if (!installeraPaketet(katalog)) console.log(`Lägg till paketet själv: npm install ${PAKET}`);

  const { fil, innehall } = planera(katalog, plattform);
  const sokvag = join(katalog, fil);
  if (!existsSync(sokvag)) {
    mkdirSync(dirname(sokvag), { recursive: true });
    writeFileSync(sokvag, innehall, { flag: "wx" });
    console.log(`Skrev ${fil}.`);
  } else if (readFileSync(sokvag, "utf8").includes(PAKET)) {
    console.log(`${fil} har redan ${PAKET}.`);
  } else {
    console.log(`${fil} finns redan och ändras inte. Lägg in det här själv, eller be din kodagent göra det:\n\n${innehall}`);
  }

  const { nyckel, ny } = sparaNyckel(katalog);
  console.log(ny ? "Slumpade fram en sajtnyckel och skrev den i .env.local." : "Sajtnyckeln finns redan i .env.local.");
  if (!gitIgnorerarEnv(katalog)) console.log("Varning: .env.local står inte i .gitignore. Lägg till den, så att nyckeln inte checkas in.");

  if (sattHosWebbhotellet(plattform, nyckel)) {
    console.log("Satte GSE_NYCKEL hos webbhotellet.");
  } else {
    console.log(`\nEtt steg kvar för hand: lägg in miljövariabeln GSE_NYCKEL hos webbhotellet, med värdet i .env.local.`);
  }
  console.log(`\nDeploya sajten och kör sedan:\n\n  npx ${PAKET} registrera <din-domän>\n`);
}

async function huvud() {
  const katalog = process.cwd();
  const [kommando, doman] = process.argv.slice(2).filter((a, i, alla) => a !== "--plattform" && alla[i - 1] !== "--plattform");
  if (kommando === "registrera") {
    const nyckel = lasNyckel(katalog);
    if (!doman || !nyckel) {
      console.error(!doman ? `Ange domänen: npx ${PAKET} registrera exempel.se` : "Hittar ingen GSE_NYCKEL i miljön eller .env.local. Kör npx getseeneverywhere först.");
      process.exit(1);
    }
    const fel = await forkontroll(doman);
    if (fel) {
      console.error(`Registreringen gick inte. ${fel}`);
      process.exit(1);
    }
    try {
      const { dashboard } = await registrera(doman, nyckel);
      console.log(`Klart. Din dashboard (spara länken, den visas bara nu):\n\n  ${dashboard}\n`);
    } catch (e) {
      console.error(`Registreringen gick inte: ${e.message}`);
      process.exit(1);
    }
    return;
  }
  if (kommando && kommando !== "installera") {
    console.error(`Okänt kommando: ${kommando}. Använd npx ${PAKET} eller npx ${PAKET} registrera <domän>.`);
    process.exit(1);
  }
  await installera(katalog);
}

const startadSomKommando = () => {
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
};
if (startadSomKommando()) huvud();
