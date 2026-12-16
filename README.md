# Polarr

Anonymous chat with your total opposite. Swipe 10 hot takes, get matched with the person who disagrees with you most, talk, and let it disappear.

Live: https://polarr.pages.dev

Made by **Abhay**. Source: https://github.com/Git-of-abhay/polarr

Like it? [Buy me a coffee](https://buymeacoffee.com/letmecodeee). It is optional and unlocks nothing; everything stays free.

Inspired by [I Hate Dating](https://github.com/MrSpideyNihal/ihatedating) by Nihal ([@Nihal_rodge](https://x.com/Nihal_rodge)). Polarr's code, design and characters are its own.

## What it does

- Opposite matching is free. No tokens, no paywall.
- Guest by default, or a username and password. Usernames are never shown in chat; you get a random nickname.
- Chats are temporary and live only in server memory (nothing is written to a database): gone 5 minutes after they end (3 hours at most), or sooner if the server restarts. Saving a chat needs both people to agree and stays on your device.
- Hearts on messages, a rose to the person. Two roses make a link.
- Find someone by exact username (with a note), or use the Lost and Found board.
- Four takes packs, language and country preference, wait-time estimate, chat recap, private streak.
- Reports with reasons, automatic pauses when several people report the same thing, an admin review page.
- Installable, works offline for the page shell.

## How it is built

Plain HTML, CSS and JavaScript. No frameworks, no libraries. Every part is its own Cloudflare Worker, so one going down does not take the others with it.

| Part | Folder | What it does |
|---|---|---|
| Site | `preview/` | The pages and the small JS modules (one per job) |
| Accounts | `services/auth` | Guests, sign-up, log-in, recovery code, optional Turnstile |
| Profiles | `services/profile` | Preferences, packs, swipes |
| Matching | `services/match` | Who is waiting, opposite score, wait estimate (Durable Object) |
| Chat | `services/chat` | One room per pair, temporary, link and number stripping (Durable Object) |
| Links and requests | `services/social` | Roses, links, username requests, blocks |
| Lost and Found | `services/board` | 24-hour public posts |
| Moderation | `services/mod` | Reports, pauses, admin review queue |
| Monitoring | `services/watch` | Health checks every 5 minutes, status page, alerts |
| Load test | `loadtest/` | Simulates up to 1,000 people |

Matching and chat run as three copies (A, B, C). The page uses A and moves to B or C if A stops answering.

Services trust each other only through one signed token and a shared internal key. Real account ids never reach other users.

## Run it yourself

Each service has its own `wrangler.toml` and, where it needs a database, a `schema.sql`. Secrets (`TOKEN_SECRET`, `INTERNAL_KEY`, `ADMIN_KEY`) live in a `.dev.vars` file per service, which is not in this repo. Create your own, and replace the `database_id` values and the `*.workers.dev` addresses with yours.

```
cd services/auth && npx wrangler d1 create polarr-auth      # put the id in wrangler.toml
npx wrangler d1 execute polarr-auth --local --file schema.sql
npx wrangler dev --local --port 8801
```

Serve `preview/` with any static server. On `localhost` the page talks to ports 8801 to 8807.

## Honest limits

- Gender is self-reported. Age is a tick box, not verification.
- Nobody can stop the other person from screenshotting a chat.
- The human check (Cloudflare Turnstile) is off until you add your own keys.
- Alerts only fire while the app is open; there is no push server.
- Accounts, profiles, links, the board and moderation each run once; if one is down, chat still works but that feature pauses.

See [Terms](preview/terms.html) and [Privacy](preview/privacy.html).
