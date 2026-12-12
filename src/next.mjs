/**
 * Next.js (spec 009). I proxy.ts (Next.js 16) eller middleware.ts (äldre):
 *
 *   export { proxy } from "getseeneverywhere/next";
 *   export const config = { matcher: [...] };   // se README
 *
 * Next.js ser inte statuskoden här, så tjänsten avgör [annan] efter
 * sitemapen. Funktionen returnerar ingenting, så att förfrågan går vidare
 * oförändrad.
 */
import { arUtmaning, plattformFranMiljo, skicka, svaraUtmaning } from "./karna.mjs";

const nyckel = () => globalThis.process?.env?.GSE_NYCKEL;

export function proxy(request, event) {
  try {
    if (arUtmaning(request)) return svaraUtmaning(request, nyckel());
    skicka(request, nyckel(), (p) => event?.waitUntil?.(p), { plattform: plattformFranMiljo() });
  } catch {
    // Sidan ska alltid fungera, även om räkningen inte gör det.
  }
  return undefined;
}

export { proxy as middleware };
export default proxy;
