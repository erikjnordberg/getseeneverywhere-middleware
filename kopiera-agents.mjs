// Kopierar agentlistan från paket/botlogg/agents.mjs till src/agents.mjs,
// eftersom npm-paketet inte kan nå filer utanför sin egen mapp. Körs vid
// varje ändring i listan och före publicering (prepack). Ett test i
// test/agents-kopia.test.mjs säger till om kopian har glidit isär.
import { readFileSync, writeFileSync } from "node:fs";

const kalla = new URL("../botlogg/agents.mjs", import.meta.url);
const mal = new URL("./src/agents.mjs", import.meta.url);
export const RUBRIK = "// Kopia av paket/botlogg/agents.mjs. Ändra där och kör node kopiera-agents.mjs.\n";

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(mal, RUBRIK + readFileSync(kalla, "utf8"));
  console.log("src/agents.mjs uppdaterad.");
}
