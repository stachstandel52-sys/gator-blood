// Gator Blood · BB turn probe trainer. Layout and replayer modelled on the coach's Turn Raise IP Trainer.
// Data: data.json = CoinPoker hands (BB vs open, flop checked through) + GTO Wizard BB turn node.
// Nothing tells the player what he did or whether it was a mistake until he has answered.
const RANKS = 'AKQJT98765432';
const SUITS = { s: '♠', h: '♥', d: '♦', c: '♣' };
const fmt = x => String(Math.round(x * 100) / 100);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function cellName(i, j) { return i === j ? RANKS[i] + RANKS[j] : (i < j ? RANKS[i] + RANKS[j] + 's' : RANKS[j] + RANKS[i] + 'o'); }
function handClass([a, b]) { let r1 = a[0], r2 = b[0]; if (RANKS.indexOf(r1) > RANKS.indexOf(r2)) [r1, r2] = [r2, r1]; return r1 === r2 ? r1 + r2 : r1 + r2 + (a[1] === b[1] ? 's' : 'o'); }
const comboTxt = c => c ? c.replace(/(.)([shdc])/g, (m, r, s) => (r === 'T' ? '10' : r) + SUITS[s]) : '';

// Answer buttons: check or a bet size family
const GROUPS = ['check', 'small', 'medium', 'big'];
const LBL = { check: 'Check', small: 'Bet small', medium: 'Bet medium', big: 'Bet big' };
const SUBL = { check: '', small: '≤ 33% pot', medium: '50–83% pot', big: '100%+ / all-in' };
function groupOf(name) {
  if (/^Check/.test(name)) return 'check';
  if (/^Allin/.test(name)) return 'big';
  const p = +((name.match(/\(([\d.]+)%\)/) || [])[1] || 0);
  return p <= 40 ? 'small' : p <= 90 ? 'medium' : 'big';
}
function agg(names, f) { const a = { check: 0, small: 0, medium: 0, big: 0 }; names.forEach((n, i) => a[groupOf(n)] += f[i] || 0); for (const k in a) a[k] = +a[k].toFixed(1); return a; }
function grade(a, pick) { const v = a[pick], m = Math.max(...GROUPS.map(g => a[g])); if (v >= m - 0.05 || v >= 50) return 'g'; if (v >= 15) return 'm'; return 'b'; }

// ---------- Replayer: replays the hand up to the turn decision ----------
function seatPos(i, n) { const a = Math.PI / 2 + 2 * Math.PI * i / n; return { x: 50 + 44 * Math.cos(a), y: 50 + 40 * Math.sin(a) }; }
function chipPos(i, n) { const a = Math.PI / 2 + 2 * Math.PI * i / n; return { x: 50 + 27 * Math.cos(a), y: 50 + 23 * Math.sin(a) }; }
function cardFace(c, big) { return `<span class="rc ${'hd'.includes(c[1]) ? 'red' : ''}${big ? ' big' : ''}">${c[0] === 'T' ? '10' : c[0]}<i>${SUITS[c[1]]}</i></span>`; }

function buildSteps(H) {
  const st = [], seat = {};
  const order = ['UTG', 'UTG1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
  const P = H.players.slice().sort((a, b) => order.indexOf(a.pos) - order.indexOf(b.pos));
  P.forEach(p => seat[p.pos] = { stack: p.stack, bet: 0, fold: false, hero: p.hero });
  let pot = 0, board = [];
  const involved = new Set(H.streets.slice(1).flatMap(s => s.actions.map(a => a.p)));
  const snap = (msg, who, extra = {}) => st.push(Object.assign({ seats: JSON.parse(JSON.stringify(seat)), pot: +pot.toFixed(2), board: board.slice(), msg, who }, extra));
  P.forEach(p => { seat[p.pos].stack -= H.ante; pot += H.ante; });
  if (seat.SB) { seat.SB.bet = 0.5; seat.SB.stack -= 0.5; }
  if (seat.BB) { seat.BB.bet = 1; seat.BB.stack -= 1; }
  snap(`Antes ${fmt(H.ante)} bb, SB 0.5 bb, BB 1 bb. You are dealt ${comboTxt(H.hero.join(''))} in the BB.`, null, { street: 'Preflop' });
  const name = p => p === 'BB' ? 'You (BB)' : p;
  const apply = a => {
    const s = seat[a.p];
    if (a.a === 'folds') { s.fold = true; return `${name(a.p)} fold`; }
    if (a.a === 'checks') return `${name(a.p)} check`;
    if (a.a === 'calls') { s.stack -= a.amt; s.bet += a.amt; return `${name(a.p)} call ${fmt(a.amt)} bb`; }
    if (a.a === 'raises') { s.stack -= a.amt - s.bet; s.bet = a.amt; return `${name(a.p)} ${board.length ? 'raise' : 'open'} to ${fmt(a.amt)} bb`; }
    if (a.a === 'bets') { s.stack -= a.amt; s.bet += a.amt; return `${name(a.p)} bet ${fmt(a.amt)} bb`; }
    if (a.a === 'all-in') { s.stack -= a.amt; s.bet += a.amt; return `${name(a.p)} all-in ${fmt(s.bet)} bb`; }
    return `${name(a.p)} ${a.a}`;
  };
  const collect = () => { for (const p in seat) { pot += seat[p].bet; seat[p].bet = 0; } };
  for (const s of H.streets) {
    if (s.street === 'Preflop') { for (const a of s.actions) { const t = apply(a); snap(t, a.p, { fast: a.a === 'folds' && !involved.has(a.p) }); } continue; }
    collect(); board = board.concat(s.cards);
    snap(`${s.street} ${s.cards.map(c => comboTxt(c)).join(' ')} · pot ${fmt(pot)} bb`, null, { street: s.street, deal: true });
    if (s.street === 'Turn') break; // stop before his turn action
    for (const a of s.actions) snap(apply(a), a.p);
  }
  const last = st[st.length - 1]; last.decision = true;
  last.msg += ' · you act first: check or bet?';
  return st;
}

function Replayer(el, H, onDecision) {
  const ST = buildSteps(H); let k = 0;
  const seats = Object.keys(ST[0].seats), n = seats.length, hi = seats.indexOf('BB');
  el.innerHTML = `<div class="rp"><div class="felt"><div class="rp-pot"></div><div class="rp-board"></div><div class="rp-street"></div></div><div class="rp-seats"></div></div>
  <div class="rp-msg"></div>
  <div class="rp-ctl"><button class="btn" data-k="first" title="Start">⏮</button><button class="btn" data-k="prev" title="Previous action (left arrow)">◀ Previous</button><button class="btn primary" data-k="next" title="Next action (right arrow)">Next ▶</button><button class="btn" data-k="last" title="Go to the decision">Turn decision ⏭</button></div><div class="small" style="text-align:center;margin:-2px 0 6px">Use the ← → keys to step back and forth.</div>
  <ol class="rp-log"></ol>`;
  const $q = q => el.querySelector(q);
  function draw() {
    const S = ST[k];
    $q('.rp-pot').innerHTML = `Pot <b>${fmt(S.pot)} bb</b>`;
    $q('.rp-board').innerHTML = S.board.map(c => cardFace(c, true)).join('');
    const stl = ST.slice(0, k + 1).reverse().find(x => x.street); $q('.rp-street').textContent = stl ? stl.street : '';
    let h = '';
    seats.forEach((p, j) => {
      const i = (j - hi + n) % n, sp = seatPos(i, n), cp = chipPos(i, n), z = S.seats[p];
      const me = z.hero, vil = p === H.villain, act = S.who === p;
      const cards = z.fold ? '' : me ? cardFace(H.hero[0]) + cardFace(H.hero[1]) : '<span class="rc back"></span><span class="rc back"></span>';
      h += `<div class="st${z.fold ? ' fold' : ''}${me ? ' me' : ''}${vil ? ' vil' : ''}${act ? ' act' : ''}" style="left:${sp.x}%;top:${sp.y}%"><div class="sc">${cards}</div><div class="sn"><b>${p}${me ? ' · you' : ''}</b><span>${fmt(Math.max(0, z.stack))} bb</span></div>${p === 'BTN' ? '<i class="dealer">D</i>' : ''}</div>`;
      if (z.bet > 0) h += `<div class="chip" style="left:${cp.x}%;top:${cp.y}%">${fmt(z.bet)}</div>`;
    });
    $q('.rp-seats').innerHTML = h;
    $q('.rp-msg').innerHTML = (S.decision ? '<b>Decision: </b>' : '') + esc(S.msg);
    $q('.rp-msg').classList.toggle('dec', !!S.decision);
    $q('.rp-log').innerHTML = ST.slice(1, k + 1).filter(x => !x.fast).map(x => `<li class="${x.deal ? 'deal' : ''}">${esc(x.msg.replace(/ · you act first.*$/, ''))}</li>`).join('');
    if (S.decision && onDecision) onDecision();
  }
  const next = () => { if (k >= ST.length - 1) return; k++; while (k < ST.length - 1 && ST[k].fast) k++; draw(); };
  const prev = () => { if (k <= 0) return; k--; while (k > 0 && ST[k].fast) k--; draw(); };
  el.querySelectorAll('.rp-ctl button').forEach(b => b.onclick = () => { const t = b.dataset.k; if (t === 'first') { k = 0; draw(); } else if (t === 'prev') prev(); else if (t === 'next') next(); else { k = ST.length - 1; draw(); } });
  if (window.__rpKey) document.removeEventListener('keydown', window.__rpKey);
  window.__rpKey = e => { if (e.target.closest && e.target.closest('input,textarea')) return; if (e.key === 'ArrowRight') { e.preventDefault(); next(); } else if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); } };
  document.addEventListener('keydown', window.__rpKey);
  draw();
  return { toEnd: () => { k = ST.length - 1; draw(); } };
}
const RP_CSS = `
.rp{position:relative;width:100%;max-width:720px;aspect-ratio:16/10;margin:4px auto 6px}
.felt{position:absolute;inset:9% 7%;border-radius:999px;background:radial-gradient(ellipse at 50% 40%,#2f7a52,#1d5238 70%,#163f2b);box-shadow:inset 0 0 0 8px #3b2a1c,inset 0 0 0 11px #59412b,0 10px 30px rgba(0,0,0,.35)}
.rp-pot{position:absolute;left:50%;top:30%;transform:translate(-50%,-50%);color:#fff;font-size:14px;background:rgba(0,0,0,.35);padding:3px 10px;border-radius:999px;white-space:nowrap}
.rp-board{position:absolute;left:50%;top:53%;transform:translate(-50%,-50%);display:flex;gap:5px}
.rp-street{position:absolute;left:50%;top:74%;transform:translateX(-50%);color:rgba(255,255,255,.65);font:700 11px/1 monospace;letter-spacing:.12em;text-transform:uppercase}
.rc{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;width:30px;height:42px;border-radius:5px;background:#fff;color:#111;font:800 15px/1 system-ui,sans-serif;box-shadow:0 1px 3px rgba(0,0,0,.4);margin:0 1px}
.rc i{font-style:normal;font-size:14px;line-height:1}
.rc.red{color:#d0222b}
.rc.big{width:42px;height:58px;font-size:20px}.rc.big i{font-size:19px}
.rc.back{background:repeating-linear-gradient(45deg,#7a1f2b 0 4px,#93303c 4px 8px);border:2px solid #fff}
.st{position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:2px;transition:opacity .2s}
.st .sc{display:flex;min-height:42px}
.st .sn{background:#1b1f24;color:#eef0ee;border:1px solid #39414a;border-radius:8px;padding:2px 9px;text-align:center;font-size:12px;line-height:1.25;min-width:64px}
.st .sn b{display:block;font-size:12px}.st .sn span{color:#b9c2c9;font:600 11px monospace}
.st.me .sn{border-color:#f5b83d;box-shadow:0 0 0 1px #f5b83d}
.st.vil .sn{border-color:#8fb3ff}
.st.act .sn{background:#f5b83d;color:#111}.st.act .sn span{color:#111}
.st.fold{opacity:.38}.st.fold .sc{visibility:hidden}
.dealer{position:absolute;right:-14px;top:22px;width:18px;height:18px;border-radius:50%;background:#fff;color:#111;font:800 11px/18px system-ui;text-align:center;font-style:normal;box-shadow:0 1px 2px rgba(0,0,0,.5)}
.chip{position:absolute;transform:translate(-50%,-50%);background:#f2f2f2;color:#111;border:3px dashed #c33;border-radius:999px;padding:1px 7px;font:700 11px monospace;box-shadow:0 1px 3px rgba(0,0,0,.4)}
.rp-msg{text-align:center;font-size:15px;margin:2px 0 8px;min-height:22px}
.rp-msg.dec{font-weight:700;color:var(--accent,#f5b83d)}
.rp-ctl{display:flex;gap:6px;justify-content:center;flex-wrap:wrap;margin-bottom:8px}
.rp-log{font-size:13px;color:var(--mute,#888);columns:2;column-gap:24px;margin:0 0 6px;padding-left:22px}
.rp-log li.deal{color:var(--ink,#ddd);font-weight:700}
@media (max-width:560px){.rp{aspect-ratio:10/11}.rc{width:24px;height:34px;font-size:12px}.rc i{font-size:11px}.rc.big{width:32px;height:45px;font-size:15px}.rc.big i{font-size:14px}.st .sn{min-width:52px;padding:2px 5px;font-size:11px}.felt{inset:12% 9%}.rp-log{columns:1}}
`;
document.head.insertAdjacentHTML('beforeend', '<style>' + RP_CSS + '</style>');

// ---------- Trainer ----------
const $ = id => document.getElementById(id);
const LS = 'gb_probe_trainer_v1', LSO = 'gb_probe_trainer_order_v1';
let state = {}; try { state = JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { state = {}; }
let saved = {}; try { saved = JSON.parse(localStorage.getItem(LSO) || '{}'); } catch (e) { saved = {}; }
const save = () => { try { localStorage.setItem(LS, JSON.stringify(state)); } catch (e) {} };
let SPOTS = [], UID = {}, order = [], pos = 0;
const saveOrder = () => { saved.all = { uids: order.map(i => SPOTS[i].id), pos }; try { localStorage.setItem(LSO, JSON.stringify(saved)); } catch (e) {} };

fetch('data.json?v=3').then(r => r.json()).then(d => { SPOTS = d; SPOTS.forEach((s, i) => UID[s.id] = i); build(); });

function build(reshuffle) {
  const pool = SPOTS.map((s, i) => i), sv = saved.all;
  if (!reshuffle && sv && sv.uids) { const known = sv.uids.map(u => UID[u]).filter(i => i != null); const fresh = pool.filter(i => !known.includes(i)); order = known.concat(fresh); pos = Math.min(sv.pos || 0, order.length); }
  else { order = pool.slice(); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } pos = 0; }
  saveOrder(); render();
}
function stats() { let g = 0, m = 0, b = 0; for (const v of Object.values(state)) { if (v.g === 'g') g++; else if (v.g === 'm') m++; else if (v.g === 'b') b++; } $('sGood').textContent = g; $('sMix').textContent = m; $('sBad').textContent = b; }

function render() {
  stats(); const box = $('box');
  if (!order.length) { box.innerHTML = '<div class="done"><p>No spot.</p></div>'; $('sNum').textContent = '–'; return; }
  if (pos >= order.length) { box.innerHTML = `<div class="done"><h2>Set finished</h2><p class="small">${order.length} spots played.</p><button class="btn primary" id="again">Play again (new order)</button></div>`; $('again').onclick = () => build(true); $('sNum').textContent = order.length + '/' + order.length; return; }
  const s = SPOTS[order[pos]]; $('sNum').textContent = (pos + 1) + '/' + order.length;
  const eff = Math.min(...s.players.filter(p => p.hero || p.pos === s.villain).map(p => p.stack));
  // text summary stops before his turn action
  const line = s.streets.filter(st => st.street !== 'River').map(st => (st.street === 'Preflop' ? '' : st.street + ' ' + st.cards.map(comboTxt).join(' ') + ': ')
    + (st.street === 'Turn' ? 'you act first' : st.actions.filter(a => a.a !== 'folds').map(a => (a.hero ? 'BB (you)' : a.p) + ' ' + a.a + (a.amt ? ' ' + fmt(a.amt) + ' bb' : '')).join(', '))).join('. ');
  const done = state[s.id] && state[s.id].pick;
  box.innerHTML = `<div class="meta">${esc(s.tour)} · blinds ${esc(s.level)} · ${s.date} · ${fmt(eff)} bb effective</div>
  <div class="pos">BB vs ${s.villain}<small>you are out of position</small></div>
  <div id="rpl"></div>
  <details class="small" style="margin:4px 0 8px"><summary>Hand summary (text)</summary><div class="line">${esc(line)}.</div></details>
  <div class="choices${done ? '' : ' wait'}" id="choices">${GROUPS.map(a => `<button class="choice ${a}" data-a="${a}">${LBL[a]}${SUBL[a] ? `<small>${SUBL[a]}</small>` : ''}</button>`).join('')}</div>
  <div class="res" id="res"></div>
  <div class="nav"><button class="btn" id="prevB" ${pos ? '' : 'disabled'}>← Previous</button><button class="btn primary" id="nextB">Next →</button></div>`;
  box.querySelectorAll('.choice').forEach(b => b.onclick = () => answer(s, b.dataset.a));
  const rp = Replayer($('rpl'), s, () => $('choices').classList.remove('wait'));
  if (done) rp.toEnd();
  $('prevB').onclick = () => { pos--; saveOrder(); render(); }; $('nextB').onclick = () => { pos++; saveOrder(); render(); };
  if (done) answer(s, state[s.id].pick, true);
}

function answer(s, pick, replay) {
  const res = $('res');
  document.querySelectorAll('.choice').forEach(b => b.disabled = true);
  const atTable = `<p class="small">At the table: <b>you checked</b>${s.after ? ' · then ' + esc(s.after) : ''}</p>`;
  if (!s.gto) {
    document.querySelectorAll('.choice').forEach(b => { if (b.dataset.a === pick) b.classList.add('picked'); });
    res.innerHTML = `<div class="verdict m">No GTO solution for this spot</div><p class="small">At this depth GTO Wizard has the ${s.villain} almost never checking this flop back, so there is no turn strategy to compare with.</p>${atTable}`;
    res.classList.add('on'); return;
  }
  const g0 = s.gto, names = g0.actions.map(a => a.name), col = g0.actions.map(a => a.color);
  const hc = handClass(s.hero);
  const cf = g0.combo_f || (g0.cells[hc] ? g0.cells[hc].f : names.map(() => 0));
  const a = agg(names, cf), g = grade(a, pick);
  if (!replay) { state[s.id] = { pick, g }; save(); stats(); }
  document.querySelectorAll('.choice').forEach(b => { const k = b.dataset.a; b.innerHTML = `${LBL[k]}<small>GTO ${a[k]}%</small>`; if (k === pick) b.classList.add('picked'); });
  const best = GROUPS.reduce((x, y) => a[y] > a[x] ? y : x);
  const vt = { g: 'Good answer', m: 'In the GTO mix', b: 'Mistake' }[g];
  const w = x => x >= 6 ? x + '%' : '';
  const segs = names.map((n, i) => cf[i] > 0 ? `<div style="width:${cf[i]}%;background:${col[i]}" title="${esc(n)} ${cf[i]}%">${w(cf[i])}</div>` : '').join('');
  const sizes = names.map((n, i) => !/^Check/.test(n) && cf[i] >= 0.5 ? `${n}: ${cf[i]}%` : '').filter(Boolean).join(' · ');
  const bet = +(100 - a.check).toFixed(1);
  let bi = -1; cf.forEach((v, i) => { if (!/^Check/.test(names[i]) && (bi < 0 || v > cf[bi])) bi = i; });
  const lesson = s.verdict === 'mistake' ? `At the table you checked: that's a missed probe. GTO bets ${comboTxt(g0.combo) || hc} ${bet}% of the time here, mostly ${names[bi]}.`
    : s.verdict === 'mixed' ? `At the table you checked. GTO checks ${a.check}% and bets ${bet}% (mostly ${names[bi]}): your check is fine, but this hand belongs in the probe range part of the time.`
    : `At the table you checked, and GTO agrees: it checks this hand ${a.check}% of the time.`;
  const other = g0.cells[hc] ? agg(names, g0.cells[hc].f) : null;
  res.innerHTML = `<div class="verdict ${g}">${vt}: you picked ${LBL[pick]} (GTO ${a[pick]}%)</div>
  <div class="bars">${segs}</div>
  <div class="small">Your combo ${comboTxt(g0.combo) || hc}: check ${a.check}% · bet small ${a.small}% · bet medium ${a.medium}% · bet big ${a.big}%. Main GTO action: <b>${LBL[best]}</b>${sizes ? '<br>Bet sizes: ' + esc(sizes) : ''}${other ? `<br>All ${hc} combos together: check ${other.check}%, bet ${+(100 - other.check).toFixed(1)}%.` : ''}</div>
  <div class="lesson">${esc(lesson)}</div>
  ${s.after ? `<p class="small">Rest of the hand: ${esc(s.after)}</p>` : ''}
  <h3>BB range on this turn (GTO Wizard)</h3>
  <div class="rangebox"><div><div class="grid" id="grid"></div><div class="legend">${names.map((n, i) => `<span><i style="background:${col[i]}"></i>${esc(n)}</span>`).join('')}</div></div>
  <div><div class="nodefq">${g0.actions.map(x => `<div><span>${esc(x.name)}</span><span class="tr"><i style="width:${x.freq}%;background:${x.color}"></i></span><span class="v">${x.freq}%</span></div>`).join('')}</div>
  <div class="cellinfo" id="cellInfo">Tap a hand to see its mix. Your hand is outlined in gold.</div>
  <p class="small">GTO Wizard MTT General, ChipEV, ${Math.floor(g0.depth || 0)} bb. ${esc(g0.note || '')}</p>
  ${g0.url ? `<a class="btn" href="${esc(g0.url)}" target="_blank" rel="noopener">Open the GTO Wizard sim ↗</a>` : ''}</div></div>`;
  let gh = '';
  for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
    const c = cellName(i, j), cell = g0.cells[c];
    const fill = cell ? `<div class="fill" style="height:${Math.max(6, cell.w)}%">${cell.f.map((v, x) => v > 0 ? `<i style="width:${v}%;background:${col[x]}"></i>` : '').join('')}</div>` : '';
    gh += `<div class="gc ${cell ? 'in' : 'out'} ${c === hc ? 'hero' : ''}" data-c="${c}">${fill}<span>${c}</span></div>`;
  }
  $('grid').innerHTML = gh;
  $('grid').onclick = e => {
    const m = e.target.closest('.gc.in'); if (!m) return;
    document.querySelectorAll('.gc.sel').forEach(x => x.classList.remove('sel')); m.classList.add('sel');
    const cell = g0.cells[m.dataset.c];
    $('cellInfo').innerHTML = `<b>${m.dataset.c}</b> (weight ${cell.w}%): ` + cell.f.map((v, i) => v >= 0.5 ? `${esc(names[i])} ${v}%` : '').filter(Boolean).join(' · ');
  };
  res.classList.add('on');
}

const go = () => { const n = parseInt($('gotoN').value, 10); if (!n || !order.length) return; pos = Math.max(0, Math.min(order.length - 1, n - 1)); saveOrder(); render(); $('gotoN').value = ''; };
$('gotoB').onclick = go; $('gotoN').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
let shufArm = null;
$('shuf').onclick = () => { const b = $('shuf'); if (shufArm) { clearTimeout(shufArm); shufArm = null; b.textContent = 'New order'; build(true); return; } b.textContent = 'Sure? (numbers change)'; shufArm = setTimeout(() => { shufArm = null; b.textContent = 'New order'; }, 4000); };
