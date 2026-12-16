# v7updatetease

A working preview of the upgrade page planned for [xmr.irish](https://xmr.irish) V7: where FCMP++, Carrot, Jamtis and the move to 383-bit curves stand, drawn from daily checks of the Monero developers' public logs and GitHub.

It is a static site with one small server function. There is no build step and nothing to install.

## What is in here

| Path | What it is |
|---|---|
| `index.html` | The page. Headings and section intros live here. |
| `assets/style.css` | All styling. |
| `assets/app.js` | Draws the page from the data, re-reads it, marks what is new. |
| `assets/fonts/` | Geist, JetBrains Mono and Newsreader, self-hosted. Licences in `LICENSES.txt` (SIL OFL 1.1). |
| `data/status.json` | **The facts.** Every card, row, date and link on the page comes from this file. |
| `api/live.mjs` | Server function at `/api/live`. Reads pull request states, last pushes and the latest release from GitHub. |
| `vercel.json` | Security headers, caching, and the function's settings. |
| `scripts/check-status.mjs` | Checks the facts file before it is committed. Not part of the site. |
| `.github/workflows/check-data.yml` | Runs that check on GitHub whenever the facts file changes. |
| `favicon.svg` | The house clover. |

## Put it on Vercel

1. In Vercel choose **Add New → Project** and import this repository.
2. Leave every setting as it is: Framework Preset **Other**, no build command, no output directory.
3. Press **Deploy**.

That is all. Every later commit to `main` redeploys by itself.

Optional, and only if the live GitHub readings go missing now and then: in the Vercel project open **Settings → Environment Variables** and add `GITHUB_TOKEN`. A fine-grained GitHub token with no permissions at all is enough, because everything it reads is public. Without a token GitHub allows 60 reads an hour from each address, and Vercel's addresses are shared with other sites.

## How the page updates

Two things change while a visitor has the page open.

**The daily check.** The browser re-reads `data/status.json` every five minutes, and again when the tab comes back into view. When the file has changed, the page redraws. Records that are new or changed get an orange tag and pulse three times; the header chip flashes; a line under the headline counts the changes. The page also remembers, in the visitor's own browser, what it showed last time, so a returning visitor sees what changed since their last visit. With reduced motion switched on, the tags stay and nothing moves.

**GitHub now.** `/api/live` reads the tracked pull requests, the last push on each repository and the latest release, and the page lays that over the daily check: a pull request that GitHub says is merged shows as merged, with what the last check said beside it. The answer is cached for 15 minutes. If GitHub cannot be reached the page simply shows the daily check.

The header shows when the last check was and how long ago, turns orange when the check is more than 36 hours old, and counts down to the next meeting in `MEET`. The white line on the targets timeline is today's date.

## Updating the facts

Replace or edit `data/status.json` and commit. On GitHub: open the file, press the pencil, paste, **Commit changes**. Vercel redeploys in under a minute and open pages pick the change up on their next read.

Always change `checkedAt` when the facts change. The file is one record per line:

| Key | One record is |
|---|---|
| `checkedAt` | Time of the check, ISO 8601 in UTC. |
| `HEAD` | `h1` in pieces (odd pieces are emphasised), `lede`, `status`. |
| `MEET` | `{ at, name, href }` for upcoming meetings. |
| `LANE` | `{ start, days }`: the window the repository lanes cover. |
| `STEPS` | `[date, title, text, link]` |
| `TILES` | `[label, value, text, link]`. A link starting with `#` jumps within the page. |
| `CHOICES` | `[done / lean / open, title, text, who and when, link]` |
| `POLL` | `[letter, statement, [strongly agree, agree, neutral, disagree]]` |
| `WHEN` | `[name, months after 1 Jan 2027, what they said]` |
| `TARGETS` | `[months after 1 Dec 2026, date as said, text, t / m / x, link]` |
| `PROPS` | `[drawing, title, state, state colour, one line, detail, who, link]` |
| `CMP`, `CURVE` | The curve comparison bars and the parameter table. |
| `REPOS` | `[name, role, state, [[day in lane, text, kind], …], link]` |
| `PRS` | `[repo short name, number, title, state, state colour, last word, link]` |
| `CHAT`, `CHAN` | `[channel, day, time, who, paraphrase, link]` and the channel names. |
| `PEOPLE` | `[name, GitHub handle or "", role, what they did, latest link]` |
| `SIGNALS` | `[date, source, text, link]` |

In any text, a name that has a card in `PEOPLE` becomes a link to that card, and an issue number such as `#11440` becomes a link to GitHub when the file already holds a link for that number.

The pull requests and repositories that `/api/live` reads are taken from `PRS` and `REPOS`, so adding one there is enough.

## The daily refresh

The facts file is refreshed once a day by a scheduled Claude task, at 07:20 New York time, shortly after the morning check of the logs and GitHub has finished. The task reads that day's check, rewrites `data/status.json`, runs the checker described below, and commits to `main`, which redeploys the site. It changes no other file.

It commits nothing when the day's check is not newer than `checkedAt`, or when the checker finds a problem, and reports why instead. To pause it, switch the task off in Claude's list of scheduled tasks. The page then keeps showing the last check, and its header turns orange after 36 hours.

## Check the facts file

```
node scripts/check-status.mjs
node scripts/check-status.mjs --newer-than 2026-12-16T11:33:00Z
```

The first line checks every record's shape, its links, and the day numbers in the repository lanes. The second also fails unless `checkedAt` is later than the time given, which catches a facts change committed without a new check time. Node 18 or later, nothing to install. GitHub runs the same check on every push that touches `data/` and marks the commit when it fails. Vercel deploys either way, so run it before committing by hand.

## Look at it on your own computer

From this folder run `npx serve` or `python3 -m http.server`, then open the address it prints. `/api/live` only exists on Vercel, so a local copy shows the daily check alone. Opening `index.html` straight from disk does not work, because browsers will not load the data file that way.

## Privacy

A visitor's browser talks to this site and nobody else: no analytics, no outside fonts, scripts, images or trackers. The headers in `vercel.json` enforce that (`connect-src 'self'`, no inline scripts or styles). Outbound links carry no referrer.

## What this is not

A preview, not the finished V7 page. Facts are as of `checkedAt`. Chat lines are paraphrased, counts and estimates are labelled as ours, and no fork date appears unless a primary source states one.
