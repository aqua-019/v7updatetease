#!/usr/bin/env node
// Checks data/status.json before it is committed. The page draws every card, row and link
// from that file, so a malformed record shows up as a broken page for every visitor.
// No dependencies. Run:  node scripts/check-status.mjs [path] [--newer-than <ISO time>]
// Exits 0 when the file is sound, 1 with a list of problems when it is not.
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const nt = args.indexOf('--newer-than');
const newerThan = nt >= 0 ? args.splice(nt, 2)[1] : null;
const file = args[0] || new URL('../data/status.json', import.meta.url).pathname;

const bad = [], warn = [];
const say = (where, what) => bad.push(where + ': ' + what);
const isStr = (v) => typeof v === 'string' && v.trim() !== '';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isLink = (v) => typeof v === 'string' && /^https:\/\/[^\s<>"]+$/.test(v);
const isRef = (v) => isLink(v) || (typeof v === 'string' && /^#[a-z][\w-]*$/.test(v));

let text, D;
try { text = readFileSync(file, 'utf8'); } catch (e) { console.error('Cannot read ' + file + ': ' + e.message); process.exit(1); }
try { D = JSON.parse(text); } catch (e) { console.error('Not valid JSON: ' + e.message); process.exit(1); }

if (D.schema !== 1) say('schema', 'must be 1');
const at = Date.parse(D.checkedAt);
if (!isStr(D.checkedAt) || Number.isNaN(at) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(D.checkedAt)) say('checkedAt', 'must be an ISO 8601 time in UTC, like 2026-12-16T11:33:00Z');
else {
  if (at > Date.now() + 10 * 60 * 1000) say('checkedAt', 'is in the future');
  if (newerThan && !(at > Date.parse(newerThan))) say('checkedAt', 'is not newer than ' + newerThan + '. Change it whenever the facts change');
}
if (!D.HEAD || !Array.isArray(D.HEAD.h1) || !D.HEAD.h1.every((s) => typeof s === 'string') || !isStr(D.HEAD.lede) || !isStr(D.HEAD.status)) say('HEAD', 'needs h1 (pieces of text), lede and status');
if (!D.LANE || !/^\d{4}-\d\d-\d\d$/.test(D.LANE.start || '') || !Number.isInteger(D.LANE.days) || D.LANE.days < 7 || D.LANE.days > 45) say('LANE', 'needs start (a date) and days (7 to 45)');
if (!D.CHAN || typeof D.CHAN !== 'object' || !isStr(D.CHAN.all)) say('CHAN', 'needs the channel names, with "all"');
if (!isLink(D.POLLSRC) || !isLink(D.CURVESRC)) say('POLLSRC, CURVESRC', 'must be links');
if (D.MEET !== undefined && !(Array.isArray(D.MEET) && D.MEET.every((m) => m && !Number.isNaN(Date.parse(m.at)) && isStr(m.name) && isLink(m.href)))) say('MEET', 'each needs at, name and href');

// one rule per record shape; the numbers are positions in the record
const STATES = ['done', 'lean', 'open'], COLOURS = ['done', 'lean', 'rev', 'open', 'warn', 'draft'], KINDS = ['o', 't', 'm', 'c', 'x'];
const shapes = {
  STEPS: (r) => r.length === 4 && r.slice(0, 3).every(isStr) && isLink(r[3]),
  TILES: (r) => r.length === 4 && r.slice(0, 3).every(isStr) && isRef(r[3]),
  CHOICES: (r) => r.length === 5 && STATES.includes(r[0]) && r.slice(1, 4).every(isStr) && isLink(r[4]),
  POLL: (r) => r.length === 3 && isStr(r[0]) && isStr(r[1]) && Array.isArray(r[2]) && r[2].length === 4 && r[2].every((n) => Number.isInteger(n) && n >= 0),
  WHEN: (r) => r.length === 3 && isStr(r[0]) && isNum(r[1]) && isStr(r[2]),
  TARGETS: (r) => r.length === 5 && isNum(r[0]) && isStr(r[1]) && isStr(r[2]) && ['t', 'm', 'x'].includes(r[3]) && isLink(r[4]),
  PROPS: (r) => r.length === 8 && r.slice(0, 7).every(isStr) && COLOURS.includes(r[3]) && isLink(r[7]),
  CMP: (r) => r.length === 7 && r.slice(0, 3).every(isStr) && r.slice(3).every(isNum) && r[5] > 0,
  CURVE: (r) => r.length === 3 && r.every(isStr),
  REPOS: (r) => r.length === 5 && r.slice(0, 3).every(isStr) && isLink(r[4]) && Array.isArray(r[3]) && r[3].length > 0
    && r[3].every((e) => Array.isArray(e) && e.length === 3 && Number.isInteger(e[0]) && e[0] >= 0 && D.LANE && e[0] <= D.LANE.days && isStr(e[1]) && KINDS.includes(e[2])),
  PRS: (r) => r.length === 7 && isStr(r[0]) && Number.isInteger(r[1]) && isStr(r[2]) && isStr(r[3]) && COLOURS.includes(r[4]) && isStr(r[5]) && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(r[6]) && r[6].endsWith('/' + r[1]),
  CHAT: (r) => r.length === 6 && D.CHAN && r[0] !== 'all' && isStr(D.CHAN[r[0]]) && isStr(r[1]) && /^\d\d:\d\d$/.test(r[2]) && isStr(r[3]) && isStr(r[4]) && isLink(r[5]),
  PEOPLE: (r) => r.length === 5 && isStr(r[0]) && typeof r[1] === 'string' && isStr(r[2]) && isStr(r[3]) && isLink(r[4]),
  SIGNALS: (r) => r.length === 4 && r.slice(0, 3).every(isStr) && isLink(r[3]),
};
for (const [key, ok] of Object.entries(shapes)) {
  const list = D[key];
  if (!Array.isArray(list) || !list.length) { say(key, 'is missing or empty'); continue; }
  list.forEach((r, i) => { let good = false; try { good = Array.isArray(r) && ok(r); } catch (e) { good = false; } if (!good) say(key + ' record ' + (i + 1), 'has the wrong shape: ' + JSON.stringify(r).slice(0, 140)); });
}

// text rules that hold for the whole file
const walk = (v, path) => {
  if (typeof v === 'string') { if (/[<>]/.test(v)) say(path, 'contains < or >, which the page would show as text'); if (!path.startsWith('file.HEAD.h1') && /\s{2,}|^\s|\s$/.test(v)) warn.push(path + ': stray spaces'); }
  else if (Array.isArray(v)) v.forEach((x, i) => walk(x, path + '[' + i + ']'));
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], path + '.' + k);
};
walk(D, 'file');
const seen = new Set();
for (const p of D.PRS || []) { const k = p[6]; if (seen.has(k)) say('PRS', 'lists ' + k + ' twice'); seen.add(k); }
const quoted = (D.CHAT || []).filter((r) => /[“”"]/.test(r[4] || '')).length;
if (quoted > 2) say('CHAT', quoted + ' lines contain quotation marks. Chat lines are paraphrased, not quoted');
if (text.length > 250000) say('file', 'is over 250 kB');
if ((D.CHAT || []).length > 120) warn.push('CHAT: ' + D.CHAT.length + ' lines. Consider dropping the oldest');

for (const w of warn) console.log('note  ' + w);
if (bad.length) { console.error(bad.length + ' problem' + (bad.length === 1 ? '' : 's') + ' in ' + file + ':'); for (const b of bad) console.error('  ' + b); process.exit(1); }
console.log('data/status.json is sound: checked ' + D.checkedAt + ', ' + Object.keys(shapes).map((k) => D[k].length + ' ' + k).join(', ') + '.');
