/**
 * Kärnan i middleware-paketet (spec 009), gemensam för alla plattformar.
 *
 * Två saker händer här:
 *
 * 1. Utmaningen. Tjänsten ringer /.well-known/getseeneverywhere?utmaning=...
 *    när sajten registreras, och sajten svarar med HMAC-SHA256 av utmaningen
 *    med sajtnyckeln. Det bevisar att den som registrerar styr sajten, utan
 *    att nyckeln syns.
 * 2. Raden. En förfrågan som kan vara en agent eller ett klick från en
 *    AI-tjänst skickas till tjänsten, med samma regler och fält som
 *    botloggen i paket/botlogg/ och WordPress-pluginet. Ingen cookie skickas,
 *    och IP-adressen bara för besök som säger sig vara en verifierbar
 *    AI-bot (spec 022), från huvuden som plattformen själv sätter.
 *
 * Inget här får påverka sajtens svar: allt fel fångas, och raden skickas i
 * bakgrunden med plattformens waitUntil.
 */

import { ANNAN_SOKVAG, VERIFIERBARA, radTillTjansten, skickaTillTjansten, vadRaknas } from "./agents.mjs";

export const UTMANINGSVAG = "/.well-known/getseeneverywhere";

/** Filer som aldrig räknas: bilder, skript, typsnitt och liknande. */
const FILER = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|css|js|mjs|cjs|map|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|zip|gz|json|wasm|webmanifest)$/i;

/** Alla sökvägar räknas som kända här; tjänsten avgör [annan] efter sitemapen. */
const ALLA = { has: () => true };

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function hmac(nyckel, meddelande) {
  const kod = (s) => new TextEncoder().encode(s);
  const k = await crypto.subtle.importKey("raw", kod(nyckel), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, kod(meddelande)));
}

/** Om förfrågan är tjänstens utmaning. Ren och synkron, så att den är billig. */
export function arUtmaning(request) {
  try {
    return new URL(request.url).pathname === UTMANINGSVAG;
  } catch {
    return false;
  }
}

/** Svaret på utmaningen. Utan nyckel finns inget att svara med. */
export async function svaraUtmaning(request, nyckel) {
  const huvud = { "content-type": "application/json", "cache-control": "no-store" };
  const utmaning = new URL(request.url).searchParams.get("utmaning");
  if (!nyckel || !utmaning || utmaning.length > 200) {
    return new Response(JSON.stringify({ fel: "GSE_NYCKEL is missing or the challenge is empty." }), { status: 503, headers: huvud });
  }
  return new Response(JSON.stringify({ svar: await hmac(nyckel, utmaning) }), { status: 200, headers: huvud });
}

/** Agenterna vars 404-adresser skickas: de som hämtar åt användare, AI-sök och Googlebot. */
const saknadSkickas = ({ agent, kategori }, ua) =>
  VERIFIERBARA.test(ua ?? "") && (kategori === "anvandare" || kategori === "ai-sok" || agent === "Googlebot");

/**
 * Raden till tjänsten, eller null om förfrågan inte räknas. Med status 404
 * blir sökvägen [annan], som i WordPress-pluginet. För agenter följer
 * statuskoden och svarstiden med när plattformen ser dem (spec 025).
 * Adressen till sidan som saknas skickas i saknad (spec 068), bara för
 * klick och för verifierbara agenter som inte är träningsbotar.
 */
export function radFor(request, { status = null, ms = null, plattform = null } = {}) {
  try {
    const sokvag = new URL(request.url).pathname;
    if (sokvag.startsWith("/_next/") || FILER.test(sokvag)) return null;
    const rakning = vadRaknas(request, ALLA);
    if (!rakning) return null;
    if (status === 404) rakning.sokvag = ANNAN_SOKVAG;
    const rad = radTillTjansten(request, rakning, plattform);
    if (rad && status === 404 && sokvag.length <= 200 && (rakning.tabell === "klick" || saknadSkickas(rakning, rad.ua))) rad.saknad = sokvag;
    if (rad && rakning.tabell === "agent") {
      if (Number.isInteger(status) && status >= 100 && status <= 599) rad.status = status;
      if (Number.isInteger(ms) && ms >= 0 && ms <= 120_000) rad.ms = ms;
    }
    return rad;
  } catch {
    return null;
  }
}

/**
 * Plattformen enligt miljön, inte enligt huvuden som besökaren kan skicka.
 * Vercel sätter VERCEL och Netlify NETLIFY eller globalen Netlify.
 */
export function plattformFranMiljo() {
  try {
    if (globalThis.process?.env?.VERCEL) return "vercel";
    if (globalThis.Netlify || globalThis.process?.env?.NETLIFY) return "netlify";
  } catch {
    // En miljö utan process.env är okänd.
  }
  return null;
}

/**
 * Skickar raden i bakgrunden. vanta är plattformens waitUntil; saknas den
 * skickas raden ändå, men utan löfte om att hinna fram.
 */
export function skicka(request, nyckel, vanta, { status = null, ms = null, plattform = null, fetchFn = fetch } = {}) {
  if (!nyckel) return;
  const rad = radFor(request, { status, ms, plattform });
  if (!rad) return;
  const jobb = skickaTillTjansten(nyckel, rad, fetchFn);
  try {
    vanta?.(jobb);
  } catch {
    // En trasig waitUntil får aldrig påverka sidan.
  }
}
