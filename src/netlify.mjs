/**
 * Netlify Edge Functions (spec 009). I netlify/edge-functions/getseeneverywhere.js:
 *
 *   export { default } from "getseeneverywhere/netlify";
 *   export const config = { path: "/*", excludedPath: [...] };   // se README
 *
 * Netlify ger svaret från sajten, så ett 404 blir [annan] redan här, och
 * statuskoden och svarstiden följer med agenternas rader (spec 025).
 */
import { arUtmaning, skicka, svaraUtmaning } from "./karna.mjs";

const nyckel = () => globalThis.Netlify?.env?.get?.("GSE_NYCKEL") ?? globalThis.process?.env?.GSE_NYCKEL;

export default async function getseeneverywhere(request, context) {
  if (arUtmaning(request)) {
    try {
      return await svaraUtmaning(request, nyckel());
    } catch {
      return undefined;
    }
  }
  const start = Date.now();
  const svar = await context.next();
  try {
    const ms = Date.now() - start;
    skicka(request, nyckel(), (p) => context?.waitUntil?.(p), { status: svar.status, ms, plattform: "netlify" });
  } catch {
    // Sidan ska alltid fungera, även om räkningen inte gör det.
  }
  return svar;
}
