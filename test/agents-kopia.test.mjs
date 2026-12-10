import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { RUBRIK } from "../kopiera-agents.mjs";

const kallaUrl = new URL("../../botlogg/agents.mjs", import.meta.url);

// Hoppas över i det publika repot, där botloggen inte finns.
test("src/agents.mjs är en oförändrad kopia av paket/botlogg/agents.mjs", { skip: !existsSync(kallaUrl) && "botloggen finns inte här" }, () => {
  const kalla = readFileSync(kallaUrl, "utf8");
  const kopia = readFileSync(new URL("../src/agents.mjs", import.meta.url), "utf8");
  assert.equal(kopia, RUBRIK + kalla, "Kör node paket/middleware/kopiera-agents.mjs");
});
