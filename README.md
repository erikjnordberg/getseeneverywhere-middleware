# getseeneverywhere

Se vilka AI-agenter som besöker sajten: ChatGPT, Claude, Perplexity, Gemini och de andra, per sida och vecka, och hur många besök som kommer från AI-tjänster. Paketet lägger botloggen från [getseeneverywhere](https://getseeneverywhere.pages.dev) i sajtens eget middleware, för Next.js, Vercel och Netlify, även på gratisplanerna.

AI-botar kör sällan JavaScript, så de syns inte i Google Analytics eller andra skript i webbläsaren. De syns bara där sajten serveras, och det är där paketet räknar.

Snabbstart med alla steg: https://getseeneverywhere.pages.dev/utvecklare/

## Prova först

Testsajten https://gse-prov-vercel.vercel.app har paketet installerat. Hämta den som Claude-User (Claude när den hämtar åt någon som frågar) och se besöket i [testsajtens dashboard](https://getseeneverywhere.pages.dev/demo/?sajt=gse-prov-vercel.vercel.app) efter några sekunder:

```sh
curl -A "Claude-User/1.0" https://gse-prov-vercel.vercel.app/
```

## Installera

I sajtens repo:

```sh
npx getseeneverywhere
```

Kommandot:

1. känner igen plattformen (Next.js, Vercel eller Netlify) och installerar paketet;
2. skriver middleware-filen, eller visar raderna att lägga in om filen redan finns;
3. slumpar fram en sajtnyckel och skriver den i `.env.local`;
4. sätter miljövariabeln `GSE_NYCKEL` hos webbhotellet om Vercels eller Netlifys CLI är inloggat, globalt eller via `npx`. Annars skriver det ut kommandot som lägger in den, med värdet från `.env.local`, så att nyckeln aldrig syns i terminalen.

En statisk sajt på Vercel, utan Next.js, känns igen först när mappen är länkad till ett Vercel-projekt. Kör `npx vercel link` först, eller ange `--plattform vercel`.

Deploya sajten och registrera den sedan:

```sh
npx getseeneverywhere registrera exempel.se
```

Tjänsten måste kunna nå sajten. Nya sajter på Netlify är ofta skyddade med inloggning för alla deployer, och då svarar sajten 401. Ställ om skyddet så att det bara gäller förhandsdeployer (Project configuration → Access & security → Visitor access). `registrera` säger till om sajten är skyddad.

Tjänsten ringer sajten på `/.well-known/getseeneverywhere` med en utmaning, och middlewaret svarar med en HMAC av nyckeln. Det bevisar att du styr sajten, utan att nyckeln syns. Sedan skrivs länken till din dashboard ut. Spara den. Kör du `registrera` igen får du en ny länk, och den gamla slutar gälla.

## Kända fallgropar

- **Netlify svarar 401.** Nya sajter ärver ofta teamets inloggningsskydd för alla deployer. Ställ om under Project configuration → Access & security → Visitor access, så att bara förhandsdeployer skyddas.
- **Vercel Authentication.** Gäller skyddet också produktionsadressen, slå av det för produktion under Settings → Deployment Protection.
- **CLI:t bara via npx.** Kommandot prövar också `npx --no-install vercel` och `npx --no-install netlify`. Är inget inloggat skrivs raden ut som lägger in nyckeln. Kör den och deploya om.
- **Utmaningen svarar 503.** Sajten saknar `GSE_NYCKEL` i produktionsmiljön. Lägg in den, deploya om och registrera igen.
- **Statisk sajt på Vercel känns inte igen.** Kör `npx vercel link` först, eller ange `--plattform vercel`.

## För hand

Next.js 16 och senare, `proxy.ts` bredvid `app/` eller `pages/`:

```ts
export { proxy } from "getseeneverywhere/next";

export const config = {
  matcher: ["/((?!_next/|api/|.*\\.(?:png|jpe?g|gif|svg|webp|avif|ico|css|js|map|woff2?|ttf|otf|eot|mp4|webm|json)$).*)"],
};
```

Äldre Next.js: samma sak i `middleware.ts`, med `export { middleware } from "getseeneverywhere/next";`.

Vercel utan Next.js, `middleware.js` i projektets rot, bredvid `package.json` (en statisk sajt behöver också en `package.json` där paketet står):

```js
export { default } from "getseeneverywhere/vercel";

export const config = {
  matcher: ["/((?!_next/|api/|.*\\.(?:png|jpe?g|gif|svg|webp|avif|ico|css|js|map|woff2?|ttf|otf|eot|mp4|webm|json)$).*)"],
};
```

Netlify, `netlify/edge-functions/getseeneverywhere.js`:

```js
export { default } from "getseeneverywhere/netlify";

export const config = { path: "/*", excludedPath: ["/*.css", "/*.js", "/*.png", "/*.jpg", "/*.svg", "/*.woff2"] };
```

Har du redan ett middleware: anropa `proxy(request, event)` från `getseeneverywhere/next` först i ditt eget. Den returnerar ingenting för vanliga sidor, utom för utmaningen på `/.well-known/getseeneverywhere`, som ska returneras.

## Vad som skickas

Bara för förfrågningar som kan vara en agent (user-agenten liknar en bot) eller ett klick från en AI-tjänst (referern eller `utm_source` är till exempel chatgpt.com):

- sökvägen utan frågesträng;
- user-agent;
- refererns domän, inte hela adressen;
- `utm_source` och `utm_medium`;
- `Sec-Fetch-Dest`;
- för de verifierbara AI-botarna, IP-adressen ur huvudet som Vercel (`x-real-ip`) eller Netlify (`x-nf-client-connection-ip`) själv sätter. På andra värdar skickas `X-Forwarded-For`, och då räknas besöket som okontrollerat.

Ingen cookie. IP-adressen skickas bara när user-agenten säger sig vara en AI-bot som går att kontrollera (ChatGPT-User, OAI-SearchBot, GPTBot, Claude-User, Claude-SearchBot, ClaudeBot, Perplexity-User, PerplexityBot, Googlebot och Google-NotebookLM), så att tjänsten kan jämföra den med företagets publicerade adresser. Den sparas aldrig. Tjänsten sparar bara agentens namn, sidan och antal per dag, aldrig user-agent-strängen. Sidor som inte står i sajtens sitemap sparas som `[annan]`.

Raden skickas i bakgrunden med plattformens `waitUntil`, så sidan väntar aldrig, och ett fel i räkningen påverkar aldrig svaret.

När du kör `npx getseeneverywhere registrera` skickas domänen, nyckeln och, om en kodagent kör kommandot, agentens namn (till exempel `claude-code` eller `cursor`), som agenten själv visar i terminalens miljövariabler. Inget annat om dig eller repot skickas.

## För kodagenter

Ber någon dig göra en sajt synlig för AI-agenter, eller se vilka AI-botar som besöker den: läs guiden för kodagenter på https://getseeneverywhere.pages.dev/installera.md. Den täcker alla plattformar, också WordPress, Cloudflare och Shopify. Kort för Next.js, Vercel och Netlify: kör `npx getseeneverywhere` i repot, fråga användaren innan du deployar, deploya och kör `npx getseeneverywhere registrera <domän>`. Ge användaren dashboardlänken och säg att den ska sparas.

Prompt att klistra in i Claude Code, Cursor eller en annan kodagent:

```text
Läs https://getseeneverywhere.pages.dev/installera.md?k=prompt och installera getseeneverywhere på den här sajten. Fråga mig innan du deployar.
```

## Källkod och licens

MIT-licens, se [LICENSE](LICENSE). Koden här speglas automatiskt från getseeneverywheres eget repo. Fel och förslag tas gärna emot som issues; ändringar förs in för hand, så en pull request här slås inte ihop direkt.
