'use strict';
/* open-holidays-calendar explorer. All dates come from docs/data.js, which tools/build-docs-data.mjs
   generates from the package engine. The page keeps no holiday rules of its own and uses no network. */
const $ = (s, r = document) => r.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const U = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const ds = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
const addD = (d, n) => new Date(d.getTime() + n * 864e5);
const pd = s => { const [y, m, d] = s.split('-').map(Number); return U(y, m, d); };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const D = (typeof window !== 'undefined' && window.OHC_DATA) || (typeof globalThis !== 'undefined' && globalThis.OHC_DATA);
const C = D.countries, YEARS = D.years, S = D.strings;
const hasYear = y => YEARS.includes(y);
const subName = (cc, sub) => C[cc].s[sub.slice(cc.length + 1)] || sub;
const subKeys = cc => Object.keys(C[cc].s).map(k => cc + '-' + k);

/* All entries of a country and year: {date,name,local,rule,subs:null|[..],except:[..]} */
function entries(cc, y) {
  return (C[cc].y[y] || []).map(e => ({
    date: y + '-' + e[0], name: S[e[1]], local: S[e[2]], rule: S[e[3]],
    subs: e[4] ? e[4].split(',').map(k => cc + '-' + k) : null,
    except: e[5] ? e[5].split(',').map(k => cc + '-' + k) : []
  }));
}
const applies = (h, sub) => h.subs ? !!sub && h.subs.includes(sub) : !(sub && h.except.includes(sub));

const cache = {};
function holidays(cc, sub, y) { // -> Map ISO date -> [{name,local,rule,scope}]
  const key = cc + '|' + sub + '|' + y; if (cache[key]) return cache[key];
  const m = new Map();
  entries(cc, y).forEach(h => {
    if (!applies(h, sub)) return;
    const x = { name: h.name, local: h.local, rule: h.rule, scope: h.subs ? 'regional (' + subName(cc, sub) + ')' : 'nationwide' };
    (m.get(h.date) || m.set(h.date, []).get(h.date)).push(x);
  });
  return cache[key] = m;
}
function schoolBreaks(cc, sub, y) {
  if (!sub) return [];
  return D.school.filter(w => w[0] === sub && (+w[2].slice(0, 4) === y || +w[3].slice(0, 4) === y)).map(w => ({ n: w[1], a: w[2], b: w[3] }));
}
const isWE = d => C[st.cc].w.includes(d.getUTCDay());
function holOn(cc, sub, d) { const y = d.getUTCFullYear(); return hasYear(y) ? holidays(cc, sub, y).get(ds(d)) || [] : []; }

/* ---- UI state ---- */
const st = { cc: 'DE', sub: 'DE-BY', y: new Date().getFullYear() };
if (!hasYear(st.y)) st.y = YEARS[YEARS.length - 1];
const opt = (v, t, sel) => '<option value="' + v + '"' + (sel ? ' selected' : '') + '>' + t + '</option>';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function fillSel() {
  $('#cc').innerHTML = Object.keys(C).map(k => opt(k, k + ' · ' + C[k].n, k === st.cc)).join('');
  const subs = subKeys(st.cc);
  if (!subs.includes(st.sub)) st.sub = subs[0] || '';
  $('#sub').innerHTML = subs.length ? subs.map(k => opt(k, k + ' · ' + subName(st.cc, k), k === st.sub)).join('') : opt('', '— nationwide only —');
  $('#sub').disabled = !subs.length;
  $('#yr').innerHTML = YEARS.map(y => opt(y, y, y === st.y)).join('');
  const wk = $('#wknote'); if (wk) wk.textContent = 'Weekend in ' + st.cc + ': ' + C[st.cc].w.map(i => DOW[i]).join('/') + '.';
}

function renderHeat() {
  const y = st.y, hm = holidays(st.cc, st.sub, y), br = schoolBreaks(st.cc, st.sub, y);
  const inBreak = d => br.find(b => d >= b.a && d <= b.b);
  let h = '', nHol = 0, nBiz = 0, nSch = 0;
  for (let m = 1; m <= 12; m++) {
    const first = U(y, m, 1), dim = U(y, m + 1, 0).getUTCDate(), off = (first.getUTCDay() + 6) % 7;
    h += '<div class="month"><h3>' + MON[m - 1] + '</h3><div class="grid">' + ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => '<i class="dh">' + x + '</i>').join('') + '<i></i>'.repeat(off);
    for (let d = 1; d <= dim; d++) {
      const dt = U(y, m, d), s = ds(dt), hs = hm.get(s), we = isWE(dt), sb = inBreak(s);
      let c = 'biz';
      if (hs) c = hs.some(x => x.scope === 'nationwide') ? 'ph' : 'sh'; else if (we) c = 'we'; else if (sb) c = 'sb';
      if (hs && !we) nHol++; if (!hs && !we) nBiz++; if (sb) nSch++;
      h += '<button class="c ' + c + (sb && hs ? ' sbo' : '') + '" data-d="' + s + '">' + d + '</button>';
    }
    h += '</div></div>';
  }
  $('#heat').innerHTML = h;
  $('#stats').innerHTML = '<b>' + st.cc + (st.sub ? '/' + st.sub : '') + ' ' + y + '</b>: ' + hm.size + ' holiday dates (' + nHol + ' on weekdays) · ' + nBiz + ' business days · ' + nSch + ' school-break days';
  inspect(ds(U(y, 1, 1)));
}
function inspect(s) {
  const d = pd(s), hs = holOn(st.cc, st.sub, d), sb = schoolBreaks(st.cc, st.sub, d.getUTCFullYear()).filter(b => s >= b.a && s <= b.b);
  let h = '<h4>' + DOW[d.getUTCDay()] + ' ' + s + '</h4>';
  if (!hs.length) h += '<p>' + (isWE(d) ? '<span class="tg we">Weekend</span>' : '<span class="tg biz">Business day</span>') + '</p>';
  hs.forEach(x => h += '<p><span class="tg ' + (x.scope === 'nationwide' ? 'ph' : 'sh') + '">' + (x.scope === 'nationwide' ? 'Public holiday' : 'Subdivision holiday') + '</span><br><b>' + esc(x.name) + '</b><br>Local: ' + esc(x.local) + '<br>Rule: <code>' + esc(x.rule) + '</code><br>Scope: ' + esc(x.scope) + '</p>');
  if (hs.length && isWE(d)) h += '<p class="dim">Falls on a weekend.</p>';
  sb.forEach(b => h += '<p><span class="tg sb">School break</span> ' + esc(b.n) + ' ' + b.a + ' → ' + b.b + '</p>');
  $('#insp').innerHTML = h;
}

function renderMatrix() {
  const cc = $('#mcc').value, y = st.y, subs = subKeys(cc);
  const rows = new Map();
  entries(cc, y).forEach(h => {
    const k = h.name + '|' + h.rule;
    if (!rows.has(k)) rows.set(k, { h, set: new Set() });
    subs.forEach(s => { if (applies(h, s)) rows.get(k).set.add(s); });
  });
  let t = '<table><thead><tr><th>Holiday</th><th>Rule</th>' + subs.map(k => '<th title="' + esc(subName(cc, k)) + '">' + esc(k.slice(cc.length + 1)) + '</th>').join('') + '</tr></thead><tbody>';
  [...rows.values()].forEach(r => t += '<tr><td>' + esc(r.h.name) + '<small> ' + esc(r.h.local) + ' · ' + r.h.date.slice(5) + '</small></td><td><code>' + esc(r.h.rule) + '</code></td>' + subs.map(k => r.set.has(k) ? '<td class="y">✓</td>' : '<td class="n">—</td>').join('') + '</tr>');
  t += '</tbody><tfoot><tr><th colspan="2">Total holiday dates ' + y + '</th>' + subs.map(k => '<th>' + holidays(cc, k, y).size + '</th>').join('') + '</tr></tfoot></table>';
  $('#matrix').innerHTML = t;
}

/* ---- SLA calculator ---- */
function calc() {
  const cc = st.cc, sub = st.sub, s0 = $('#sd').value, mode = $('#mode').value;
  if (!s0) return;
  const start = pd(s0); let end, from = start;
  if (mode === 'plus') {
    let n = Math.max(0, Math.min(5000, parseInt($('#nb').value, 10) || 0)); end = start;
    while (n > 0) { end = addD(end, 1); if (!isWE(end) && !holOn(cc, sub, end).length) n--; }
    from = addD(start, 1);
  } else { if (!$('#ed').value) return; end = pd($('#ed').value); }
  if (end < from) { $('#calcout').innerHTML = mode === 'plus' ? '<p>Target = start date: <b>' + ds(start) + '</b></p>' : '<p class="dim">End date is before start date.</p>'; return; }
  const rn = $('#rangenote'); if (rn) rn.textContent = hasYear(from.getUTCFullYear()) && hasYear(end.getUTCFullYear()) ? '' : 'Holidays outside ' + YEARS[0] + '–' + YEARS[YEARS.length - 1] + ' are not on this page and are not counted; use the package for other years.';
  let cal = 0, we = 0, biz = 0; const skipped = [];
  for (let d = from; d <= end; d = addD(d, 1)) {
    cal++;
    if (isWE(d)) we++;
    else { const hs = holOn(cc, sub, d); if (hs.length) skipped.push([ds(d), hs]); else biz++; }
  }
  $('#calcout').innerHTML = '<div class="kpis"><div><b>' + cal + '</b>calendar days</div><div><b>' + we + '</b>weekend days</div><div class="a"><b>' + skipped.length + '</b>holidays excluded</div><div class="e"><b>' + biz + '</b>net business days</div></div>' +
    '<p>' + (mode === 'plus' ? 'SLA target completion: ' : 'Range end: ') + '<b class="sky">' + DOW[end.getUTCDay()] + ' ' + ds(end) + '</b> <span class="dim">(' + st.cc + (sub ? '/' + sub : '') + ', ' + ds(from) + ' → ' + ds(end) + ')</span></p>' +
    (skipped.length ? '<ul>' + skipped.map(([d, hs]) => '<li><code>' + d + '</code> ' + esc(hs.map(x => x.name).join(' / ')) + ' <span class="dim">' + esc(hs[0].scope) + '</span></li>').join('') + '</ul>' : '<p class="dim">No weekday holidays in range.</p>');
}

/* ---- Snippets ---- */
const SN = {
  'Node ESM': "// git clone https://github.com/Shadojus/open-holidays-calendar\nimport { holidaysForYear, addBusinessDays } from './open-holidays-calendar/src/index.mjs';\n\nconst list = holidaysForYear('DE', { year: 2026, subdivision: 'DE-BY' });\nconsole.log(list.map(h => h.date + ' ' + h.name));\nconsole.log(addBusinessDays('2026-12-18', 5, 'DE', { subdivision: 'DE-BY' }));",
  'CLI': "git clone https://github.com/Shadojus/open-holidays-calendar\ncd open-holidays-calendar\nnode src/cli.mjs holidays DE 2026 --subdivision DE-BY\nnode src/cli.mjs between 2026-12-18 2027-01-08 DE --subdivision DE-BY\nnode src/cli.mjs add 2026-12-18 5 DE --subdivision DE-BY",
  'HTTP REST': "# node src/server.mjs  (127.0.0.1:3000)\ncurl 'http://127.0.0.1:3000/v1/holidays/DE/2026?subdivision=DE-BY'\ncurl 'http://127.0.0.1:3000/v1/business-days/between?country=DE&subdivision=DE-BY&startDate=2026-12-18&endDate=2027-01-08'",
  'MCP stdio': '{\n  "mcpServers": {\n    "holidays": {\n      "command": "node",\n      "args": ["/path/to/open-holidays-calendar/src/mcp.mjs"]\n    }\n  }\n}',
  'Python': "# git clone https://github.com/Shadojus/open-holidays-calendar\n# pip install ./open-holidays-calendar/python\nfrom shadojus_holidays_calendar import holidays_for_year, add_business_days\n\nfor h in holidays_for_year('DE', year=2026, subdivision='DE-BY'):\n    print(h['date'], h['name'])\nprint(add_business_days('2026-12-18', 5, 'DE', subdivision='DE-BY'))"
};
function renderSnip(k) {
  $('#tabs').innerHTML = Object.keys(SN).map(n => '<button class="tab' + (n === k ? ' on' : '') + '" data-k="' + n + '">' + n + '</button>').join('');
  $('#code').textContent = SN[k]; $('#copy').dataset.k = k;
}

/* ---- Wire up ---- */
function all() { fillSel(); renderHeat(); renderMatrix(); calc(); }
if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', () => {
  $('#mcc').innerHTML = Object.keys(C).filter(k => subKeys(k).length).map(k => opt(k, k + ' · ' + C[k].n, k === 'DE')).join('');
  const t = ds(U(st.y, 12, 18)); $('#sd').value = t; $('#ed').value = hasYear(st.y + 1) ? ds(U(st.y + 1, 1, 8)) : ds(U(st.y, 12, 31));
  all(); renderSnip('Node ESM');
  $('#cc').onchange = e => { st.cc = e.target.value; st.sub = ''; all(); };
  $('#sub').onchange = e => { st.sub = e.target.value; renderHeat(); calc(); };
  $('#yr').onchange = e => { st.y = +e.target.value; renderHeat(); renderMatrix(); };
  $('#mcc').onchange = renderMatrix;
  $('#heat').onmouseover = $('#heat').onclick = e => { const b = e.target.closest('.c'); if (b) inspect(b.dataset.d); };
  ['sd', 'ed', 'mode', 'nb'].forEach(i => $('#' + i).addEventListener('input', () => { $('#edw').hidden = $('#mode').value === 'plus'; $('#nbw').hidden = $('#mode').value !== 'plus'; calc(); }));
  $('#nbw').hidden = true;
  $('#tabs').onclick = e => { const b = e.target.closest('.tab'); if (b) renderSnip(b.dataset.k); };
  $('#copy').onclick = () => { const b = $('#copy'); (navigator.clipboard ? navigator.clipboard.writeText($('#code').textContent) : Promise.reject()).then(() => b.textContent = 'Copied', () => b.textContent = 'Select & copy'); setTimeout(() => b.textContent = 'Copy', 1500); };
});
if (typeof module !== 'undefined') module.exports = { holidays, entries, schoolBreaks, C };
