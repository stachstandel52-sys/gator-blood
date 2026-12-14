// Gator Blood: bankroll per room (entered by the player) + coaching (leaks, reviews, trainers) run by the coach.
(() => {
  const $ = id => document.getElementById(id);
  const C = window.APP_CONFIG;
  const COACH = C.coachEmail.toLowerCase();
  const LOC = 'en-GB';
  const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey);

  // Coaching content shipped with the app (static pages in this repo).
  const BUILTIN_REVIEWS = [
    { week: '2026-12-14', tag: 'Turn probe', title: 'Missed turn probes from the BB', url: 'probes/',
      body: '15 hands where you checked the turn from the BB after a checked-through flop, replayed with the GTO Wizard strategy for your hand and your whole range.' }
  ];
  const BUILTIN_TRAINERS = [
    { title: 'BB turn probe trainer', data: { url: 'trainers/probe-turn/' },
      desc: 'Single-raised pot, flop checked through, you act first on the turn: pick your sizes, then play 5 hands against the solver.' }
  ];
  const S = { email: '', role: '', players: [], pe: '', rooms: [], tx: [], snaps: [], leaks: [], scores: [], reviews: [], trainers: [], sessions: [], cur: '', range: '90', charts: {} };

  // ---------- utilitaires ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => iso(new Date());
  const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return iso(d); };
  const monday = s => { const d = parseDay(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
  const fDay = s => parseDay(s).toLocaleDateString(LOC, { day: 'numeric', month: 'short' });
  const fDayLong = s => parseDay(s).toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const fmts = {};
  const money = (v, cur, sign) => {
    const dec = Math.abs(Math.round(v * 100)) % 100 ? 2 : 0, k = cur + (sign ? '+' : '') + dec;
    fmts[k] = fmts[k] || new Intl.NumberFormat(LOC, { style: 'currency', currency: cur, maximumFractionDigits: dec, minimumFractionDigits: dec, signDisplay: sign ? 'exceptZero' : 'auto' });
    return fmts[k].format(v);
  };
  const num = v => Number(v).toLocaleString(LOC, { maximumFractionDigits: 2 });
  const cls = v => v > 0.004 ? 'pos' : v < -0.004 ? 'neg' : '';
  let toastT;
  const toast = (t, err) => { const el = $('toast'); el.textContent = t; el.className = 'toast on' + (err ? ' err' : ''); clearTimeout(toastT); toastT = setTimeout(() => el.className = 'toast', 2600); };
  const fail = e => { toast('Error: ' + (e.message || e), true); console.error(e); };
  const isCoach = () => S.role === 'coach';
  // Couleur réelle d'une variable CSS (gère light-dark()).
  const probe = document.createElement('span'); probe.hidden = true; document.body.appendChild(probe);
  const color = v => { probe.style.color = `var(${v})`; probe.hidden = false; const c = getComputedStyle(probe).color; probe.hidden = true; return c; };

  // ---------- connexion ----------
  const views = ['v-login', 'v-denied', 'v-home', 'v-entry', 'v-money', 'v-rooms', 'v-coach', 'v-players', 'v-account'];
  const show = id => views.forEach(v => $(v).hidden = v !== id);

  const loginMsg = (t, c) => { const m = $('loginMsg'); m.hidden = false; m.className = 'msg' + (c ? ' ' + c : ''); m.textContent = t; };
  $('f-login').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('mail').value.trim().toLowerCase(), password = $('pass').value;
    if (!password) return sendLink();
    loginMsg('Signing in…');
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) loginMsg(/invalid/i.test(error.message) ? 'Wrong email or password. No password yet? Use the sign-in link below.' : 'Error: ' + error.message, 'err');
  });
  $('magic').onclick = sendLink;
  async function sendLink() {
    const email = $('mail').value.trim().toLowerCase();
    if (!$('mail').checkValidity() || !email) { loginMsg('Enter your email first.', 'err'); $('mail').focus(); return; }
    loginMsg('Sending the link…');
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) return loginMsg('Error: ' + error.message, 'err');
    loginMsg('Link sent. Open your email and click it: you will come back here signed in (check your spam folder).', 'ok');
  }
  $('f-pass').addEventListener('submit', async e => {
    e.preventDefault();
    const m = $('passMsg'); m.hidden = false;
    if ($('newPass').value !== $('newPass2').value) { m.className = 'msg err'; m.textContent = 'The two passwords do not match.'; return; }
    const { error } = await sb.auth.updateUser({ password: $('newPass').value });
    if (error) { m.className = 'msg err'; m.textContent = 'Error: ' + error.message; return; }
    e.target.reset(); m.className = 'msg ok'; m.textContent = 'Password saved. Next time, sign in with your email and this password.';
  });
  $('logout').onclick = async () => { await sb.auth.signOut(); location.hash = ''; location.reload(); };
  $('retry').onclick = () => location.reload();

  let entered = false;
  // Une seule session par navigateur : si un autre onglet se connecte avec un autre compte
  // (ou se déconnecte), on recharge pour ne jamais afficher un compte avec la session d'un autre.
  sb.auth.onAuthStateChange((ev, session) => {
    if (entered && S.email && (!session || (session.user.email || '').toLowerCase() !== S.email)) { location.reload(); return; }
    if (session) setTimeout(() => enter(session), 0);
  });
  sb.auth.getSession().then(({ data }) => { if (data.session) enter(data.session); else show('v-login'); });

  async function enter(session) {
    if (entered) return; entered = true;
    S.email = (session.user.email || '').toLowerCase();
    if (location.hash.includes('access_token')) history.replaceState(null, '', location.pathname);
    $('logout').hidden = false; $('acctLink').hidden = false; $('acctMail').textContent = 'Signed in as ' + S.email;
    try {
      const { data, error } = await sb.from('gb_players').select('*').order('created_at');
      if (error) throw error;
      S.players = data || [];
    } catch (e) { fail(e); S.players = []; }
    if (S.email === COACH) {
      S.role = 'coach';
      const saved = localStorage.getItem('gb:pe');
      S.pe = (S.players.find(p => p.email === saved) || S.players[0] || {}).email || '';
      $('who').textContent = 'Coach view';
      renderPlayerSel();
    } else {
      const me = S.players.find(p => p.email === S.email);
      if (!me) { $('deniedMail').textContent = S.email; show('v-denied'); return; }
      S.role = 'player'; S.pe = me.email;
      $('who').textContent = 'Bankroll & coaching';
    }
    document.body.classList.add(S.role);
    document.querySelectorAll('.coach-only').forEach(el => el.hidden = !isCoach());
    buildTabs();
    await load();
    route();
  }

  function renderPlayerSel() {
    const sel = $('playerSel');
    sel.hidden = S.players.length < 2;
    sel.innerHTML = S.players.map(p => `<option value="${esc(p.email)}"${p.email === S.pe ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    const p = S.players.find(p => p.email === S.pe);
    $('who').textContent = 'Coach view' + (p ? ' · ' + p.name : '');
  }
  $('playerSel').onchange = async e => { S.pe = e.target.value; localStorage.setItem('gb:pe', S.pe); renderPlayerSel(); await load(); route(); };

  // ---------- onglets ----------
  const ICONS = {
    home: '<path d="M3 17l5-5 4 4 8-8"/><path d="M14 8h6v6"/>',
    entry: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M8 2v4M16 2v4M4 10h16M9 15l2 2 4-4"/>',
    money: '<path d="M12 3v18M17 7H9.5a3 3 0 000 6h5a3 3 0 010 6H6"/>',
    coach: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
    rooms: '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/>',
    players: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M18 14.5a6.5 6.5 0 013.5 5.5"/>'
  };
  const TABS = {
    player: [['home', 'Bankroll'], ['entry', 'Check-in'], ['money', 'Deposits'], ['coach', 'Coaching'], ['rooms', 'Rooms']],
    coach: [['home', 'Bankroll'], ['money', 'Deposits'], ['coach', 'Coaching'], ['players', 'Players']]
  };
  function buildTabs() {
    $('tabs').innerHTML = TABS[S.role].map(([k, l]) => `<a href="#/${k}" data-k="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>${l}</a>`).join('');
    $('tabs').hidden = false;
  }
  window.addEventListener('hashchange', () => { if (S.role) route(); });
  function route() {
    let k = (location.hash.match(/^#\/(\w+)/) || [])[1];
    if (k !== 'account' && !TABS[S.role].some(t => t[0] === k)) k = 'home';
    if (!S.pe && isCoach() && k !== 'players' && k !== 'account') k = 'players';
    document.querySelectorAll('#tabs a').forEach(a => a.dataset.k === k ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    show('v-' + k);
    ({ home: renderHome, entry: renderEntry, money: renderMoney, rooms: renderRooms, coach: renderCoach, players: renderPlayers, account: () => { $('passMsg').hidden = true; } })[k]();
    window.scrollTo(0, 0);
  }

  // ---------- données ----------
  async function load() {
    if (!S.pe) { Object.assign(S, { rooms: [], tx: [], snaps: [], leaks: [], scores: [], reviews: [], trainers: [], sessions: [] }); return; }
    const q = t => sb.from(t).select('*').eq('player_email', S.pe);
    const r = await Promise.all([
      q('gb_rooms').order('created_at'), q('gb_transactions').order('day', { ascending: false }).order('created_at', { ascending: false }),
      q('gb_snapshots').order('day'), q('gb_leaks').order('created_at'),
      q('gb_reviews').order('created_at', { ascending: false }), q('gb_trainers').order('created_at', { ascending: false }),
      q('gb_sessions').order('starts_at')
    ]);
    const err = r.find(x => x.error); if (err) fail(err.error);
    [S.rooms, S.tx, S.snaps, S.leaks, S.reviews, S.trainers, S.sessions] = r.map(x => x.data || []);
    S.scores = [];
    if (S.leaks.length) {
      const { data, error } = await sb.from('gb_leak_scores').select('*').in('leak_id', S.leaks.map(l => l.id)).order('week');
      if (error) fail(error); S.scores = data || [];
    }
    const curs = currencies();
    if (!curs.includes(S.cur)) S.cur = curs[0] || 'EUR';
  }
  const roomById = id => S.rooms.find(r => r.id === id);
  function currencies() {
    const n = {}; S.rooms.forEach(r => n[r.currency] = (n[r.currency] || 0) + 1);
    return Object.keys(n).sort((a, b) => n[b] - n[a]);
  }

  // Série jour par jour pour une devise : bankroll (dernier solde connu de chaque room,
  // ou ce qui y a été déposé tant qu'aucun relevé n'existe), net déposé, résultat.
  function series(cur) {
    const rooms = S.rooms.filter(r => r.currency === cur), ids = new Set(rooms.map(r => r.id));
    const snaps = S.snaps.filter(s => ids.has(s.room_id)), tx = S.tx.filter(t => ids.has(t.room_id));
    const days = [...snaps.map(s => s.day), ...tx.map(t => t.day)].sort();
    if (!days.length) return { days: [], bal: [], net: [], perRoom: {} };
    const start = days[0], end = days[days.length - 1] > today() ? days[days.length - 1] : today();
    const snapBy = {}; snaps.forEach(s => (snapBy[s.room_id] = snapBy[s.room_id] || {})[s.day] = +s.balance);
    const txBy = {}; tx.forEach(t => { const k = t.room_id + '|' + t.day; txBy[k] = (txBy[k] || 0) + (t.kind === 'deposit' ? +t.amount : -t.amount); });
    const st = {}; rooms.forEach(r => st[r.id] = { last: null, net: 0 });
    const out = { days: [], bal: [], net: [] };
    for (let d = start; d <= end; d = addDays(d, 1)) {
      let b = 0, n = 0;
      rooms.forEach(r => {
        const s = st[r.id];
        s.net += txBy[r.id + '|' + d] || 0;
        if (snapBy[r.id] && snapBy[r.id][d] != null) s.last = snapBy[r.id][d];
        b += s.last != null ? s.last : Math.max(s.net, 0); n += s.net;
      });
      out.days.push(d); out.bal.push(+b.toFixed(2)); out.net.push(+n.toFixed(2));
    }
    out.perRoom = st;
    return out;
  }
  function roomStats(r) {
    const snaps = S.snaps.filter(s => s.room_id === r.id), last = snaps[snaps.length - 1];
    let dep = 0, wd = 0; S.tx.filter(t => t.room_id === r.id).forEach(t => t.kind === 'deposit' ? dep += +t.amount : wd += +t.amount);
    const net = dep - wd, bal = last ? +last.balance : Math.max(net, 0);
    return { bal, net, dep, wd, res: bal - net, last: last && last.day };
  }

  // ---------- Bankroll ----------
  function renderHome() {
    const p = S.players.find(p => p.email === S.pe);
    $('homeTitle').textContent = isCoach() ? (p ? p.name + '’s bankroll' : 'Bankroll') : 'My bankroll';
    const active = S.rooms.filter(r => !r.archived);
    $('onboard').hidden = isCoach() || S.rooms.length > 0;
    renderNextSess();
    const curs = currencies();
    $('curSel').hidden = curs.length < 2;
    $('curSel').innerHTML = curs.map(c => `<button type="button" data-c="${c}" aria-pressed="${c === S.cur}">${c}</button>`).join('');
    const rooms = S.rooms.filter(r => r.currency === S.cur);
    const sr = series(S.cur), n = sr.days.length;
    const lastSnap = S.snaps.filter(s => rooms.some(r => r.id === s.room_id)).map(s => s.day).sort().pop();
    $('homeSub').textContent = !S.rooms.length ? (isCoach() ? 'The player has not added any rooms yet.' : '')
      : `${active.length} room${active.length > 1 ? 's' : ''} · ` + (lastSnap ? 'last check-in ' + fDayLong(lastSnap) : 'no check-in yet');

    // chiffres clés
    if (n) {
      const bal = sr.bal[n - 1], net = sr.net[n - 1], res = bal - net;
      const i7 = Math.max(0, n - 8), r7 = res - (sr.bal[i7] - sr.net[i7]);
      const i30 = Math.max(0, n - 31), r30 = res - (sr.bal[i30] - sr.net[i30]);
      $('kpis').innerHTML = `
        <div class="kpi hero"><span>Current bankroll</span><strong>${money(bal, S.cur)}</strong><small>all ${S.cur} rooms</small></div>
        <div class="kpi"><span>Total profit</span><strong class="${cls(res)}">${money(res, S.cur, 1)}</strong><small>bankroll − net deposited</small></div>
        <div class="kpi"><span>Last 7 days</span><strong class="${cls(r7)}">${money(r7, S.cur, 1)}</strong><small>30 days: <b class="${cls(r30)}">${money(r30, S.cur, 1)}</b></small></div>
        <div class="kpi"><span>Net deposited</span><strong>${money(net, S.cur)}</strong><small>deposits − withdrawals</small></div>`;
    } else $('kpis').innerHTML = '';

    // graphique
    $('rangeSel').innerHTML = [['30', '30 d'], ['90', '90 d'], ['all', 'All']].map(([k, l]) => `<button type="button" data-r="${k}" aria-pressed="${S.range === k}">${l}</button>`).join('');
    $('chartEmpty').hidden = n > 0; $('chartBox').querySelector('.chart').hidden = !n;
    if (n) {
      const from = S.range === 'all' ? 0 : Math.max(0, n - +S.range);
      drawLine('brChart', sr.days.slice(from), [
        { label: 'Bankroll', data: sr.bal.slice(from), c: '--accent', fill: true },
        { label: 'Net deposited', data: sr.net.slice(from), c: '--mute', dash: true, stepped: true }
      ], v => money(v, S.cur));
    }

    // tableau par room
    let tot = { bal: 0, net: 0, res: 0 };
    const rows = rooms.map(r => { const s = roomStats(r); if (!r.archived || s.bal) { tot.bal += s.bal; tot.net += s.net; tot.res += s.res; }
      return `<tr class="${r.archived ? 'muted' : ''}"><td>${esc(r.name)}${r.archived ? ' <span class="badge">archived</span>' : ''}</td><td>${money(s.bal, S.cur)}</td><td>${money(s.net, S.cur)}</td><td class="${cls(s.res)}">${money(s.res, S.cur, 1)}</td><td class="${s.last ? '' : 'na'}">${s.last ? fDay(s.last) : '–'}</td></tr>`; }).join('');
    $('roomTable').innerHTML = rooms.length ? `<thead><tr><th>Room</th><th>Balance</th><th>Net deposited</th><th>Profit</th><th>Check-in</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><td>Total</td><td>${money(tot.bal, S.cur)}</td><td>${money(tot.net, S.cur)}</td><td class="${cls(tot.res)}">${money(tot.res, S.cur, 1)}</td><td></td></tr></tfoot>`
      : `<tbody><tr><td class="na">No rooms yet.</td></tr></tbody>`;

    // historique des relevés (30 jours)
    const since = addDays(today(), -30), ids = new Set(rooms.map(r => r.id));
    const byDay = {}; S.snaps.filter(s => ids.has(s.room_id) && s.day >= since).forEach(s => (byDay[s.day] = byDay[s.day] || {})[s.room_id] = s);
    const hdays = Object.keys(byDay).sort().reverse(), hr = rooms.filter(r => !r.archived || hdays.some(d => byDay[d][r.id]));
    $('histTable').innerHTML = hdays.length ? `<thead><tr><th>Day</th>${hr.map(r => `<th>${esc(r.name)}</th>`).join('')}<th>Bankroll</th><th>Day ±</th></tr></thead><tbody>` +
      hdays.map(d => { const i = sr.days.indexOf(d), res = sr.bal[i] - sr.net[i], prev = i > 0 ? sr.bal[i - 1] - sr.net[i - 1] : 0, note = Object.values(byDay[d]).map(s => s.note).find(Boolean);
        return `<tr><td title="${esc(note || '')}">${fDay(d)}${note ? ' ✎' : ''}</td>${hr.map(r => byDay[d][r.id] ? `<td>${money(+byDay[d][r.id].balance, S.cur)}</td>` : '<td class="na">–</td>').join('')}<td><b>${money(sr.bal[i], S.cur)}</b></td><td class="${cls(res - prev)}">${money(res - prev, S.cur, 1)}</td></tr>`; }).join('') + '</tbody>'
      : '<tbody><tr><td class="na">No check-in in the last 30 days.</td></tr></tbody>';
  }
  $('curSel').onclick = e => { const b = e.target.closest('button'); if (b) { S.cur = b.dataset.c; renderHome(); } };
  $('rangeSel').onclick = e => { const b = e.target.closest('button'); if (b) { S.range = b.dataset.r; renderHome(); } };

  function drawLine(id, days, sets, fmt, extra) {
    if (S.charts[id]) S.charts[id].destroy();
    const ink = color('--mute'), grid = color('--line');
    S.charts[id] = new Chart($(id), {
      type: 'line',
      data: { labels: days.map(fDay), datasets: sets.map(s => { const c = color(s.c); return {
        label: s.label, data: s.data, borderColor: c, backgroundColor: s.fill ? c.replace('rgb(', 'rgba(').replace(')', ', .12)') : c,
        fill: !!s.fill, tension: 0, stepped: !!s.stepped, borderDash: s.dash ? [6, 4] : [], borderWidth: s.dash ? 1.5 : 2.5,
        pointRadius: days.length > 40 ? 0 : 3, pointHoverRadius: 5, spanGaps: true }; }) },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: ink, boxWidth: 14, usePointStyle: true } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label} : ${fmt(c.parsed.y)}` } } },
        scales: { x: { ticks: { color: ink, maxRotation: 0, autoSkip: true, maxTicksLimit: 7 }, grid: { display: false } },
          y: { ticks: { color: ink, callback: v => fmt(v), maxTicksLimit: 6 }, grid: { color: grid }, ...(extra || {}) } } }
    });
  }

  // ---------- Rooms ----------
  document.querySelectorAll('.f-room').forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const name = f.name.value.trim(); if (!name) return;
    const { error } = await sb.from('gb_rooms').insert({ name, currency: f.currency.value });
    if (error) return fail(error.code === '23505' ? { message: 'this room already exists' } : error);
    f.reset(); toast('Room added'); await load(); route();
  }));
  function renderRooms() {
    $('roomList').innerHTML = S.rooms.length ? S.rooms.map(r => `<li class="${r.archived ? 'arch' : ''}" data-id="${r.id}"><div><strong>${esc(r.name)}</strong> <span class="badge">${r.currency}</span>${r.archived ? ' <span class="badge">archived</span>' : ''}</div>
      <div class="acts"><button class="sm" data-a="rename">Rename</button><button class="sm" data-a="arch">${r.archived ? 'Restore' : 'Archive'}</button><button class="sm danger" data-a="del">Delete</button></div></li>`).join('')
      : '<li class="empty">No rooms yet. Add the first one above.</li>';
  }
  $('roomList').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const r = roomById(b.closest('li').dataset.id); let res;
    if (b.dataset.a === 'rename') { const n = prompt('New room name', r.name); if (!n || !n.trim()) return; res = await sb.from('gb_rooms').update({ name: n.trim() }).eq('id', r.id); }
    if (b.dataset.a === 'arch') res = await sb.from('gb_rooms').update({ archived: !r.archived }).eq('id', r.id);
    if (b.dataset.a === 'del') { if (!confirm(`Delete ${r.name} and all its history (check-ins, deposits)? To keep the history, archive it instead.`)) return; res = await sb.from('gb_rooms').delete().eq('id', r.id); }
    if (res.error) return fail(res.error);
    await load(); renderRooms();
  };

  // ---------- Relevé du soir ----------
  $('entryDay').addEventListener('change', fillEntry);
  function renderEntry() {
    if (!$('entryDay').value) $('entryDay').value = today();
    $('entryDay').max = today(); $('entryMsg').hidden = true;
    fillEntry();
  }
  function fillEntry() {
    const day = $('entryDay').value || today(), rooms = S.rooms.filter(r => !r.archived);
    if (!rooms.length) { $('entryRooms').innerHTML = '<p class="sub">Add your rooms first, just below.</p>'; return; }
    $('entryRooms').innerHTML = rooms.map(r => {
      const mine = S.snaps.find(s => s.room_id === r.id && s.day === day);
      const prev = S.snaps.filter(s => s.room_id === r.id && s.day < day).pop();
      return `<div class="er"><div><strong>${esc(r.name)}</strong><small>${prev ? 'Previous: ' + money(+prev.balance, r.currency) + ' on ' + fDay(prev.day) : 'First check-in'}</small></div>
        <input type="number" min="0" step="0.01" inputmode="decimal" data-room="${r.id}" aria-label="${esc(r.name)} balance in ${r.currency}" placeholder="${r.currency}" value="${mine ? +mine.balance : ''}"></div>`;
    }).join('');
    const note = S.snaps.find(s => s.day === day && s.note); $('entryNote').value = note ? note.note : '';
  }
  $('f-entry').addEventListener('submit', async e => {
    e.preventDefault();
    const day = $('entryDay').value, note = $('entryNote').value.trim() || null;
    const rows = [...$('entryRooms').querySelectorAll('input[data-room]')].filter(i => i.value !== '').map(i => ({ room_id: i.dataset.room, day, balance: +i.value, note }));
    const m = $('entryMsg'); m.hidden = false;
    if (!rows.length) { m.className = 'msg err'; m.textContent = 'Enter at least one balance.'; return; }
    const btn = e.submitter; if (btn) btn.disabled = true;
    const { error } = await sb.from('gb_snapshots').upsert(rows, { onConflict: 'room_id,day' });
    if (btn) btn.disabled = false;
    if (error) { m.className = 'msg err'; m.textContent = 'Error: ' + error.message; return; }
    await load();
    const sr = series(S.cur), n = sr.days.length;
    m.className = 'msg ok'; m.textContent = `Check-in for ${fDay(day)} saved (${rows.length} room${rows.length > 1 ? 's' : ''}).` + (n ? ` ${S.cur} bankroll: ${money(sr.bal[n - 1], S.cur)}.` : '');
    fillEntry();
  });

  // ---------- Dépôts / retraits ----------
  function renderMoney() {
    $('f-tx').hidden = isCoach() || !S.rooms.some(r => !r.archived); $('roomFormTx').hidden = isCoach();
    const rooms = S.rooms.filter(r => !r.archived);
    $('txRoom').innerHTML = rooms.map(r => `<option value="${r.id}">${esc(r.name)} (${r.currency})</option>`).join('');
    if (!$('txDay').value) $('txDay').value = today();
    $('txDay').max = today(); $('txMsg').hidden = true;
    $('txTable').innerHTML = S.tx.length ? `<thead><tr><th>Date</th><th>Room</th><th>Amount</th><th>Note</th>${isCoach() ? '' : '<th></th>'}</tr></thead><tbody>` +
      S.tx.map(t => { const r = roomById(t.room_id) || { name: '?', currency: 'EUR' }, v = t.kind === 'deposit' ? +t.amount : -t.amount;
        return `<tr data-id="${t.id}"><td>${fDay(t.day)}</td><td style="text-align:left">${esc(r.name)}</td><td class="${v > 0 ? '' : 'neg'}">${v > 0 ? 'Deposit ' : 'Withdrawal '}${money(Math.abs(v), r.currency)}</td><td style="text-align:left;white-space:normal" class="muted">${esc(t.note || '')}</td>${isCoach() ? '' : '<td><button class="sm danger" aria-label="Delete">✕</button></td>'}</tr>`; }).join('') + '</tbody>'
      : '<tbody><tr><td class="na">No deposits or withdrawals yet.</td></tr></tbody>';
  }
  $('f-tx').addEventListener('submit', async e => {
    e.preventDefault();
    const kind = e.target.kind.value, amount = +$('txAmount').value, room_id = $('txRoom').value;
    if (!room_id) return fail({ message: 'add a room first' });
    const { error } = await sb.from('gb_transactions').insert({ kind, amount, room_id, day: $('txDay').value, note: $('txNote').value.trim() || null });
    if (error) return fail(error);
    $('txAmount').value = ''; $('txNote').value = '';
    toast(kind === 'deposit' ? 'Deposit saved' : 'Withdrawal saved'); await load(); renderMoney();
  });
  $('txTable').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (!confirm('Delete this transaction?')) return;
    const { error } = await sb.from('gb_transactions').delete().eq('id', b.closest('tr').dataset.id);
    if (error) return fail(error); await load(); renderMoney();
  };

  // ---------- Coaching ----------
  const leakScores = id => S.scores.filter(s => s.leak_id === id).sort((a, b) => a.week < b.week ? -1 : 1);
  const STATUS = { active: 'working on it', fixed: 'fixed', paused: 'paused' };
  function renderCoach() {
    renderSessions();
    const leaks = [...S.leaks].sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1));
    $('leaks').innerHTML = leaks.length ? leaks.map(leakCard).join('') : `<div class="card-box"><p class="sub" style="margin:0">${isCoach() ? 'No leaks yet. Create the first one above.' : 'Your coach has not added any leak to work on yet.'}</p></div>`;
    leaks.forEach(l => {
      const sc = leakScores(l.id); if (!sc.length) return;
      const sets = [{ label: l.metric || 'Value', data: sc.map(s => +s.value), c: '--gold' }];
      if (l.target != null) sets.push({ label: 'Target', data: sc.map(() => +l.target), c: '--green', dash: true });
      drawLine('lc-' + l.id, sc.map(s => s.week), sets, v => num(v));
    });
    const sel = document.querySelector('#f-review [name=leak]');
    sel.innerHTML = '<option value="">—</option>' + S.leaks.map(l => `<option value="${l.id}">${esc(l.title)}</option>`).join('');
    const wk = document.querySelector('#f-review [name=week]'); if (!wk.value) wk.value = monday(today());
    const builtinReviews = BUILTIN_REVIEWS.map(r => `<li class="sess"><div><div class="when">Week of ${fDay(r.week)} <span class="rel">${esc(r.tag)}</span></div>
      <strong>${esc(r.title)}</strong><p>${esc(r.body)}</p></div><a class="btn sm main" href="${r.url}">Open replayer</a></li>`).join('');
    $('reviews').innerHTML = builtinReviews + (S.reviews.length ? S.reviews.map(r => { const l = S.leaks.find(x => x.id === r.leak_id);
      return `<li class="sess" data-id="${r.id}"><div><div class="when">${r.week ? 'Week of ' + fDay(r.week) : fDay(r.created_at.slice(0, 10))}${l ? ` <span class="rel">${esc(l.title)}</span>` : ''}</div>
      <strong>${esc(r.title)}</strong>${r.body ? `<p>${esc(r.body)}</p>` : ''}</div>${isCoach() ? '<button class="sm danger" data-a="delrev">Delete</button>' : ''}</li>`; }).join('')
      : (builtinReviews ? '' : '<li class="empty">No reviews yet.</li>'));
    const trainerUrl = t => t.data && /^(https:\/\/|[a-z0-9-]+\/)/i.test(t.data.url || '') ? t.data.url : '';
    $('trainers').innerHTML = BUILTIN_TRAINERS.concat(S.trainers).map(t => `<li class="sess"><div><strong>${esc(t.title)}</strong>${t.desc ? `<p>${esc(t.desc)}</p>` : ''}</div>${trainerUrl(t) ? `<a class="btn sm main" href="${esc(trainerUrl(t))}">Train</a>` : `<span class="badge">${esc(t.kind || '')}</span>`}</li>`).join('');
  }
  function leakCard(l) {
    const sc = leakScores(l.id), last = sc[sc.length - 1], prev = sc[sc.length - 2];
    let trend = '';
    if (last && prev) { const d = last.value - prev.value, good = l.higher_is_better ? d > 0 : d < 0;
      trend = d === 0 ? '<span>no change</span>' : `<span class="${good ? 'pos' : 'neg'}">${d > 0 ? '▲' : '▼'} ${num(Math.abs(d))} vs previous week</span>`; }
    const coach = isCoach() ? `
      <details class="sub-form"><summary>Add this week’s measurement</summary>
        <form class="f-score stack" data-leak="${l.id}"><div class="grid2">
          <label class="lbl">Week of <input type="date" name="week" value="${monday(today())}" required></label>
          <label class="lbl">${esc(l.metric || 'Value')} <input type="number" name="value" step="0.01" required></label>
          <label class="lbl">Sample <input type="text" name="sample" maxlength="60" placeholder="e.g. 2,300 hands"></label></div>
          <textarea name="note" rows="2" maxlength="2000" placeholder="Comment for the player (optional)" aria-label="Comment"></textarea>
          <button class="main">Save</button></form></details>
      <div class="acts" style="display:flex;gap:6px;flex-wrap:wrap"><select class="leak-status" data-leak="${l.id}" aria-label="Status" style="width:auto">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${k === l.status ? ' selected' : ''}>${v}</option>`).join('')}</select>
        <button class="sm danger" data-a="delleak" data-leak="${l.id}">Delete leak</button></div>` : '';
    return `<article class="card-box leak ${l.status}">
      <div class="leak-h"><h2>${esc(l.title)}</h2><span class="badge ${l.status}">${STATUS[l.status]}</span></div>
      ${l.description ? `<p class="desc">${esc(l.description)}</p>` : ''}
      <div class="leak-stats">${l.metric ? `<span>Measure: <b>${esc(l.metric)}</b></span>` : ''}${l.target != null ? `<span>Target: <b>${l.higher_is_better ? '≥' : '≤'} ${num(l.target)}</b></span>` : ''}
        ${last ? `<span>Latest: <b>${num(last.value)}</b> (week of ${fDay(last.week)})</span>` : '<span class="sub">No measurement yet.</span>'}${trend}</div>
      ${sc.length ? `<div class="chart mini"><canvas id="lc-${l.id}" aria-label="Weekly progress"></canvas></div>` : ''}
      ${sc.length ? `<details class="sub-form"><summary>Weekly history (${sc.length})</summary><div class="tbl-wrap"><table class="data scores"><thead><tr><th>Week</th><th>Value</th><th>Sample</th><th style="text-align:left">Comment</th>${isCoach() ? '<th></th>' : ''}</tr></thead><tbody>
        ${sc.slice().reverse().map(s => `<tr><td>${fDay(s.week)}</td><td>${num(s.value)}</td><td>${esc(s.sample || '')}</td><td style="text-align:left;white-space:normal">${esc(s.note || '')}</td>${isCoach() ? `<td><button class="sm danger" data-a="delscore" data-id="${s.id}" aria-label="Delete">✕</button></td>` : ''}</tr>`).join('')}</tbody></table></div></details>` : ''}
      ${coach}</article>`;
  }
  $('f-leak').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target;
    const { error } = await sb.from('gb_leaks').insert({ player_email: S.pe, title: f.title.value.trim(), description: f.description.value.trim() || null,
      metric: f.metric.value.trim() || null, target: f.target.value === '' ? null : +f.target.value, higher_is_better: f.higher.checked });
    if (error) return fail(error);
    f.reset(); $('leakFormBox').open = false; toast('Leak created'); await load(); renderCoach();
  });
  $('leaks').addEventListener('submit', async e => {
    if (!e.target.matches('.f-score')) return; e.preventDefault(); const f = e.target;
    const { error } = await sb.from('gb_leak_scores').upsert({ leak_id: f.dataset.leak, week: monday(f.week.value), value: +f.value.value, sample: f.sample.value.trim() || null, note: f.note.value.trim() || null }, { onConflict: 'leak_id,week' });
    if (error) return fail(error); toast('Measurement saved'); await load(); renderCoach();
  });
  $('leaks').addEventListener('change', async e => {
    if (!e.target.matches('.leak-status')) return;
    const { error } = await sb.from('gb_leaks').update({ status: e.target.value }).eq('id', e.target.dataset.leak);
    if (error) return fail(error); await load(); renderCoach();
  });
  $('leaks').addEventListener('click', async e => {
    const b = e.target.closest('button[data-a]'); if (!b) return; let res;
    if (b.dataset.a === 'delleak') { if (!confirm('Delete this leak and all its measurements?')) return; res = await sb.from('gb_leaks').delete().eq('id', b.dataset.leak); }
    if (b.dataset.a === 'delscore') { if (!confirm('Delete this measurement?')) return; res = await sb.from('gb_leak_scores').delete().eq('id', b.dataset.id); }
    if (res.error) return fail(res.error); await load(); renderCoach();
  });
  $('f-review').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target;
    const { error } = await sb.from('gb_reviews').insert({ player_email: S.pe, title: f.title.value.trim(), leak_id: f.leak.value || null, week: f.week.value ? monday(f.week.value) : null, body: f.body.value.trim() || null });
    if (error) return fail(error); f.reset(); f.closest('details').open = false; toast('Review published'); await load(); renderCoach();
  });
  $('reviews').onclick = async e => {
    const b = e.target.closest('button[data-a=delrev]'); if (!b || !confirm('Delete this review?')) return;
    const { error } = await sb.from('gb_reviews').delete().eq('id', b.closest('li').dataset.id);
    if (error) return fail(error); await load(); renderCoach();
  };

  // ---------- Séances de coaching ----------
  const sessEnd = x => new Date(x.starts_at).getTime() + x.duration_min * 60000;
  const upcoming = () => S.sessions.filter(x => sessEnd(x) > Date.now());
  const fWhen = d => new Date(d).toLocaleString(LOC, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
  function rel(d) {
    const t = new Date(d), now = new Date(), mins = Math.round((t - now) / 60000);
    if (mins <= 0) return 'now';
    if (mins < 60) return 'in ' + mins + ' min';
    const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()), days = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - day0) / 864e5);
    return days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + ' days';
  }
  function sessItem(x, past) {
    return `<li class="sess" data-id="${x.id}"><div><div class="when">${esc(fWhen(x.starts_at))} · ${x.duration_min} min ${past ? '' : `<span class="rel">${rel(x.starts_at)}</span>`}</div>
      <strong>${esc(x.title)}</strong>${x.note ? `<p>${esc(x.note)}</p>` : ''}</div>
      ${isCoach() ? '<button class="sm danger" data-a="delsess">Delete</button>' : ''}</li>`;
  }
  function renderSessions() {
    const up = upcoming(), past = S.sessions.filter(x => sessEnd(x) <= Date.now()).reverse();
    $('sessions').innerHTML = up.length ? up.map(x => sessItem(x)).join('') : `<li class="empty">${isCoach() ? 'No session scheduled.' : 'No session scheduled yet.'}</li>`;
    $('pastBox').hidden = !past.length; $('pastSessions').innerHTML = past.map(x => sessItem(x, true)).join('');
  }
  function renderNextSess() {
    const n = upcoming()[0], el = $('nextSess'); el.hidden = !n; if (!n) return;
    const d = new Date(n.starts_at);
    el.innerHTML = `<div class="cal"><small>${d.toLocaleDateString(LOC, { month: 'short' })}</small><b>${d.getDate()}</b></div><div><span>Next coaching · ${rel(n.starts_at)}</span><strong>${esc(n.title)}</strong> · ${d.toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' })}</div>`;
  }
  $('f-sess').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target;
    const at = new Date(f.at.value); if (isNaN(at)) return fail({ message: 'invalid date' });
    const { error } = await sb.from('gb_sessions').insert({ player_email: S.pe, starts_at: at.toISOString(), duration_min: +f.dur.value || 60,
      title: f.title.value.trim() || 'Coaching session', note: f.note.value.trim() || null });
    if (error) return fail(error);
    f.reset(); f.dur.value = 60; f.closest('details').open = false; toast('Session scheduled'); await load(); renderCoach();
  });
  $('sessBox').addEventListener('click', async e => {
    const b = e.target.closest('button[data-a=delsess]'); if (!b || !confirm('Delete this session?')) return;
    const { error } = await sb.from('gb_sessions').delete().eq('id', b.closest('li').dataset.id);
    if (error) return fail(error); await load(); renderCoach();
  });

  // ---------- Joueurs (coach) ----------
  function renderPlayers() {
    $('playerList').innerHTML = S.players.length ? S.players.map(p => `<li data-email="${esc(p.email)}"><div><strong>${esc(p.name)}</strong><br><small class="sub">${esc(p.email)}</small></div><div class="acts"><button class="sm" data-a="see">View</button><button class="sm danger" data-a="del">Remove</button></div></li>`).join('')
      : '<li class="empty">No players yet. Add Gator Blood with the email they will sign in with.</li>';
    const url = location.origin + location.pathname; $('appLink').href = url; $('appLink').textContent = url;
  }
  $('f-player').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, email = f.email.value.trim().toLowerCase();
    const { error } = await sb.from('gb_players').insert({ email, name: f.name.value.trim() });
    if (error) return fail(error.code === '23505' ? { message: 'this player already exists' } : error);
    f.reset(); const { data } = await sb.from('gb_players').select('*').order('created_at'); S.players = data || [];
    if (!S.pe) { S.pe = email; await load(); }
    renderPlayerSel(); renderPlayers(); toast('Player added');
  });
  $('playerList').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return; const email = b.closest('li').dataset.email;
    if (b.dataset.a === 'see') { S.pe = email; localStorage.setItem('gb:pe', email); renderPlayerSel(); await load(); location.hash = '#/home'; route(); return; }
    if (!confirm('Remove this player? All their data (rooms, check-ins, leaks…) will be deleted.')) return;
    const { error } = await sb.from('gb_players').delete().eq('email', email); if (error) return fail(error);
    S.players = S.players.filter(p => p.email !== email); if (S.pe === email) S.pe = (S.players[0] || {}).email || '';
    renderPlayerSel(); await load(); renderPlayers();
  };
})();
