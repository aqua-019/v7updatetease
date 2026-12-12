// /api/live — reads the current public state of the tracked repositories and pull
// requests from GitHub, so the page can show it without the visitor's browser ever
// contacting GitHub. The list of what to read comes from data/status.json.
//
// Works without any secret. GitHub allows 60 unauthenticated reads an hour per address,
// and this function makes about a dozen per refresh, cached for 15 minutes. If you set a
// GITHUB_TOKEN environment variable in Vercel (a fine-grained token with no permissions
// is enough for public repositories), the limit rises and readings stop going missing.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const NAME = /^[\w.-]+\/[\w.-]+$/;

async function tracked() {
  const D = JSON.parse(await readFile(path.join(process.cwd(), 'data', 'status.json'), 'utf8'));
  const prs = new Map(), repos = new Set();
  for (const p of D.PRS || []) {
    const m = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/.exec(p[6] || '');
    if (m) { if (!prs.has(m[1])) prs.set(m[1], new Set()); prs.get(m[1]).add(Number(m[2])); }
  }
  for (const r of D.REPOS || []) {
    const m = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/?$/.exec(r[4] || '');
    if (m && NAME.test(m[1])) repos.add(m[1]);
  }
  const rel = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)/.exec((D.REPOS && D.REPOS[0] && D.REPOS[0][4]) || '');
  return { prs, repos: [...repos].slice(0, 12), release: rel ? rel[1] : null };
}

async function gh(url) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'v7updatetease' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  const r = await fetch(API + url, { headers, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('GitHub ' + r.status);
  return r.json();
}
const pr = (p) => ({ state: p.merged_at ? 'merged' : p.state, draft: !!p.draft, updatedAt: p.updated_at, title: String(p.title || '').slice(0, 140), url: p.html_url });

export async function read() {
  const out = { ok: false, at: new Date().toISOString(), partial: false, prs: {}, repos: {}, release: null };
  let want, good = 0, bad = 0;
  try { want = await tracked(); } catch (e) { return out; }
  const jobs = [];
  for (const [repo, nums] of want.prs) {
    jobs.push(gh('/repos/' + repo + '/pulls?state=all&sort=updated&direction=desc&per_page=100').then(async (list) => {
      const left = new Set(nums);
      for (const p of list) if (left.has(p.number)) { out.prs[repo + '#' + p.number] = pr(p); left.delete(p.number); }
      // anything not among the 100 most recently updated is read on its own, a few at most
      await Promise.all([...left].slice(0, 6).map((n) => gh('/repos/' + repo + '/pulls/' + n).then((p) => { out.prs[repo + '#' + n] = pr(p); })));
    }));
  }
  for (const repo of want.repos) {
    // pushed_at is the last push to any branch, which is where the work shows up first
    jobs.push(gh('/repos/' + repo).then((r) => {
      out.repos[repo] = { pushedAt: r.pushed_at, branch: r.default_branch, url: r.html_url + '/activity' };
    }));
  }
  if (want.release) jobs.push(gh('/repos/' + want.release + '/releases/latest').then((r) => { out.release = { tag: r.tag_name, at: r.published_at, url: r.html_url }; }));
  for (const r of await Promise.allSettled(jobs)) r.status === 'fulfilled' ? good++ : bad++;
  out.ok = good > 0; out.partial = bad > 0;
  return out;
}

export default {
  async fetch() {
    const body = await read();
    const ttl = body.ok && !body.partial ? 900 : 120;
    return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=' + ttl + ', stale-while-revalidate=' + (body.ok ? 3600 : 60) } });
  },
};
