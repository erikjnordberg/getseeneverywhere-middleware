/**
 * Vercel Routing Middleware för sajter utan Next.js (spec 009). I
 * middleware.js i projektets rot:
 *
 *   export { default } from "getseeneverywhere/vercel";
 *   export const config = { matcher: [...] };   // se README
 *
 * Svaret säger åt Vercel att gå vidare, på samma sätt som next() i
 * @vercel/functions, så att paketet inte behöver några beroenden.
 */
import { arUtmaning, skicka, svaraUtmaning } from "./karna.mjs";

const nyckel = () => globalThis.process?.env?.GSE_NYCKEL;
const vidare = () => new Response(null, { headers: { "x-middleware-next": "1" } });

export default function middleware(request, context) {
  try {
    if (arUtmaning(request)) return svaraUtmaning(request, nyckel());
    skicka(request, nyckel(), (p) => context?.waitUntil?.(p), { plattform: "vercel" });
  } catch {
    // Sidan ska alltid fungera, även om räkningen inte gör det.
  }
  return vidare();
}
