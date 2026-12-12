/* xmr.irish V7 preview: Monero upgrade page.
   Everything on the page is drawn from data/status.json (the daily check) and, when the
   site's own /api/live answers, from GitHub's current state. The browser only ever talks
   to this site. New and changed records are marked, and pulse once. */
(function () {
'use strict';

var STATUS_URL = 'data/status.json', LIVE_URL = 'api/live';
var POLL_MS = 5 * 60 * 1000, TICK_MS = 20 * 1000, STALE_H = 36, SEEN_KEY = 'v7tease.seen.1';
var GH = 'https://github.com/';
var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

var D = null, LIVE = null, liveAt = 0, statusText = '', liveSig = '', loadError = '', lastTry = 0;
var cur = new Map(), curL = new Map(), base = null, baseL = null, baseLabel = '';
var fresh = new Map(), round = new Set(), chan = 'all', PER = {}, NUM = {}, firstRender = true, nowFn = Date.now;

function $(id) { return document.getElementById(id); }
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function A(href, inner, cls) {
  var out = /^#/.test(href) ? '' : ' target="_blank" rel="noopener"';
  return '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="' + esc(href) + '"' + out + '>' + inner + '</a>';
}
function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

/* ---------- time ---------- */
function p2(n) { return (n < 10 ? '0' : '') + n; }
function fmtUTC(ms) { var d = new Date(ms); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + ', ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ' UTC'; }
function fmtDay(ms) { var d = new Date(ms); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; }
function ago(ms) {
  var s = Math.max(0, (nowFn() - ms) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 48 * 3600) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
}
function until(ms) {
  var s = (ms - nowFn()) / 1000;
  if (s <= 0) return s > -5400 ? 'now' : '';
  if (s < 3600) return 'in ' + Math.max(1, Math.round(s / 60)) + ' min';
  if (s < 86400) return 'in ' + Math.floor(s / 3600) + ' h ' + p2(Math.floor(s % 3600 / 60)) + ' min';
  return 'in ' + Math.floor(s / 86400) + ' d ' + Math.floor(s % 86400 / 3600) + ' h';
}
/* months since 1 Dec 2026, the scale of the targets line */
function monthPos(ms) { var d = new Date(ms), y = d.getUTCFullYear(), m = d.getUTCMonth(); var dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return (y - 2026) * 12 + (m - 11) + (d.getUTCDate() - 1 + d.getUTCHours() / 24) / dim; }
function laneLabel(d) { var t = Date.parse(D.LANE.start + 'T00:00:00Z') + d * 86400000; return fmtDay(t); }

/* ---------- new and changed ---------- */
function K(key, obj, ls) {
  var h = hash(JSON.stringify(obj)); cur.set(key, h); curL.set(key, ls == null ? null : String(ls));
  var f = fresh.get(key);
  if (!f && base) {
    if (!base.has(key)) f = 'new';
    else if (base.get(key) !== h) f = 'updated';
    else if (baseL && baseL.get(key) != null && ls != null && baseL.get(key) !== String(ls)) f = 'updated';
    if (f) { fresh.set(key, f); round.add(key); }
  }
  return f ? ' data-fresh="' + f + '"' + (round.has(key) ? ' data-pulse' : '') : '';
}
function tag(key) { return fresh.has(key) ? '<span class="nw">' + fresh.get(key) + '</span>' : ''; }

/* names open that person's card; issue numbers open GitHub */
var RICH = null;
function buildIndex() {
  PER = {}; NUM = {};
  D.PEOPLE.forEach(function (p) { PER[p[0]] = slug(p[0]); });
  Object.keys(D.ALIAS || {}).forEach(function (a) { if (PER[D.ALIAS[a]]) PER[a] = PER[D.ALIAS[a]]; });
  var names = Object.keys(PER).sort(function (a, b) { return b.length - a.length; }).map(function (n) { return n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
  RICH = new RegExp('#\\d+' + (names.length ? '|' + names.join('|') : ''), 'g');
  var bad = {};
  (JSON.stringify(D).match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:pull|issues)\/\d+/g) || []).forEach(function (u) {
    var n = u.match(/\d+$/)[0], canon = u.replace(/\/(pull|issues)\//, '/x/');
    if (NUM[n] && NUM[n].replace(/\/(pull|issues)\//, '/x/') !== canon) bad[n] = 1; else NUM[n] = u;
  });
  Object.keys(bad).forEach(function (n) { delete NUM[n]; });
}
function rich(text, repo) {
  text = String(text); var out = '', i = 0, m; RICH.lastIndex = 0;
  while ((m = RICH.exec(text))) {
    var s = m.index, tok = m[0], before = s ? text[s - 1] : ' ', after = text[s + tok.length] || ' ', rep = null;
    if (tok[0] === '#') {
      var n = tok.slice(1), href = null;
      if (/Tech $/.test(text.slice(0, s))) href = null;            /* a meeting number, not an issue */
      else if (repo) href = GH + repo + '/issues/' + n;             /* GitHub sends pull requests on from here */
      else href = NUM[n] || null;
      if (href && !/\w/.test(before)) rep = A(href, tok, 'num');
    } else if (!/[\w-]/.test(before) && !/[\w-]/.test(after) && PER[tok]) rep = '<a class="pn" href="#p-' + PER[tok] + '">' + esc(tok) + '</a>';
    if (rep) { out += esc(text.slice(i, s)) + rep; i = s + tok.length; }
  }
  return out + esc(text.slice(i));
}
function repoPath(url) { var m = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)/.exec(url || ''); return m ? m[1] : ''; }
function prId(url) { var m = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/.exec(url || ''); return m ? m[1] + '#' + m[2] : ''; }
function coarse(text) { return /merged/i.test(text) ? 'merged' : /closed/i.test(text) ? 'closed' : /draft/i.test(text) ? 'draft' : 'open'; }

/* ---------- drawing ---------- */
function drawHead() {
  var H = D.HEAD || {}, h = H.h1 || [];
  $('h1').innerHTML = h.map(function (t, i) { return i % 2 ? '<em>' + esc(t) + '</em>' : esc(t); }).join('');
  $('lede').textContent = H.lede || '';
  $('kicker').textContent = D.source || '';
  $('steps').innerHTML = D.STEPS.map(function (s) {
    var k = 'step:' + s[0] + s[1];
    return '<li' + K(k, s) + '><span class="d mono">' + esc(s[0]) + '</span><span class="n"></span>' + A(s[3], '<b>' + esc(s[1]) + tag(k) + '</b><span>' + esc(s[2]) + '</span>') + '</li>';
  }).join('');
  $('steps').setAttribute('aria-label', 'How it got here, ' + D.STEPS[0][0] + ' to ' + D.STEPS[D.STEPS.length - 1][0]);
}
function drawTiles() {
  var rel = LIVE && LIVE.release;
  $('tiles').innerHTML = D.TILES.map(function (t, i) {
    var k = 'tile:' + t[0], v = t[1], p = t[2], href = t[3] || '#', ls = null;
    if (/^latest release$/i.test(t[0]) && rel && rel.tag) {
      ls = rel.tag;
      if (rel.tag !== t[1]) { v = rel.tag; href = rel.url || href; p = 'Published ' + fmtDay(Date.parse(rel.at)) + ', read from GitHub. The daily check has not described it yet.'; }
    }
    var ext = !/^#/.test(href);
    return '<a class="tile' + (i === 0 ? ' none' : '') + '" href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + K(k, t, ls) + '><div class="k mono">' + esc(t[0]) + '<i>' + (ext ? '↗' : '↓') + '</i></div><div class="v">' + esc(v) + tag(k) + '</div><p>' + esc(p) + '</p></a>';
  }).join('');
}
function drawChoices() {
  var COLS = [['done', 'Chosen so far'], ['lean', 'Leaning'], ['open', 'Still to choose']];
  $('board').innerHTML = COLS.map(function (c) {
    var it = D.CHOICES.filter(function (x) { return x[0] === c[0]; });
    return '<div class="col ' + c[0] + '"><h3 class="mono">' + c[1] + '<i>' + it.length + '</i></h3>' + it.map(function (x) {
      var k = 'choice:' + x[1];
      return '<div class="ch card"' + K(k, x) + '><b>' + A(x[4], esc(x[1]), 'main') + tag(k) + '</b><p>' + rich(x[2]) + '</p><small>' + rich(x[3]) + ' ↗</small></div>';
    }).join('') + '</div>';
  }).join('');
}
function drawPoll() {
  $('pollsrc').href = D.POLLSRC || '#'; $('curvesrc').href = D.CURVESRC || '#';
  $('pollv').innerHTML = D.POLL.map(function (p) {
    var tot = p[2].reduce(function (a, b) { return a + b; }, 0);
    return '<div class="prow"><div class="q"><b>' + esc(p[0]) + '</b>' + esc(p[1]) + '</div><div class="bar" role="img" aria-label="' + p[2].join(', ') + ' of ' + tot + '">' + p[2].map(function (v, i) { return v ? '<span class="s' + i + '" data-f="' + v + '">' + v + '</span>' : ''; }).join('') + '</div></div>';
  }).join('');
  drawWhen();
}
function drawWhen() {
  var W = 580, L = 118, R = 14, rh = 20, H = D.WHEN.length * rh + 34, x = function (m) { return L + (W - L - R) * m / 12; };
  var s = '<svg class="fix" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Earliest activation answers, January to December 2027">';
  ['Q1', 'Q2', 'Q3', 'Q4'].forEach(function (q, i) { s += '<rect x="' + x(i * 3) + '" y="0" width="' + (x(3) - x(0) - 2) + '" height="' + (H - 22) + '" fill="rgba(245,239,230,' + (i % 2 ? .02 : .045) + ')"/><text x="' + (x(i * 3) + 6) + '" y="' + (H - 6) + '" fill="rgba(245,239,230,.46)" font-family="JetBrains Mono,monospace" font-size="12">' + q + ' 2027</text>'; });
  D.WHEN.forEach(function (w, i) {
    var y = 10 + i * rh, cx = x(w[1]), nm = '<text x="' + (L - 8) + '" y="' + (y + 4) + '" text-anchor="end" fill="#F5EFE6" font-family="JetBrains Mono,monospace" font-size="12"' + (PER[w[0]] ? ' text-decoration="underline"' : '') + '>' + esc(w[0]) + '</text>';
    s += (PER[w[0]] ? '<a href="#p-' + PER[w[0]] + '">' + nm + '</a>' : nm) + '<line x1="' + L + '" x2="' + cx + '" y1="' + y + '" y2="' + y + '" stroke="rgba(245,239,230,.12)"/><circle cx="' + cx + '" cy="' + y + '" r="5" fill="' + (w[1] < 3 ? '#8CFFB8' : w[1] < 9 ? '#2BD673' : '#FF6600') + '"><title>' + esc(w[0] + ': ' + w[2]) + '</title></circle>';
  });
  var t = monthPos(nowFn()) - 1; /* this plot starts at January 2027 */
  if (t > 0 && t < 12) s += '<g class="now"><line x1="' + x(t) + '" x2="' + x(t) + '" y1="0" y2="' + (H - 22) + '" stroke="#F5EFE6" stroke-width="1.5"/><circle cx="' + x(t) + '" cy="4" r="4" fill="#F5EFE6"/></g>';
  $('whenv').innerHTML = s + '</svg>';
}
function drawTargets() {
  var W = 1120, L = 20, R = 20, H = 112, x = function (m) { return L + (W - L - R) * m / 13; }, col = { t: '#2BD673', m: '#7FE9C6', x: '#FF6600' };
  var MN = ['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], now = monthPos(nowFn());
  var s = '<svg class="fix" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Targets and dates, December 2026 to December 2027"><line x1="' + L + '" x2="' + (W - R) + '" y1="72" y2="72" stroke="rgba(245,239,230,.25)" stroke-width="2"/>';
  if (now > 0 && now < 13) s += '<line x1="' + L + '" x2="' + x(now) + '" y1="72" y2="72" stroke="rgba(245,239,230,.6)" stroke-width="2"/>';
  MN.forEach(function (m, i) { s += '<line x1="' + x(i) + '" x2="' + x(i) + '" y1="66" y2="78" stroke="rgba(245,239,230,.3)"/><text x="' + (x(i) + 4) + '" y="98" fill="rgba(245,239,230,.46)" font-family="JetBrains Mono,monospace" font-size="12">' + m + (i === 0 ? ' 2026' : i === 1 ? ' 2027' : '') + '</text>'; });
  var last = -99, lv = 0;
  D.TARGETS.forEach(function (t, i) {
    var cx = x(t[0]); lv = cx - last < 24 ? lv + 1 : 0; last = cx; var c = col[t[3]] || col.t, up = (lv % 3) * 11, past = t[0] < now;
    s += '<a href="#tg-' + (i + 1) + '"><g' + (past ? ' opacity=".45"' : '') + '><line x1="' + cx + '" x2="' + cx + '" y1="' + (58 - up) + '" y2="72" stroke="' + c + '" stroke-width="1.5"/><circle cx="' + cx + '" cy="72" r="4" fill="' + c + '"/><rect x="' + (cx - 11) + '" y="' + (40 - up) + '" width="22" height="18" fill="transparent"/><text x="' + cx + '" y="' + (54 - up) + '" text-anchor="middle" fill="' + c + '" font-family="JetBrains Mono,monospace" font-size="12" font-weight="500">' + (i + 1) + '</text><title>' + esc(t[1] + ': ' + t[2]) + '</title></g></a>';
  });
  if (now > 0 && now < 13) s += '<g class="now"><line x1="' + x(now) + '" x2="' + x(now) + '" y1="18" y2="82" stroke="#F5EFE6" stroke-width="1.5"/><circle cx="' + x(now) + '" cy="72" r="5" fill="#F5EFE6"/><text x="' + (x(now) + 7) + '" y="13" fill="#F5EFE6" font-family="JetBrains Mono,monospace" font-size="12">today, ' + fmtDay(nowFn()) + '</text></g>';
  $('targv').innerHTML = s + '</svg>';
  $('targl').innerHTML = D.TARGETS.map(function (t, i) {
    var k = 'target:' + t[2];
    return '<li id="tg-' + (i + 1) + '"' + (t[0] < now ? ' class="past"' : '') + K(k, t) + '>' + (t[4] ? A(t[4], esc(t[1]) + ' ↗', t[3]) : '<b class="' + t[3] + '">' + esc(t[1]) + '</b>') + ' <span>· ' + rich(t[2]) + '</span>' + tag(k) + '</li>';
  }).join('');
}

/* a small drawing for each proposal */
function viz(k) {
  var G = '#2BD673', G2 = '#8CFFB8', O = '#FF6600', M = '#7FE9C6', DM = 'rgba(245,239,230,.35)', T = 'font-family="JetBrains Mono,monospace" font-size="13" fill="rgba(245,239,230,.6)"', s = '', i;
  var rnd = (function () { var a = k.length * 7919 + k.charCodeAt(0); return function () { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
  if (k === 'ring') {
    for (i = 0; i < 16; i++) { var a = i / 16 * 6.283; s += '<circle cx="' + (62 + Math.cos(a) * 30) + '" cy="' + (52 + Math.sin(a) * 30) + '" r="3" fill="' + (i === 3 ? G2 : DM) + '"/>'; }
    s += '<text x="62" y="104" text-anchor="middle" ' + T + '>16</text><path d="M112 52h34m-7-6l7 6-7 6" stroke="' + DM + '" fill="none"/>';
    for (i = 0; i < 260; i++) s += '<circle cx="' + (164 + rnd() * 120) + '" cy="' + (10 + rnd() * 78) + '" r="1.6" fill="' + (i === 77 ? G2 : 'rgba(43,214,115,.5)') + '"/>';
    s += '<text x="224" y="104" text-anchor="middle" ' + T + '>every output</text>';
  } else if (k === 'bits') {
    [[128, DM, '128'], [85, O, '85'], [191, G, '191'], [128, G2, '128']].forEach(function (b, i) { var x = 52 + i * 52 + (i > 1 ? 26 : 0), h = b[0] * .33; s += '<rect x="' + x + '" y="' + (88 - h) + '" width="30" height="' + h + '" rx="3" fill="' + b[1] + '"' + (i % 2 ? ' opacity=".9"' : '') + '/><text x="' + (x + 15) + '" y="' + (82 - h) + '" text-anchor="middle" ' + T + '>' + b[2] + '</text>'; });
    s += '<text x="93" y="104" text-anchor="middle" ' + T + '>255-bit</text><text x="223" y="104" text-anchor="middle" ' + T + '>383-bit</text>';
  } else if (k === 'gate') {
    s += '<rect x="24" y="24" width="86" height="56" rx="8" fill="none" stroke="' + DM + '"/><rect x="190" y="24" width="86" height="56" rx="8" fill="none" stroke="' + G + '"/><path d="M150 16v72" stroke="' + O + '" stroke-width="2" stroke-dasharray="4 5"/>';
    for (i = 0; i < 14; i++) s += '<circle cx="' + (36 + rnd() * 62) + '" cy="' + (34 + rnd() * 36) + '" r="2.4" fill="' + DM + '"/>';
    for (i = 0; i < 5; i++) s += '<circle cx="' + (202 + rnd() * 62) + '" cy="' + (34 + rnd() * 36) + '" r="2.4" fill="' + G2 + '"/>';
    s += '<path d="M116 52h66m-7-6l7 6-7 6" stroke="' + O + '" fill="none"/><text x="67" y="104" text-anchor="middle" ' + T + '>old coins</text><text x="233" y="104" text-anchor="middle" ' + T + '>new pool</text>';
  } else if (k === 'fork4') {
    s += '<path d="M20 56h70" stroke="' + G + '" stroke-width="2"/>';
    ['Helios-383 ECDH', 'No subaddresses', 'Jamtis', 'Hybrid'].forEach(function (t, i) { var y = 16 + i * 27; s += '<path d="M90 56C120 56 118 ' + y + ' 150 ' + y + '" stroke="' + (i === 2 ? G2 : DM) + '" stroke-width="' + (i === 2 ? 2 : 1.2) + '" fill="none"' + (i === 2 ? ' stroke-dasharray="5 4"' : '') + '/><text x="158" y="' + (y + 4) + '" font-family="JetBrains Mono,monospace" font-size="13" fill="' + (i === 2 ? G2 : 'rgba(245,239,230,.6)') + '">' + t + '</text>'; });
  } else if (k === 'seed') {
    for (i = 0; i < 25; i++) s += '<rect x="' + (22 + (i % 5) * 20) + '" y="' + (12 + (i / 5 | 0) * 16) + '" width="16" height="10" rx="2" fill="' + DM + '"/>';
    s += '<path d="M132 52h30m-7-6l7 6-7 6" stroke="' + DM + '" fill="none"/>';
    for (i = 0; i < 16; i++) s += '<rect x="' + (182 + (i % 4) * 24) + '" y="' + (20 + (i / 4 | 0) * 16) + '" width="19" height="10" rx="2" fill="' + G + '"/>';
    s += '<text x="70" y="104" text-anchor="middle" ' + T + '>25 words</text><text x="228" y="104" text-anchor="middle" ' + T + '>16 words</text>';
  } else if (k === 'fee') {
    s += '<rect x="70" y="72" width="54" height="16" rx="3" fill="' + DM + '"/><rect x="176" y="8" width="54" height="80" rx="3" fill="' + O + '"/><text x="97" y="66" text-anchor="middle" ' + T + '>0.00003</text><text x="97" y="104" text-anchor="middle" ' + T + '>now</text><text x="203" y="104" text-anchor="middle" ' + T + '>0.00015 XMR</text>';
  } else if (k === 'header') {
    for (i = 0; i < 4; i++) { var hx = 22 + i * 68; s += '<rect x="' + hx + '" y="46" width="52" height="40" rx="6" fill="none" stroke="' + (i === 3 ? G : DM) + '"/><rect x="' + (hx + 6) + '" y="52" width="40" height="8" rx="2" fill="' + (i === 3 ? G2 : 'rgba(43,214,115,.45)') + '"/>'; if (i < 3) s += '<path d="M' + (hx + 52) + ' 66h16" stroke="' + DM + '"/>'; }
    s += '<path d="M252 52L252 30M252 30l-22-16M252 30l22-16" stroke="' + G + '" fill="none"/><circle cx="252" cy="30" r="3.5" fill="' + G2 + '"/><text x="150" y="104" text-anchor="middle" ' + T + '>tree root in every header</text>';
  } else if (k === 'relay') {
    [[70, DM, 3], [230, G, 1]].forEach(function (c, j) { for (var i = 0; i < 5; i++) { var a = -1.1 + i * .55, x = c[0] + Math.cos(a) * 44, y = 50 + Math.sin(a) * 38; s += '<path d="M' + c[0] + ' 50L' + x + ' ' + y + '" stroke="' + (j && i === 2 ? G2 : c[1]) + '" stroke-width="' + (j ? (i === 2 ? 3 : 1) : c[2]) + '"' + (j && i !== 2 ? ' stroke-dasharray="2 4"' : '') + '/><circle cx="' + x + '" cy="' + y + '" r="4" fill="' + c[1] + '"/>'; } s += '<circle cx="' + c[0] + '" cy="50" r="6" fill="' + (j ? G2 : '#F5EFE6') + '"/>'; });
    s += '<text x="80" y="104" text-anchor="middle" ' + T + '>push to all</text><text x="226" y="104" text-anchor="middle" ' + T + '>announce + fetch</text>';
  } else if (k === 'diff') {
    var d = 'M20 78'; for (i = 1; i <= 13; i++) d += 'L' + (20 + i * 20) + ' ' + (78 - i * 4.4 - (i % 3 ? 0 : 3));
    s += '<path d="' + d + '" stroke="' + G + '" stroke-width="2" fill="none"/>';
    for (i = 0; i <= 13; i++) s += '<circle cx="' + (20 + i * 20) + '" cy="' + (78 - i * 4.4 - (i && !(i % 3) ? 3 : 0)) + '" r="2.6" fill="' + G2 + '"/>';
    s += '<text x="150" y="104" text-anchor="middle" ' + T + '>block times only move forward</text>';
  } else if (k === 'audit') {
    ['1', '2', '3', 'curves', 'MIKE'].forEach(function (t, i) { var x = 40 + i * 56; s += '<circle cx="' + x + '" cy="46" r="17" fill="' + (i < 2 ? G : 'none') + '" stroke="' + (i < 3 ? G : O) + '" stroke-width="2"' + (i > 2 ? ' stroke-dasharray="4 4"' : '') + '/>'; if (i === 2) s += '<path d="M' + x + ' 29a17 17 0 0 1 0 34z" fill="' + G + '"/>'; s += '<text x="' + x + '" y="84" text-anchor="middle" ' + T + '>' + t + '</text>'; if (i < 4) s += '<path d="M' + (x + 19) + ' 46h18" stroke="' + DM + '"/>'; });
    s += '<text x="150" y="104" text-anchor="middle" ' + T + '>done · done · running · needed</text>';
  } else {
    ['FCMP++ and new curves', 'Jamtis: private against quantum', 'Fully post-quantum'].forEach(function (t, i) { var y = 14 + i * 26; s += '<rect x="' + (30 + i * 14) + '" y="' + y + '" width="' + (240 - i * 28) + '" height="20" rx="5" fill="' + (i === 0 ? 'rgba(43,214,115,.25)' : 'none') + '" stroke="' + (i === 0 ? G : i === 1 ? M : O) + '"' + (i ? ' stroke-dasharray="4 4"' : '') + '/><text x="150" y="' + (y + 14) + '" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="13" fill="#F5EFE6">' + t + '</text>'; });
    s += '<text x="150" y="104" text-anchor="middle" ' + T + '>now · next · 1 to 2.5 years</text>';
  }
  return '<svg viewBox="0 0 300 112" width="300" height="112" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' + s + '</svg>';
}
function drawProps() {
  $('props').innerHTML = D.PROPS.map(function (p) {
    var k = 'prop:' + p[0];
    return '<div class="prop card"' + K(k, p) + '><div class="viz">' + viz(p[0]) + '</div><div class="bd"><div class="hd"><h3>' + A(p[7], esc(p[1]), 'main') + tag(k) + '</h3><span class="st ' + esc(p[3]) + '">' + esc(p[2]) + '</span></div><p class="one">' + rich(p[4]) + '</p><p class="det">' + rich(p[5]) + '</p><div class="who">' + rich(p[6]) + ' · source ↗</div></div></div>';
  }).join('');
}
var curvesDrawn = false;
function drawCurves() {
  if (!curvesDrawn) {
    var up = '', dn = '', first = true;
    for (var x = -2.1038; x <= 2.42; x += .02) { var y = Math.sqrt(Math.max(0, x * x * x - 3 * x + 3)), X = 120 + x * 34, c = first ? 'M' : 'L'; up += c + X.toFixed(1) + ' ' + (92 - y * 20).toFixed(1); dn += c + X.toFixed(1) + ' ' + (92 + y * 20).toFixed(1); first = false; }
    var t = 'font-family="JetBrains Mono,monospace" font-size="12"';
    $('cyc').innerHTML = '<svg class="fix" viewBox="0 0 560 190" width="560" height="190" role="img" aria-label="An elliptic curve, and the Helios-383 and Selene-383 cycle"><defs><filter id="gl"><feGaussianBlur stdDeviation="3"/></filter></defs>'
      + '<path d="M30 92h200M120 14v160" stroke="rgba(245,239,230,.12)"/><g filter="url(#gl)" opacity=".7"><path d="' + up + '" stroke="#2BD673" stroke-width="3" fill="none"/><path d="' + dn + '" stroke="#2BD673" stroke-width="3" fill="none"/></g><path d="' + up + '" stroke="#8CFFB8" stroke-width="1.6" fill="none"/><path d="' + dn + '" stroke="#8CFFB8" stroke-width="1.6" fill="none"/>'
      + '<text x="34" y="182" ' + t + ' fill="rgba(245,239,230,.46)">y² = x³ − 3x + b</text>'
      + '<circle cx="340" cy="62" r="40" fill="rgba(43,214,115,.08)" stroke="#2BD673" stroke-width="1.5"/><circle cx="480" cy="62" r="40" fill="rgba(127,233,198,.08)" stroke="#7FE9C6" stroke-width="1.5"/>'
      + '<text x="340" y="58" text-anchor="middle" ' + t + ' fill="#F5EFE6" font-weight="500">Helios-383</text><text x="340" y="76" text-anchor="middle" ' + t + ' fill="rgba(245,239,230,.6)">over F_p</text><text x="480" y="58" text-anchor="middle" ' + t + ' fill="#F5EFE6" font-weight="500">Selene-383</text><text x="480" y="76" text-anchor="middle" ' + t + ' fill="rgba(245,239,230,.6)">over F_q</text>'
      + '<path d="M372 36C395 18 425 18 448 36m-9-1l9 1-1-9" stroke="#8CFFB8" fill="none"/><path d="M448 88C425 106 395 106 372 88m9 1l-9-1 1 9" stroke="#8CFFB8" fill="none"/>'
      + '<text x="410" y="14" text-anchor="middle" ' + t + ' fill="rgba(245,239,230,.6)">has q points</text><text x="410" y="122" text-anchor="middle" ' + t + ' fill="rgba(245,239,230,.6)">has p points</text>'
      + '<rect x="300" y="140" width="220" height="34" rx="8" fill="rgba(255,140,59,.07)" stroke="#FF8C3B" stroke-dasharray="4 4"/><text x="410" y="161" text-anchor="middle" ' + t + ' fill="#FFD9B8">M-383 · key exchange only</text></svg>';
    curvesDrawn = true;
  }
  $('cmp').innerHTML = (D.CMP || []).map(function (r) { return '<div class="r"><span>' + esc(r[0]) + '</span><div class="bb"><div><i data-w="' + (r[3] / r[5] * 48) + '"></i>' + esc(r[1]) + '</div><div class="' + (r[6] ? 'w' : 'n') + '"><i data-w="' + (r[4] / r[5] * 48) + '"></i>' + esc(r[2]) + '</div></div></div>'; }).join('');
  $('ctab').innerHTML = '<tr><th>What</th><th>Value</th><th>Used for, or why</th></tr>' + (D.CURVE || []).map(function (r) { var k = 'curve:' + r[0]; return '<tr' + K(k, r) + '><td>' + esc(r[0]) + tag(k) + '</td><td class="m">' + esc(r[1]) + '</td><td class="q">' + rich(r[2]) + '</td></tr>'; }).join('');
}
var picked = {};
function drawRepos() {
  var since = Date.parse(D.checkedAt);
  $('reposv').innerHTML = D.REPOS.map(function (r, i) {
    var path = repoPath(r[4]), isRepo = /^https:\/\/github\.com\//.test(r[4]) && path, k = 'repo:' + r[0], lv = LIVE && LIVE.repos && LIVE.repos[path];
    var attr = K(k, [r[0], r[1], r[2], r[4]], lv ? lv.pushedAt : null), sel = picked[r[0]] != null && r[3][picked[r[0]]] ? picked[r[0]] : r[3].length - 1, last = r[3][sel];
    var lane = r[3].map(function (e, j) { var ek = 'ev:' + r[0] + ':' + e[0] + ':' + e[1]; return '<button class="' + esc(e[2]) + '" data-l="' + (e[0] / D.LANE.days * 100) + '" data-j="' + j + '" aria-pressed="' + (j === sel) + '" aria-label="' + esc(laneLabel(e[0]) + ': ' + e[1]) + '"' + K(ek, e) + '></button>'; }).join('')
      + [0, Math.round(D.LANE.days / 2), D.LANE.days].map(function (d, n) { return '<span class="tk' + (n === 0 ? ' a' : n === 2 ? ' z' : '') + '" data-l="' + (d / D.LANE.days * 100) + '">' + laneLabel(d) + '</span>'; }).join('');
    var links = isRepo ? '<div class="lks">' + A(r[4] + '/pulls', 'Pull requests ↗') + A(r[4] + '/issues', 'Issues ↗') + A(r[4] + '/commits', 'Commits ↗') + '</div>' : '<div class="lks">' + A(r[4], 'Open ↗') + '</div>';
    var live = '';
    if (lv && lv.pushedAt) { var t = Date.parse(lv.pushedAt), old = nowFn() - t > 14 * 86400000; live = '<p class="lv"><b>' + (t > since ? '<i class="dot"></i>' : '') + 'GitHub now</b><span>Last push to any branch: ' + A(lv.url, (old ? esc(fmtDay(t) + ' ' + new Date(t).getUTCFullYear()) : '<span data-ago="' + t + '">' + ago(t) + '</span>') + ' ↗') + (t > since ? ' · after the last check' : '') + '</span></p>'; }
    return '<div class="repo card" data-i="' + i + '"' + attr + '><div class="hd"><h3>' + A(r[4], esc(r[0])) + tag(k) + '</h3><span class="role">' + esc(r[1]) + '</span></div><p class="state">' + rich(r[2], isRepo ? path : '') + '</p><div class="lane">' + lane + '</div><p class="ev" aria-live="polite"><b>' + laneLabel(last[0]) + '</b>' + rich(last[1], isRepo ? path : '') + '</p>' + links + live + '</div>';
  }).join('');
}
function drawPRs() {
  var since = Date.parse(D.checkedAt);
  $('prtab').innerHTML = '<tr><th>Repository</th><th>Number</th><th>What it is</th><th>State</th><th>Last word</th></tr>' + D.PRS.map(function (p) {
    var id = prId(p[6]), path = repoPath(p[6]), k = 'pr:' + (id || p[0] + p[1]), lv = LIVE && LIVE.prs && LIVE.prs[id], ls = lv ? lv.state + '|' + lv.updatedAt : null;
    var attr = K(k, p, ls), st = '<span class="st ' + esc(p[4]) + '">' + esc(p[3]) + '</span>', note = '';
    if (lv) {
      var ls2 = lv.state === 'open' && lv.draft ? 'draft' : lv.state, up = Date.parse(lv.updatedAt);
      if (ls2 !== coarse(p[3])) { st = '<span class="st ' + (ls2 === 'merged' ? 'done' : ls2 === 'closed' ? 'warn' : ls2 === 'draft' ? 'draft' : 'rev') + '">' + ls2 + '</span>'; note = '<small class="gl"><i class="dot"></i>GitHub now. The last check said: ' + esc(p[3]) + '</small>'; }
      else note = '<small' + (up > since ? ' class="gl"' : '') + '>' + (up > since ? '<i class="dot"></i>' : '') + 'GitHub: updated <span data-ago="' + up + '">' + ago(up) + '</span>' + (up > since ? ', after the last check' : '') + '</small>';
    }
    return '<tr' + attr + '><td class="q">' + (path ? A(GH + path, esc(p[0])) : esc(p[0])) + '</td><td class="m">' + A(p[6], '#' + esc(p[1]) + ' ↗') + tag(k) + '</td><td>' + esc(p[2]) + '</td><td>' + st + note + '</td><td class="q">' + rich(p[5]) + '</td></tr>';
  }).join('');
}
function dayNum(d) { return parseInt(d, 10) + (/Nov/.test(d) ? 0 : /Dec/.test(d) ? 30 : 61); }
function drawChat() {
  var keys = {}; D.CHAT.forEach(function (c) { var k = 'chat:' + c[5] + '|' + c[2] + '|' + c[3]; keys[k] = K(k, c); c._k = k; c._a = keys[k]; });
  $('ctabs').innerHTML = Object.keys(D.CHAN).map(function (k) {
    var rows = D.CHAT.filter(function (c) { return k === 'all' || c[0] === k; }), nf = rows.filter(function (c) { return fresh.has(c._k); }).length;
    return '<button role="tab" aria-selected="' + (k === chan) + '" data-k="' + esc(k) + '">' + esc(D.CHAN[k]) + '<i>' + rows.length + (nf ? ' <span class="n">+' + nf + '</span>' : '') + '</i></button>';
  }).join('');
  var rows = D.CHAT.filter(function (c) { return chan === 'all' || c[0] === chan; }).slice().sort(function (a, b) { return dayNum(a[1]) - dayNum(b[1]) || a[2].localeCompare(b[2]); }), h = '', day = '';
  rows.forEach(function (c) {
    if (c[1] !== day) { day = c[1]; h += '<div class="day mono">' + esc(day) + ' 2026 · UTC</div>'; }
    var who = PER[c[3]] ? '<a href="#p-' + PER[c[3]] + '">' + esc(c[3]) + '</a>' : esc(c[3]);
    h += '<div class="msg"' + c._a + '><span class="t">' + esc(c[2]) + '</span><span class="w">' + who + (chan === 'all' ? '<small>' + esc(D.CHAN[c[0]] || '') + '</small>' : '') + '</span><span class="x">' + rich(c[4]) + tag(c._k) + '</span>' + A(c[5], '↗') + '</div>';
  });
  $('logv').innerHTML = h;
  Array.prototype.forEach.call($('logv').querySelectorAll('.msg>a'), function (a) { a.setAttribute('aria-label', 'Open the original messages'); });
}
function drawPeople() {
  $('peoplev').innerHTML = D.PEOPLE.map(function (p) {
    var k = 'per:' + p[0];
    return '<div class="per card" id="p-' + slug(p[0]) + '"' + K(k, p) + '><div class="nm"><b>' + (p[1] ? A(GH + p[1], esc(p[0])) : esc(p[0])) + tag(k) + '</b><span>' + esc(p[2]) + '</span></div><p>' + rich(p[3]) + '</p><div class="lk">' + (p[1] ? A(GH + p[1], 'github.com/' + esc(p[1]) + ' ↗') : '<span>GitHub not checked</span>') + A(p[4], 'latest ↗') + '</div></div>';
  }).join('');
  $('sigv').innerHTML = D.SIGNALS.map(function (s) { var k = 'sig:' + s[0] + s[1]; return '<li' + K(k, s) + '><span class="d mono">' + esc(s[0]) + '</span>' + A(s[3], esc(s[1]) + ' ↗') + '<span>' + esc(s[2]) + tag(k) + '</span></li>'; }).join('');
}
/* sizes and positions are set here, not in style attributes, so the site can run without inline styles */
function applyGeom(root) {
  Array.prototype.forEach.call(root.querySelectorAll('[data-f]'), function (e) { e.style.flex = e.getAttribute('data-f'); });
  Array.prototype.forEach.call(root.querySelectorAll('[data-l]'), function (e) { e.style.left = e.getAttribute('data-l') + '%'; });
  Array.prototype.forEach.call(root.querySelectorAll('[data-w]'), function (e) { e.style.width = e.getAttribute('data-w') + '%'; });
}

/* ---------- header and clock ---------- */
function drawClock() {
  if (!D) return;
  var t = Date.parse(D.checkedAt), ageH = (nowFn() - t) / 3600000, late = ageH > STALE_H, chip = $('livechip'), offline = !!loadError;
  var s = 'Last check <b>' + fmtUTC(t) + '</b> · <span>' + ago(t) + '</span>';
  if (late) s += ' · <span class="late">the daily check is late</span>';
  if (LIVE && liveAt) s += ' · <span class="gl">GitHub read ' + ago(liveAt) + '</span>';
  if (D.HEAD && D.HEAD.status) s += ' · ' + esc(D.HEAD.status);
  $('asof').innerHTML = s;
  chip.className = 'chip live' + (offline ? ' off' : late ? ' stale' : '') + (chip.classList.contains('bump') ? ' bump' : '');
  $('livetxt').textContent = offline ? 'Offline · last copy' : (late ? 'Check late · ' : 'Checked ') + ago(t);
  chip.title = 'Last check ' + fmtUTC(t) + (LIVE ? '. GitHub read ' + fmtUTC(liveAt) : '. Live GitHub reading not available');
  var nx = (D.MEET || []).map(function (m) { return [Date.parse(m.at), m]; }).filter(function (m) { return until(m[0]) !== ''; }).sort(function (a, b) { return a[0] - b[0]; })[0], el = $('next');
  if (nx) { el.hidden = false; el.href = nx[1].href || '#'; el.textContent = nx[1].name + ' · ' + until(nx[0]); el.title = fmtUTC(nx[0]); } else el.hidden = true;
  $('footcheck').textContent = 'Last check: ' + fmtUTC(t) + '.';
  $('footlive').textContent = LIVE ? 'GitHub was last read at ' + fmtUTC(liveAt) + (LIVE.partial ? ', with some readings missing.' : '.') : 'The live GitHub reading is not available right now, so only the daily check is shown.';
  Array.prototype.forEach.call(document.querySelectorAll('[data-ago]'), function (e) { e.textContent = ago(+e.getAttribute('data-ago')); });
}
function drawDelta() {
  var el = $('delta'), n = 0, u = 0; fresh.forEach(function (v) { if (v === 'new') n++; else u++; });
  if (!n && !u) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = '<i class="dot"></i>' + [n ? n + ' new' : '', u ? u + ' updated' : ''].filter(Boolean).join(', ') + ' ' + esc(baseLabel) + '<a href="#" id="firstnew">Show the first</a>';
}

/* ---------- render ---------- */
function render() {
  var prev = cur, prevL = curL;
  if (firstRender) { var seen = readSeen(); if (seen) { base = new Map(Object.keys(seen.keys).map(function (k) { return [k, seen.keys[k]]; })); baseL = null; baseLabel = 'since your last visit on ' + fmtDay(seen.at) + '.'; } }
  else { base = prev; baseL = prevL; baseLabel = 'since you opened this page.'; }
  cur = new Map(); curL = new Map(); round = new Set();
  buildIndex();
  drawHead(); drawTiles(); drawChoices(); drawPoll(); drawTargets(); drawProps(); drawCurves(); drawRepos(); drawPRs(); drawChat(); drawPeople();
  applyGeom(document); drawClock(); drawDelta();
  if (!firstRender && round.size) {
    var chip = $('livechip'); chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump');
    var n = 0, u = 0; round.forEach(function (k) { if (fresh.get(k) === 'new') n++; else u++; });
    $('announce').textContent = 'Page updated: ' + [n ? n + ' new' : '', u ? u + ' changed' : ''].filter(Boolean).join(', ') + '.';
  }
  setTimeout(function () { round = new Set(); }, 6000); /* later redraws of a section do not pulse again */
  if (firstRender) {
    firstRender = false;
    if (location.hash.length > 1) { var t = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t) t.scrollIntoView(); }
    watchNav();
  }
}
function readSeen() { try { var s = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null'); return s && s.keys && s.at ? s : null; } catch (e) { return null; } }
function saveSeen() { if (!D || !cur.size) return; try { var o = {}; cur.forEach(function (v, k) { o[k] = v; }); localStorage.setItem(SEEN_KEY, JSON.stringify({ at: nowFn(), checkedAt: D.checkedAt, keys: o })); } catch (e) { /* storage can be unavailable; the page works without it */ } }

/* ---------- data ---------- */
function valid(d) { return d && d.schema === 1 && d.checkedAt && !isNaN(Date.parse(d.checkedAt)) && ['STEPS', 'TILES', 'CHOICES', 'POLL', 'WHEN', 'TARGETS', 'PROPS', 'REPOS', 'PRS', 'CHAT', 'PEOPLE', 'SIGNALS'].every(function (k) { return Array.isArray(d[k]); }) && d.CHAN && d.LANE; }
function getText(url) { return fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }); }
var busy = false;
function refresh() {
  if (busy) return Promise.resolve(); busy = true; lastTry = nowFn();
  return Promise.all([
    getText(STATUS_URL).then(function (t) { return { t: t }; }, function (e) { return { e: e }; }),
    getText(LIVE_URL).then(function (t) { return { t: t }; }, function (e) { return { e: e }; })
  ]).then(function (res) {
    var changed = false, s = res[0], l = res[1];
    if (s.t != null) {
      var d = null; try { d = JSON.parse(s.t); } catch (e) { d = null; }
      if (valid(d)) { loadError = ''; if (s.t !== statusText) { statusText = s.t; D = d; changed = true; } }
      else loadError = 'The data file could not be read.';
    } else loadError = 'The data file could not be loaded (' + s.e.message + ').';
    if (l.t != null) {
      var v = null; try { v = JSON.parse(l.t); } catch (e) { v = null; }
      if (v && v.ok && v.at) { var sig = JSON.stringify([v.prs, v.repos, v.release]); liveAt = Date.parse(v.at); if (sig !== liveSig) { liveSig = sig; LIVE = v; changed = true; } }
    }
    busy = false;
    if (!D) { showError(); return; }
    hideError();
    if (changed) render(); else drawClock();
  });
}
function showError() { var a = $('asof'); a.innerHTML = ''; var box = $('errbox'); if (!box) { box = document.createElement('p'); box.id = 'errbox'; box.className = 'err'; a.parentNode.insertBefore(box, a.nextSibling); } box.innerHTML = esc(loadError || 'The data file could not be loaded.') + '<button type="button" id="retry">Try again</button>'; $('livechip').className = 'chip live off'; $('livetxt').textContent = 'No data'; }
function hideError() { var b = $('errbox'); if (b) b.parentNode.removeChild(b); }

/* ---------- interaction ---------- */
function watchNav() {
  var links = {}, nav = $('loc');
  Array.prototype.forEach.call(nav.querySelectorAll('a'), function (a) { links[a.getAttribute('href').slice(1)] = a; });
  if (!('IntersectionObserver' in window)) return;
  var vis = {}, ids = Object.keys(links);
  function mark() {
    var on = null; ids.forEach(function (id) { if (!on && vis[id]) on = id; });
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) on = ids[ids.length - 1];
    ids.forEach(function (id) { if (id === on) links[id].setAttribute('aria-current', 'true'); else links[id].removeAttribute('aria-current'); });
    if (on) { var a = links[on], l = a.offsetLeft - nav.offsetLeft; if (l < nav.scrollLeft || l + a.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = Math.max(0, l - 40); }
  }
  var io = new IntersectionObserver(function (es) { es.forEach(function (e) { vis[e.target.id] = e.isIntersecting; }); mark(); }, { rootMargin: '-64px 0px -55% 0px' });
  var tick = 0; window.addEventListener('scroll', function () { if (tick) return; tick = setTimeout(function () { tick = 0; mark(); }, 120); }, { passive: true });
  Object.keys(links).forEach(function (id) { var s = $(id); if (s) io.observe(s); });
}
document.addEventListener('click', function (e) {
  var t = e.target, b;
  if (t.id === 'retry') { refresh(); return; }
  if (t.id === 'firstnew') { e.preventDefault(); var f = document.querySelector('main [data-fresh], .tiles [data-fresh], .steps [data-fresh]'); if (f) { var m = f.closest('.logv'); (m || f).scrollIntoView({ block: 'center' }); if (m) m.scrollTop = Math.max(0, f.offsetTop - 60); } return; }
  b = t.closest ? t.closest('.lane button') : null;
  if (b) { var c = b.closest('.repo'), r = D.REPOS[+c.getAttribute('data-i')], ev = r[3][+b.getAttribute('data-j')], path = repoPath(r[4]); picked[r[0]] = +b.getAttribute('data-j'); Array.prototype.forEach.call(c.querySelectorAll('.lane button'), function (x) { x.setAttribute('aria-pressed', x === b); }); c.querySelector('.ev').innerHTML = '<b>' + laneLabel(ev[0]) + '</b>' + rich(ev[1], /^https:\/\/github\.com\//.test(r[4]) ? path : ''); return; }
  b = t.closest ? t.closest('#ctabs button') : null;
  if (b) { chan = b.getAttribute('data-k'); drawChat(); $('logv').scrollTop = 0; }
});
document.addEventListener('visibilitychange', function () { if (document.hidden) saveSeen(); else if (nowFn() - lastTry > 60000) refresh(); });
window.addEventListener('pagehide', saveSeen);
window.addEventListener('online', function () { refresh(); });
setInterval(function () { if (!document.hidden) refresh(); }, POLL_MS);
setInterval(function () { if (D && !document.hidden) drawClock(); }, TICK_MS);
setInterval(function () { if (D && !document.hidden) { drawTargets(); drawWhen(); applyGeom($('targets')); } }, 15 * 60 * 1000);

/* a handle for tests and for the curious: __tease.refresh() re-reads the data now */
window.__tease = { refresh: refresh, state: function () { return { checkedAt: D && D.checkedAt, live: !!LIVE, fresh: fresh.size, round: round.size, error: loadError }; }, setNow: function (f) { nowFn = f || Date.now; } };
refresh();
})();
