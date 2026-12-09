import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RUBRIK } from "../kopiera-agents.mjs";

test("src/agents.mjs är en oförändrad kopia av paket/botlogg/agents.mjs", () => {
  const kalla = readFileSync(new URL("../../botlogg/agents.mjs", import.meta.url), "utf8");
  const kopia = readFileSync(new URL("../src/agents.mjs", import.meta.url), "utf8");
  assert.equal(kopia, RUBRIK + kalla, "Kör node paket/middleware/kopiera-agents.mjs");
});
