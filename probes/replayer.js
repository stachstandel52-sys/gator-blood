// Gator Blood · missed turn probes replayer. Data: data.json (hand history + GTO Wizard BB turn node).
(() => {
  const $ = id => document.getElementById(id);
  const RANKS = 'AKQJT98765432';
  const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
  const VLABEL = { mistake: 'Missed probe', mixed: 'Mixed spot', ok: 'Check is fine', nosol: 'No GTO solution' };
  const fmt = x => (Math.round(x * 100) / 100).toLocaleString('en', { maximumFractionDigits: 2 });
  const card = c => `<div class="card ${c[1]}">${c[0] === 'T' ? '10' : c[0]}${SUIT[c[1]]}</div>`;
  const cards = cs => cs.map(card).join('');
  const handClass = ([a, b]) => {
    let r1 = a[0], r2 = b[0];
    if (RANKS.indexOf(r1) > RANKS.indexOf(r2)) [r1, r2] = [r2, r1];
    return r1 === r2 ? r1 + r2 : r1 + r2 + (a[1] === b[1] ? 's' : 'o');
  };
  const isBet = n => !/^Check/.test(n);

  let DATA = [], cur = null, steps = [], pos = 0, filter = 'all', guess = null;

  fetch('data.json?v=1').then(r => r.json()).then(d => { DATA = d; renderStats(); renderFilters(); renderList(); open(DATA[0].id); });

  function renderStats() {
    const n = k => DATA.filter(h => h.verdict === k).length;
    const playable = DATA.filter(h => h.verdict !== 'skip').length;
    $('stats').innerHTML = [
      [playable, 'turn checks from the BB'], [n('mistake'), 'clear missed probes (GTO bets > 50%)'],
      [n('mixed'), 'mixed spots (bets 20–50%)'], [n('ok'), 'checks GTO agrees with']
    ].map(([v, t]) => `<div class="stat"><b>${v}</b><span>${t}</span></div>`).join('');
  }
  function renderFilters() {
    const f = [['all', 'All'], ['mistake', 'Missed probes'], ['mixed', 'Mixed'], ['ok', 'Check fine']];
    $('filters').innerHTML = f.map(([k, t]) => `<button data-f="${k}" class="${k === filter ? 'on' : ''}">${t}</button>`).join('');
    $('filters').onclick = e => { const b = e.target.closest('button'); if (!b) return; filter = b.dataset.f; renderFilters(); renderList(); };
  }
  function renderList() {
    const hs = DATA.filter(h => h.verdict !== 'skip' && (filter === 'all' || h.verdict === filter));
    $('list').innerHTML = hs.map((h, i) => {
      const t = h.streets.find(s => s.street === 'Turn');
      const b = h.streets.filter(s => s.street !== 'Preflop' && s.street !== 'River').flatMap(s => s.cards);
      return `<button class="item ${cur && cur.id === h.id ? 'cur' : ''}" data-id="${h.id}"><span class="dot v-${h.verdict}"></span><b>${h.hero.map(c => c[0] + SUIT[c[1]]).join('')}</b> vs ${h.villain} · ${b.map(c => c[0] + SUIT[c[1]]).join(' ')}<small>${VLABEL[h.verdict]} · ${h.date} · ${esc(h.tour)}</small></button>`;
    }).join('') || '<p class="note">No hands.</p>';
    $('list').onclick = e => { const b = e.target.closest('.item'); if (b) open(b.dataset.id); };
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // Build replay steps: each action is a step; street headers are steps too.
  function buildSteps(h) {
    const out = [];
    h.streets.forEach(s => {
      out.push({ type: 'street', s });
      s.actions.forEach((a, i) => {
        const dec = s.street === 'Turn' && a.hero && i === 0;
        out.push({ type: 'act', s, a, dec });
      });
    });
    return out;
  }

  function open(id) {
    cur = DATA.find(h => h.id === id); steps = buildSteps(cur); guess = null;
    pos = Math.max(0, steps.findIndex(s => s.type === 'street' && s.s.street === 'Preflop'));
    $('vTitle').textContent = `${cur.tour}`;
    const eff = Math.min(...cur.players.filter(p => p.hero || p.pos === cur.villain).map(p => p.stack));
    $('vSub').textContent = `${cur.date} · blinds ${cur.level} · ${cur.players.length}-handed · BB vs ${cur.villain} open · ${fmt(eff)} bb effective · hand #${cur.id}`;
    $('vBadge').className = 'badge v-' + cur.verdict; $('vBadge').textContent = VLABEL[cur.verdict];
    $('heroCards').innerHTML = cards(cur.hero);
    $('decision').hidden = true; $('gto').hidden = true; $('nosol').hidden = true;
    document.querySelectorAll('#guess button').forEach(b => b.classList.remove('on'));
    renderList(); draw();
  }

  function draw() {
    const h = cur, st = { };
    h.players.forEach(p => st[p.pos] = { stack: p.stack, inv: 0, fold: false });
    let pot = 0, board = [], street = null, last = null;
    // blinds & antes
    h.players.forEach(p => { st[p.pos].stack -= h.ante; pot += h.ante; });
    const post = (p, x) => { if (!st[p]) return; st[p].stack -= x; st[p].inv += x; };
    post('SB', h.bb ? 0.5 : 0); post('BB', 1);
    const log = [];
    for (let i = 0; i <= pos && i < steps.length; i++) {
      const s = steps[i];
      if (s.type === 'street') {
        Object.values(st).forEach(x => { pot += x.inv; x.inv = 0; });
        street = s.s.street; board = board.concat(s.s.cards);
        log.push(`<li class="st">${street}${s.s.cards.length ? ' · ' + s.s.cards.map(c => c[0] + SUIT[c[1]]).join(' ') : ''}</li>`);
        last = null; continue;
      }
      const a = s.a, x = st[a.p]; last = a.p;
      let txt = a.a;
      if (a.a === 'calls' || a.a === 'bets' || a.a === 'all-in') { post(a.p, a.amt); txt += ' ' + fmt(a.amt) + ' bb'; }
      else if (a.a === 'raises') { post(a.p, a.amt - x.inv); txt += ' to ' + fmt(a.amt) + ' bb'; }
      else if (a.a === 'folds') x.fold = true;
      const who = a.hero ? 'Gator Blood (BB)' : a.p;
      log.push(`<li class="${a.hero ? 'h' : ''} ${i === pos ? 'now' : ''}">${who} ${txt}</li>`);
    }
    const potNow = pot + Object.values(st).reduce((t, x) => t + x.inv, 0);
    $('seats').innerHTML = h.players.map(p => {
      const x = st[p.pos];
      return `<div class="seat ${p.hero ? 'hero' : ''} ${x.fold ? 'fold' : ''} ${last === p.pos ? 'act' : ''}"><b>${p.hero ? 'Gator Blood' : p.pos}</b>${p.hero ? 'BB · ' : ''}${fmt(Math.max(0, x.stack))} bb<div class="bet">${x.inv ? fmt(x.inv) : ''}</div></div>`;
    }).join('');
    $('board').innerHTML = board.length ? cards(board) : '<div class="card back"></div><div class="card back"></div><div class="card back"></div>';
    $('pot').textContent = `Pot ${fmt(potNow)} bb`;
    $('log').innerHTML = log.join(''); $('log').scrollTop = 1e6;
    const atDec = steps[pos] && steps[pos].dec, past = steps.findIndex(s => s.dec) <= pos;
    if (atDec || (past && !$('decision').hidden)) showDecision(board, pot);
    $('bNext').disabled = pos >= steps.length - 1; $('bPrev').disabled = pos <= 0;
  }

  function showDecision(board) {
    const h = cur;
    if (!h.gto) {
      $('nosol').hidden = false;
      $('nosol').innerHTML = `<span class="kicker">Turn · you act first</span><p>You checked. GTO Wizard has no usable solution for this line (at this depth the ${h.villain} almost never checks this flop back), so there is nothing to compare.</p>`;
      return;
    }
    $('decision').hidden = false;
    $('dHand').innerHTML = `<b>${h.hero.map(c => c[0] + SUIT[c[1]]).join('')}</b>`;
    $('dBoard').innerHTML = `<b>${board.slice(0, 4).map(c => c[0] + SUIT[c[1]]).join(' ')}</b>`;
  }

  function reveal() {
    const g = cur.gto; $('gto').hidden = false;
    const names = g.actions.map(a => a.name), col = g.actions.map(a => a.color);
    const hc = handClass(cur.hero);
    const cf = g.combo_f || (g.cells[hc] ? g.cells[hc].f : names.map(() => 0));
    const chk = cf[cf.length - 1], bet = 100 - chk;
    // most used bet size for the combo
    let bi = -1; cf.forEach((v, i) => { if (isBet(names[i]) && (bi < 0 || v > cf[bi])) bi = i; });
    const best = bi >= 0 ? names[bi] : '';
    const gw = guess ? ({ check: 'You picked check. ', small: 'You picked a small bet. ', medium: 'You picked a medium bet. ', big: 'You picked a big bet. ' })[guess] : '';
    let txt;
    if (cur.verdict === 'mistake') txt = `${gw}Missed probe: GTO bets this hand ${fmt(bet)}% of the time (check only ${fmt(chk)}%). Main size: ${best} at ${fmt(cf[bi])}%.`;
    else if (cur.verdict === 'mixed') txt = `${gw}Mixed spot: GTO checks ${fmt(chk)}% and bets ${fmt(bet)}% (mostly ${best}). Checking is fine, but this hand belongs in your probe range sometimes.`;
    else txt = `${gw}Good check: GTO checks this hand ${fmt(chk)}% of the time.`;
    $('verdict').className = 'verdict v-' + cur.verdict; $('verdict').textContent = txt;
    $('combo').textContent = '(' + (g.combo ? g.combo.replace(/(.)([shdc])/g, (m, r, s) => r + SUIT[s]) : hc) + ')';
    const bars = f => f.map((v, i) => `<div class="bar"><span>${names[i]}</span><div class="tr"><div class="fl" style="width:${v}%;background:${col[i]}"></div></div><span class="v">${fmt(v)}%</span></div>`).join('');
    $('comboBars').innerHTML = bars(cf);
    $('nodeBars').innerHTML = bars(g.actions.map(a => a.freq));
    $('gNote').textContent = `GTO Wizard MTT General (ChipEV), ${g.depth ? Math.floor(g.depth) + ' bb' : ''}. ${g.note || ''}`;
    // matrix
    let html = '';
    for (let r = 0; r < 13; r++) for (let c = 0; c < 13; c++) {
      const a = RANKS[r], b = RANKS[c];
      const k = r === c ? a + b : r < c ? a + b + 's' : b + a + 'o';
      const cell = g.cells[k];
      const fill = cell ? `<div class="fill" style="height:${cell.w}%">${cell.f.map((v, i) => v > 0 ? `<i style="width:${v}%;background:${col[i]}"></i>` : '').join('')}</div>` : '';
      html += `<div class="mc ${cell ? '' : 'none'} ${k === hc ? 'hero' : ''}" data-k="${k}">${fill}<span>${k}</span></div>`;
    }
    $('matrix').innerHTML = html;
    $('legend').innerHTML = names.map((n, i) => `<span><i style="background:${col[i]}"></i>${n}</span>`).join('');
    $('matrix').onclick = e => {
      const m = e.target.closest('.mc'); if (!m) return;
      document.querySelectorAll('.mc.sel').forEach(x => x.classList.remove('sel')); m.classList.add('sel');
      const cell = g.cells[m.dataset.k];
      $('cellInfo').innerHTML = cell ? `<b>${m.dataset.k}</b> (in range ${fmt(cell.w)}%): ` + cell.f.map((v, i) => v >= 0.5 ? `${names[i]} ${fmt(v)}%` : '').filter(Boolean).join(' · ') : `<b>${m.dataset.k}</b>: not in BB's range here.`;
    };
    $('cellInfo').textContent = 'Tap a hand to see its mix. Your hand is outlined in gold.';
  }

  $('bNext').onclick = () => { if (pos < steps.length - 1) { pos++; draw(); } };
  $('bPrev').onclick = () => { if (pos > 0) { pos--; if (steps.findIndex(s => s.dec) > pos) { $('decision').hidden = true; $('nosol').hidden = true; } draw(); } };
  $('bStart').onclick = () => { pos = 0; $('decision').hidden = true; $('nosol').hidden = true; draw(); };
  $('bEnd').onclick = () => { pos = steps.length - 1; draw(); };
  $('bDec').onclick = () => { const d = steps.findIndex(s => s.dec); if (d >= 0) { pos = d; draw(); } };
  $('guess').onclick = e => { const b = e.target.closest('button'); if (!b) return; guess = b.dataset.g; document.querySelectorAll('#guess button').forEach(x => x.classList.toggle('on', x === b)); };
  $('bReveal').onclick = reveal;
  document.addEventListener('keydown', e => { if (e.key === 'ArrowRight') $('bNext').click(); if (e.key === 'ArrowLeft') $('bPrev').click(); });
})();
