import { test } from "node:test";
import assert from "node:assert/strict";
import { UTMANINGSVAG, hmac, radFor, skicka } from "../src/karna.mjs";
import { proxy } from "../src/next.mjs";
import vercel from "../src/vercel.mjs";
import netlify from "../src/netlify.mjs";
import { KONTROLL_HEADER, TJANST_RAD, radTillTjansten, vadRaknas } from "../src/agents.mjs";

const NYCKEL = "c".repeat(64);
const GPTBOT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)";
const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const req = (vag, huvud = {}) => new Request(`https://exempel.se${vag}`, { headers: huvud });

/** Fångar anropen till tjänsten i stället för att gå ut på nätet. */
function medFalskFetch(fn) {
  return async () => {
    const original = globalThis.fetch;
    const anrop = [];
    globalThis.fetch = async (url, init) => {
      anrop.push({ url, init });
      return new Response(null, { status: 204 });
    };
    const forr = process.env.GSE_NYCKEL;
    process.env.GSE_NYCKEL = NYCKEL;
    try {
      await fn(anrop);
    } finally {
      globalThis.fetch = original;
      if (forr === undefined) delete process.env.GSE_NYCKEL;
      else process.env.GSE_NYCKEL = forr;
    }
  };
}

const vantande = () => {
  const lista = [];
  return { lista, waitUntil: (p) => lista.push(p) };
};

test("raden är densamma som botloggens", () => {
  const r = req("/guider/valp?utm_source=x", { "user-agent": GPTBOT });
  const botlogg = radTillTjansten(r, vadRaknas(r, { has: () => true }));
  assert.deepEqual(radFor(r), botlogg);
  assert.equal(radFor(r).sokvag, "/guider/valp");
});

test("vanliga besök, bilder, Next.js-filer och kontrollens hämtningar räknas inte", () => {
  assert.equal(radFor(req("/", { "user-agent": CHROME })), null);
  assert.equal(radFor(req("/bild.png", { "user-agent": GPTBOT })), null);
  assert.equal(radFor(req("/_next/static/chunk.js", { "user-agent": GPTBOT })), null);
  assert.equal(radFor(req("/", { "user-agent": GPTBOT, [KONTROLL_HEADER]: "1" })), null);
});

test("klick från ChatGPT räknas, med bara refererns domän", () => {
  const rad = radFor(req("/sida", { "user-agent": CHROME, referer: "https://chatgpt.com/c/hemlig", "sec-fetch-dest": "document" }));
  assert.equal(rad.referer, "chatgpt.com");
});

test("404 blir [annan] när statuskoden är känd", () => {
  assert.equal(radFor(req("/wp-config.php", { "user-agent": GPTBOT }), { status: 404 }).sokvag, "[annan]");
});

test("404: adressen skickas i saknad, bara för klick och verifierbara agenter utom träningsbotar (spec 068)", () => {
  const saknad = (ua, extra = {}, status = 404, vag = "/gammal/?namn=anna") => radFor(req(vag, { "user-agent": ua, ...extra }), { status }).saknad;
  assert.equal(saknad("ChatGPT-User/1.0"), "/gammal/");
  assert.equal(saknad("Googlebot/2.1"), "/gammal/");
  assert.equal(saknad(CHROME, { referer: "https://chatgpt.com/", "sec-fetch-dest": "document" }), "/gammal/");
  for (const ua of [GPTBOT, "Bytespider", "DuckAssistBot/1.0"]) assert.equal(saknad(ua), undefined, ua);
  assert.equal(saknad("ChatGPT-User/1.0", {}, 200), undefined);
  assert.equal(saknad("ChatGPT-User/1.0", {}, null), undefined, "Next.js och Vercel ser inte statusen");
  assert.equal(saknad("ChatGPT-User/1.0", {}, 404, `/${"a".repeat(200)}`), undefined);
});

test("utan nyckel skickas ingenting", () => {
  let skickat = false;
  skicka(req("/", { "user-agent": GPTBOT }), undefined, () => (skickat = true));
  assert.equal(skickat, false);
});

test("ett fel i waitUntil eller hos tjänsten påverkar inte sidan", async () => {
  assert.doesNotThrow(() =>
    skicka(req("/", { "user-agent": GPTBOT }), NYCKEL, () => {
      throw new Error("trasig");
    }, { fetchFn: async () => { throw new Error("nere"); } })
  );
});

test(
  "Next.js: skickar raden med waitUntil och låter förfrågan gå vidare",
  medFalskFetch(async (anrop) => {
    const v = vantande();
    const svar = proxy(req("/", { "user-agent": GPTBOT }), v);
    assert.equal(svar, undefined);
    await Promise.all(v.lista);
    assert.equal(anrop.length, 1);
    assert.equal(anrop[0].url, TJANST_RAD);
    assert.equal(anrop[0].init.headers.authorization, `Bearer ${NYCKEL}`);
    assert.equal(JSON.parse(anrop[0].init.body).sokvag, "/");
  })
);

test(
  "Next.js: svarar på utmaningen med HMAC av nyckeln",
  medFalskFetch(async (anrop) => {
    const svar = await proxy(req(`${UTMANINGSVAG}?utmaning=abc123`, { "user-agent": "getseeneverywhere" }), vantande());
    assert.equal(svar.status, 200);
    assert.deepEqual(await svar.json(), { svar: await hmac(NYCKEL, "abc123") });
    assert.equal(anrop.length, 0);
  })
);

test("utmaningen utan nyckel ger 503, inte ett påhittat svar", async () => {
  const forr = process.env.GSE_NYCKEL;
  delete process.env.GSE_NYCKEL;
  try {
    const svar = await proxy(req(`${UTMANINGSVAG}?utmaning=abc`), vantande());
    assert.equal(svar.status, 503);
  } finally {
    if (forr !== undefined) process.env.GSE_NYCKEL = forr;
  }
});

test(
  "Vercel: säger åt Vercel att gå vidare och skickar raden",
  medFalskFetch(async (anrop) => {
    const v = vantande();
    const svar = vercel(req("/", { "user-agent": GPTBOT }), v);
    assert.equal(svar.headers.get("x-middleware-next"), "1");
    await Promise.all(v.lista);
    assert.equal(anrop.length, 1);
  })
);

test(
  "Netlify: lämnar svaret oförändrat och gör 404 till [annan]",
  medFalskFetch(async (anrop) => {
    const sidan = new Response("<h1>Saknas</h1>", { status: 404, headers: { "x-egen": "ja" } });
    const v = vantande();
    const svar = await netlify(req("/finns-inte", { "user-agent": GPTBOT }), { next: async () => sidan, waitUntil: v.waitUntil });
    assert.equal(svar, sidan);
    await Promise.all(v.lista);
    assert.equal(JSON.parse(anrop[0].init.body).sokvag, "[annan]");
  })
);

test(
  "Netlify: tjänsten nere ändrar inte svaret",
  medFalskFetch(async () => {
    globalThis.fetch = async () => {
      throw new Error("nere");
    };
    const sidan = new Response("ok");
    const v = vantande();
    const svar = await netlify(req("/", { "user-agent": GPTBOT }), { next: async () => sidan, waitUntil: v.waitUntil });
    assert.equal(svar, sidan);
    await Promise.all(v.lista);
  })
);

// --- Spec 022: IP-adressen för verifieringen ----------------------------------

test("IP-adressen skickas bara för verifierbara botar, och bara från plattformens egna huvuden", () => {
  const huvud = { "user-agent": GPTBOT, "x-real-ip": "20.171.207.10", "x-nf-client-connection-ip": "20.171.207.11", "cf-connecting-ip": "20.171.207.12", "x-forwarded-for": "1.1.1.1, 20.171.207.13" };
  assert.equal(radFor(req("/a/", huvud), { plattform: "vercel" }).ip, "20.171.207.10");
  assert.equal(radFor(req("/a/", huvud), { plattform: "netlify" }).ip, "20.171.207.11");
  const okand = radFor(req("/a/", huvud));
  assert.equal(okand.ip, undefined, "okänd plattform: inget ip");
  assert.equal(okand.ip_vidare, "1.1.1.1, 20.171.207.13");

  // Bytespider kan inte verifieras och skickar ingen adress.
  const bytespider = radFor(req("/a/", { ...huvud, "user-agent": "Bytespider" }), { plattform: "vercel" });
  assert.equal(bytespider.ip, undefined);
  assert.equal(bytespider.ip_vidare, undefined);
  // Ett klick från en människa skickar aldrig adressen.
  const klick = radFor(req("/a/?utm_source=chatgpt.com", { ...huvud, "user-agent": CHROME, "sec-fetch-dest": "document" }), { plattform: "vercel" });
  assert.equal(klick.ip, undefined);
  assert.equal(klick.ip_vidare, undefined);
});

test("Vercel- och Netlify-adaptrarna anger sin plattform", medFalskFetch(async (anrop) => {
  const v = vantande();
  vercel(req("/a/", { "user-agent": GPTBOT, "x-real-ip": "20.171.207.10" }), v);
  await Promise.all(v.lista);
  assert.equal(JSON.parse(anrop[0].init.body).ip, "20.171.207.10");

  const n = vantande();
  await netlify(req("/b/", { "user-agent": GPTBOT, "x-nf-client-connection-ip": "20.171.207.11" }), { next: async () => new Response("ok"), waitUntil: n.waitUntil });
  await Promise.all(n.lista);
  assert.equal(JSON.parse(anrop[1].init.body).ip, "20.171.207.11");
}));

// --- Spec 025: statuskod och svarstid -----------------------------------------

test("Netlify skickar statuskod och svarstid för agenter, inte för klick", medFalskFetch(async (anrop) => {
  const v = vantande();
  await netlify(req("/pris/", { "user-agent": GPTBOT }), { next: async () => new Response("fel", { status: 503 }), waitUntil: v.waitUntil });
  await Promise.all(v.lista);
  const rad = JSON.parse(anrop[0].init.body);
  assert.equal(rad.status, 503);
  assert.ok(Number.isInteger(rad.ms) && rad.ms >= 0);

  const k = vantande();
  await netlify(req("/a/?utm_source=chatgpt.com", { "user-agent": CHROME, "sec-fetch-dest": "document" }), { next: async () => new Response("ok"), waitUntil: k.waitUntil });
  await Promise.all(k.lista);
  const klick = JSON.parse(anrop[1].init.body);
  assert.equal(klick.status, undefined);
  assert.equal(klick.ms, undefined);
}));

test("Next.js och Vercel skickar ingen statuskod", medFalskFetch(async (anrop) => {
  const v = vantande();
  vercel(req("/a/", { "user-agent": GPTBOT }), v);
  await Promise.all(v.lista);
  const rad = JSON.parse(anrop[0].init.body);
  assert.equal(rad.status, undefined);
  assert.equal(rad.ms, undefined);
  assert.equal(radFor(req("/a/", { "user-agent": GPTBOT }), { status: "200", ms: -1 }).status, undefined);
}));
