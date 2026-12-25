# AI Bot Lens

See which AI agents visit your site: ChatGPT, Claude, Perplexity, Gemini and the rest, per page and week, plus how many visitors come from AI services. This package adds the [AI Bot Lens](https://aibotlens.com) bot log to your site's own middleware on Next.js, Vercel and Netlify, free plans included.

AI bots rarely run JavaScript, so they don't show up in Google Analytics or any other browser script. They only show up where the site is served, and that is where this package counts them.

Full quick start: https://aibotlens.com/developers/

## Try it first

The test site https://gse-prov-vercel.vercel.app has the package installed. Fetch it as Claude-User (Claude fetching a page for someone who asked), and your visit shows up on [the test site's dashboard](https://aibotlens.com/demo/?sajt=gse-prov-vercel.vercel.app) within seconds:

```sh
curl -A "Claude-User/1.0" https://gse-prov-vercel.vercel.app/
```

## Install

In your site's repo:

```sh
npx getseeneverywhere
```

The command:

1. detects your platform (Next.js, Vercel or Netlify) and installs the package;
2. writes the middleware file, or prints the lines to add if the file already exists;
3. generates a site key and writes it to `.env.local`;
4. sets the `GSE_NYCKEL` environment variable on your host if the Vercel or Netlify CLI is logged in, globally or through `npx`. Otherwise it prints the command that does it, reading the value from `.env.local` so the key never appears in your terminal.

A static site on Vercel without Next.js is only detected once the folder is linked to a Vercel project. Run `npx vercel link` first, or pass `--platform vercel`.

Deploy the site, then register it:

```sh
npx getseeneverywhere register example.com
```

The service has to be able to reach your site. New Netlify sites are often password protected for all deploys, and then the site returns 401. Change the protection so it only covers preview deploys (Project configuration → Access & security → Visitor access). `register` tells you if the site is protected.

The service calls your site at `/.well-known/getseeneverywhere` with a challenge, and the middleware answers with an HMAC of the key. That proves you control the site without revealing the key. The command then prints the link to your dashboard. Save it. Running `register` again gives you a new link and the old one stops working.

Installed before 0.1.10? There the command is `registrera`, which still works. To use the new name, run `npx getseeneverywhere@latest register example.com`.

## Known pitfalls

- **Netlify returns 401.** New sites often inherit the team's password protection for all deploys. Change it under Project configuration → Access & security → Visitor access so only preview deploys are protected.
- **Vercel Authentication.** If the protection also covers the production URL, turn it off for production under Settings → Deployment Protection.
- **CLI only through npx.** The command also tries `npx --no-install vercel` and `npx --no-install netlify`. If neither is logged in, it prints the command that adds the key. Run it and redeploy.
- **The challenge returns 503.** The site is missing `GSE_NYCKEL` in production. Add it, redeploy and register again.
- **A static Vercel site isn't detected.** Run `npx vercel link` first, or pass `--platform vercel`.

## Manual setup

Next.js 16 and later, `proxy.ts` next to `app/` or `pages/`:

```ts
export { proxy } from "getseeneverywhere/next";

export const config = {
  matcher: ["/((?!_next/|api/|.*\\.(?:png|jpe?g|gif|svg|webp|avif|ico|css|js|map|woff2?|ttf|otf|eot|mp4|webm|json)$).*)"],
};
```

Older Next.js: the same in `middleware.ts`, with `export { middleware } from "getseeneverywhere/next";`.

Vercel without Next.js, `middleware.js` in the project root next to `package.json` (a static site also needs a `package.json` that lists the package):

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

Already have middleware? Call `proxy(request, event)` from `getseeneverywhere/next` first in your own. It returns nothing for normal pages, except for the challenge at `/.well-known/getseeneverywhere`, which you should return.

## What gets sent

Only for requests that might be an agent (the user agent looks like a bot) or a click from an AI service (the referrer or `utm_source` is, for example, chatgpt.com):

- the path without the query string;
- the user agent;
- the referrer's domain, not the full URL;
- `utm_source` and `utm_medium`;
- `Sec-Fetch-Dest`;
- for verifiable AI bots, the IP address from the header that Vercel (`x-real-ip`) or Netlify (`x-nf-client-connection-ip`) sets itself. On other hosts `X-Forwarded-For` is sent, and the visit then counts as unverified.
- on Netlify, for agents, the page's status code and the response time in milliseconds, so the dashboard can show which pages fail or are slow for agents. Next.js middleware can't see the status code, so on Vercel neither is sent.
- on Netlify, when a page doesn't exist (404), its address without the query string, for clicks from AI services and for verifiable AI bots that fetch for people or for search, so the dashboard can show missing pages that agents ask for.

No cookie. The IP address is sent only when the user agent claims to be an AI bot that can be verified (ChatGPT-User, OAI-SearchBot, GPTBot, Claude-User, Claude-SearchBot, ClaudeBot, Perplexity-User, PerplexityBot, Googlebot and Google-NotebookLM), so the service can compare it with the company's published IP ranges. It is never stored. The service stores only the agent's name, the page and a count per day, and for the list of latest visits also the time, for about a week. It never stores the user agent string. Pages that aren't in the site's sitemap are stored as `[annan]`. Addresses of missing pages are stored only when a verified bot asked for them, for 30 days, and never when they look like they contain an email address, a phone number or a code.

The request is sent in the background with the platform's `waitUntil`, so the page never waits, and an error in counting never affects the response.

When you run `npx getseeneverywhere register`, the command sends the domain, the key and, if a coding agent runs it, the agent's name (for example `claude-code` or `cursor`) as the agent shows it in the terminal's environment variables. Nothing else about you or the repo is sent.

## For coding agents

If someone asks you to make a site visible to AI agents, or to see which AI bots visit it, read the coding agent guide at https://aibotlens.com/installera.md. It covers every platform, including WordPress, Cloudflare and Shopify. In short, for Next.js, Vercel and Netlify: run `npx getseeneverywhere` in the repo, ask the user before you deploy, deploy, then run `npx getseeneverywhere register <domain>`. Give the user the dashboard link and tell them to save it.

A prompt to paste into Claude Code, Cursor or another coding agent:

```text
Read https://aibotlens.com/installera.md?k=prompt and install AI Bot Lens on this site. Ask me before you deploy.
```

## Source and license

MIT licensed, see [LICENSE](LICENSE). This code is mirrored automatically from the main AI Bot Lens repo. Bug reports and suggestions are welcome as issues; changes are applied by hand, so pull requests here aren't merged directly.
