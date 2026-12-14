/* האפליקציה הקטנה של בוט מעקב התינוק. בלי ספריות, בלי עוגיות, בלי שליחת נתונים לשום מקום חוץ מה Apps Script שלכם. */
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const API = CFG.API_URL;
  const POLL = Math.max(3, Number(CFG.POLL_SECONDS) || 5) * 1000;
  const TOKEN_KEY = 'baby_token';
  const BABY_KEY = 'baby_cur';
  const $ = (id) => document.getElementById(id);

  /* ---------- אייקונים וצבעים ---------- */
  const P = {
    home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
    feed: '<path d="M7 3v7a2 2 0 0 0 4 0V3M9 10v11M16 3c-2 1-3 4-3 7h3v11"/>',
    pump: '<path d="M8 4c-2 3-4 5-4 7a4 4 0 0 0 8 0c0-2-2-4-4-7z"/><path d="M16 9c-1.5 2-3 3.5-3 5a3 3 0 0 0 6 0c0-1.5-1.5-3-3-5z"/>',
    sleep: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    diaper: '<circle cx="12" cy="12" r="8"/><path d="M9 14c1.5 1.2 4.5 1.2 6 0"/><circle cx="9.5" cy="10" r=".6"/><circle cx="14.5" cy="10" r=".6"/><path d="M12 4c0-1 1-2 2.5-1.5"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    task: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
    cart: '<path d="M3 4h2l2 11h11l2-8H6"/><circle cx="9" cy="19" r="1.3"/><circle cx="17" cy="19" r="1.3"/>',
    bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21h4"/>',
    chart: '<path d="M4 4v16h16M8 16v-4M12 16V8M16 16v-6"/>',
    heart: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'
  };
  const ic = (k) => '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + P[k] + '</svg>';
  const av = (k) => '<span class="av c-' + k + '">' + ic(k) + '</span>';
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const SIDES = { L: 'שמאל', R: 'ימין' };
  const MILKS = { bm: 'חלב אם', fm: 'תמ״ל' };
  const DIAPERS = { wet: 'רטוב', poop: 'קקי', both: 'רטוב וקקי' };

  /* ---------- מצב ---------- */
  let token = null;
  let D = null;           // הנתונים מהשרת
  let tab = 'home';
  let sub = null;
  let calMonth = null;
  let pollTimer = null;
  let busy = false;
  let baby = '';           // התינוק שמוצג עכשיו

  /* ---------- זמנים ---------- */
  const now = () => Date.now();
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (t) => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const isToday = (t) => t && dayKey(t) === dayKey(now());
  const dur = (m) => { m = Math.max(0, Math.round(m)); return m >= 60 ? Math.floor(m / 60) + ':' + pad(m % 60) + ' שע׳' : m + ' דק׳'; };
  const ago = (t) => { const m = Math.max(0, Math.round((now() - t) / 60000)); return m < 1 ? 'עכשיו' : 'לפני ' + dur(m); };
  const dayName = (t) => {
    const k = dayKey(t);
    if (k === dayKey(now())) return 'היום';
    if (k === dayKey(now() - 86400000)) return 'אתמול';
    return new Date(t).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric' });
  };
  const num = (v) => Number(v) || 0;
  const g = (m, f) => (D && D.settings.Baby_Gender === 'f' ? f : m);
  const who = (k) => (D && D.names[k]) || '';

  /** שדה "מתי" בטפסים: שעה של היום, ואם היא עוד לא הגיעה אז של אתמול */
  function timeFromInput(v) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(v || '');
    if (!m) return now();
    const d = new Date(); d.setHours(+m[1], +m[2], 0, 0);
    let t = d.getTime();
    if (t > now() + 60000) t -= 86400000;
    return t;
  }
  const whenField = (id, label) => '<label>' + (label || 'מתי') + '<input id="' + id + '" type="time" value="' + hm(now()) + '"></label>';

  /* ---------- טוקן וממשק לשרת ---------- */
  function store(op, k, v) {
    try {
      if (op === 'get') return localStorage.getItem(k);
      if (op === 'set') localStorage.setItem(k, v);
      if (op === 'del') localStorage.removeItem(k);
    } catch (e) { /* פרטי: אין אחסון */ }
    return null;
  }
  function readToken() {
    const m = /(?:^#|&)t=([a-f0-9]{40,80})/.exec(location.hash);
    if (m) {
      store('set', TOKEN_KEY, m[1]);
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* מתעלמים */ }
      return m[1];
    }
    return store('get', TOKEN_KEY);
  }

  async function api(action, data) {
    const body = JSON.stringify(Object.assign({ action: action, token: token, baby: baby }, data || {}));
    // בלי Content-Type מיוחד, כדי שהדפדפן לא יחסום את הבקשה ל Apps Script (CORS)
    const res = await fetch(API, { method: 'POST', body: body, redirect: 'follow', cache: 'no-store' });
    if (!res.ok) throw new Error('http ' + res.status);
    const out = await res.json();
    if (!out.ok && out.error === 'auth') { logout(true); throw new Error('auth'); }
    return out;
  }

  async function act(action, data, okText) {
    if (busy) return;
    busy = true; setSync('שומר…');
    try {
      const out = await api(action, data);
      if (!out.ok) { toast(errText(out.error)); setSync(''); return false; }
      take(out);
      if (okText) toast(okText);
      return out;
    } catch (e) {
      if (e.message !== 'auth') toast('אין חיבור כרגע. נסו שוב');
      setSync('');
      return false;
    } finally { busy = false; }
  }
  function errText(e) {
    return ({ time: 'השעה לא נראית נכונה', invalid: 'חסר משהו בטופס', missing: 'זה כבר נמחק', full: 'שני ההורים כבר מחוברים',
      max: 'אי אפשר להוסיף עוד תינוקות', baby_used: 'יש תיעוד לתינוק הזה, אז אי אפשר למחוק', baby_last: 'צריך להישאר לפחות תינוק אחד',
      sleep_sleeping: g('הוא כבר ישן', 'היא כבר ישנה'), sleep_putting: 'כבר מרדימים', sleep_awake: g('הוא ער', 'היא ערה') + ' כרגע', slow: 'רגע, יותר מדי לחיצות' }[e]) || 'משהו השתבש, נסו שוב';
  }

  function take(out) {
    if (!out || !out.feeds) return;
    D = out;
    D.clientOffset = now() - out.now;
    if (out.baby && out.baby !== baby) { baby = out.baby; store('set', BABY_KEY, baby); }
    setSync('');
    draw();
  }

  async function load() {
    try {
      const out = await api('state');
      if (out.ok) take(out); else toast(errText(out.error));
    } catch (e) { if (e.message !== 'auth') { setSync('אין חיבור'); } }
  }

  async function poll() {
    clearTimeout(pollTimer);
    if (!token) return;
    if (!document.hidden && !$('sheet').classList.contains('open') && !busy) {
      try {
        const out = await api('rev');
        if (out.ok && D && out.rev !== D.rev) await load();
        else if (out.ok) setSync('');
      } catch (e) { if (e.message !== 'auth') setSync('אין חיבור'); }
    }
    pollTimer = setTimeout(poll, POLL);
  }

  /* ---------- כניסה ---------- */
  function showLogin(message) {
    $('app').classList.add('hidden');
    $('login').classList.remove('hidden');
    if (message) toast(message);
  }
  function logout(expired) {
    token = null; store('del', TOKEN_KEY); clearTimeout(pollTimer);
    showLogin(expired ? 'הקישור לא בתוקף. שולחים לבוט "קישור" ומקבלים קישור עדכני.' : '');
  }
  $('loginBtn').addEventListener('click', () => {
    const v = $('loginInput').value.trim();
    const m = /t=([a-f0-9]{40,80})/.exec(v) || /^([a-f0-9]{40,80})$/.exec(v);
    if (!m) { toast('זה לא נראה כמו הקישור מהבוט'); return; }
    token = m[1]; store('set', TOKEN_KEY, token); start();
  });

  function start() {
    baby = store('get', BABY_KEY) || '';
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    setSync('טוען…');
    load().then(() => { pollTimer = setTimeout(poll, POLL); });
  }

  /* ---------- עזרי תצוגה ---------- */
  function setSync(t) { $('sync').textContent = t; }
  let toastTimer = null;
  function toast(t) {
    const el = $('toast'); el.textContent = t; el.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }
  function stats(items, c) {
    return '<div class="g2">' + items.map((x) => '<div class="stat c-' + c + '"><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>').join('') + '</div>';
  }
  /** r: {k, a, b, t, type, id} */
  function rows(items, emptyText) {
    if (!items.length) return '<div class="empty">' + (emptyText || 'אין עדיין רשומות') + '</div>';
    return '<div class="list">' + items.map((r) => '<div class="row">' + av(r.k) + '<div><b>' + esc(r.a) + '</b>' + (r.b ? '<small>' + esc(r.b) + '</small>' : '') + '</div>' +
      (r.t ? '<time>' + esc(r.t) + '</time>' : '') + (r.id ? '<button class="del" type="button" data-del="' + esc(r.type) + '" data-id="' + esc(r.id) + '" aria-label="מחיקה">' + ic('trash') + '</button>' : '') + '</div>').join('') + '</div>';
  }
  /** היסטוריה מקובצת לפי יום */
  function historyRows(items) {
    if (!items.length) return '<div class="empty">אין עדיין רשומות</div>';
    let out = '', last = '';
    items.slice(0, 120).forEach((r) => {
      const k = dayKey(r.when);
      if (k !== last) { if (last) out += '</div>'; out += '<div class="day">' + esc(dayName(r.when)) + '</div><div class="list">'; last = k; }
      out += rows([r]).replace(/^<div class="list">|<\/div>$/g, '');
    });
    return out + '</div>';
  }
  function bars(list, c) {
    const max = Math.max(1, ...list.map((x) => x.v));
    return '<div class="bars c-' + c + '">' + list.map((x) => '<div class="br"><span>' + esc(x.l) + '</span><i data-w="' + Math.round(x.v / max * 100) + '"></i><em>' + esc(x.t) + '</em></div>').join('') + '</div>';
  }
  function applyBars() { document.querySelectorAll('.br i[data-w]').forEach((i) => { i.style.width = i.dataset.w + '%'; }); }

  const feedLine = (f) => f.Kind === 'breast' ? 'הנקה' + (f.Side ? ', צד ' + SIDES[f.Side] : '') + (num(f.Minutes) ? ', ' + f.Minutes + ' דק׳' : '')
    : f.Kind === 'solids' ? 'מוצקים' + (f.Food ? ': ' + f.Food : '') : 'בקבוק ' + num(f.Ml) + ' מ״ל' + (MILKS[f.Milk] ? ', ' + MILKS[f.Milk] : '');
  const pumpTotal = (p) => num(p.Left_Ml) + num(p.Right_Ml);
  const sleepMin = (s) => s.Asleep ? Math.round(((s.Woke || now()) - s.Asleep) / 60000) : 0;
  const helpNames = (h) => String(h || '').split(',').filter((c) => D.help[c]).map((c) => D.help[c]);
  const byTime = (k) => (a, b) => b[k] - a[k];

  /* ---------- לשוניות ---------- */
  const TABS = [['home', 'בית'], ['feed', 'האכלות'], ['pump', 'שאיבות'], ['sleep', 'שינה'], ['diaper', 'חיתולים'], ['more', 'עוד']];
  function drawNav() {
    $('nav').innerHTML = TABS.map((t) => '<button type="button" data-t="' + t[0] + '" class="' + (tab === t[0] ? 'on' : '') + '">' + ic(t[0]) + t[1] + '</button>').join('');
  }
  $('nav').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    tab = b.dataset.t; sub = null; draw(); window.scrollTo(0, 0);
  });

  const V = {
    home() {
      const s = D.settings;
      const tf = D.feeds.filter((f) => isToday(f.Time));
      const milk = tf.reduce((a, f) => a + num(f.Ml), 0);
      const pm = D.pumps.filter((p) => isToday(p.Time)).reduce((a, p) => a + pumpTotal(p), 0);
      const dp = D.diapers.filter((d) => isToday(d.Time)).length;
      const sl = D.sleeps.filter((x) => isToday(x.Asleep)).reduce((a, x) => a + sleepMin(x), 0);
      const lf = D.feeds.slice().sort(byTime('Time'))[0], ld = D.diapers.slice().sort(byTime('Time'))[0], lp = D.pumps.slice().sort(byTime('Time'))[0];
      const st = D.sleepState.state;
      const h = new Date().getHours();
      const lastW = D.weights.slice().sort((a, b) => String(b.Date).localeCompare(String(a.Date)))[0];
      const age = s.Birth_Date ? ageText(s.Birth_Date) : '';
      const up = upcoming();
      return '<p class="hello">' + (h < 12 ? 'בוקר טוב' : h < 18 ? 'צהריים טובים' : 'ערב טוב') + ', ' + esc(D.me.name) + '</p>' +
        '<div class="baby">' + av('heart') + '<div><b>' + esc(s.Baby_Name) + '</b><small>' + esc([age, lastW ? lastW.Kg + ' ק״ג' : ''].filter(Boolean).join(' · ') || 'אפשר להוסיף תאריך לידה ומשקל בפרופיל') + '</small></div></div>' +
        '<div class="cnt">' +
        '<div class="c-feed"><b>' + milk + '</b><span>מ״ל בבקבוק</span></div>' +
        '<div class="c-pump"><b>' + pm + '</b><span>מ״ל שאיבה</span></div>' +
        '<div class="c-cal"><b>' + tf.length + '</b><span>האכלות</span></div>' +
        '<div class="c-diaper"><b>' + dp + '</b><span>חיתולים</span></div>' +
        '<div class="c-sleep"><b>' + (sl / 60).toFixed(1) + '</b><span>שע׳ שינה</span></div></div>' +
        '<h3>מאז הפעם האחרונה</h3><div class="g2">' +
        '<div class="tile">' + av('feed') + '<div><small>האכלה</small><b>' + (lf ? ago(lf.Time) : 'אין') + '</b></div></div>' +
        '<div class="tile">' + av('diaper') + '<div><small>חיתול</small><b>' + (ld ? ago(ld.Time) : 'אין') + '</b></div></div>' +
        '<div class="tile">' + av('pump') + '<div><small>שאיבה</small><b>' + (lp ? ago(lp.Time) : 'אין') + '</b></div></div>' +
        '<div class="tile">' + av('sleep') + '<div><small>שינה</small><b>' + (st === 'sleeping' ? g('ישן', 'ישנה') + ' עכשיו' : st === 'putting' ? 'מרדימים' : g('ער', 'ערה')) + '</b></div></div></div>' +
        '<h3>תזכורות ואירועים קרובים</h3>' + rows(up, 'אין כרגע') +
        '<h3>פעילות היום</h3>' + rows(activity().filter((x) => isToday(x.when)), 'עוד לא תועד כלום היום');
    },
    feed() {
      const tf = D.feeds.filter((f) => isToday(f.Time));
      const bottles = tf.filter((f) => f.Kind === 'bottle');
      const milk = bottles.reduce((a, f) => a + num(f.Ml), 0);
      const last = D.feeds.slice().sort(byTime('Time'))[0];
      return '<h2>האכלות</h2>' + stats([[milk + ' מ״ל', 'בבקבוק היום'], [tf.length, 'האכלות היום'], [(bottles.length ? Math.round(milk / bottles.length) : 0) + ' מ״ל', 'ממוצע לבקבוק'], [last ? ago(last.Time) : 'אין', 'האכלה אחרונה']], 'feed') +
        '<h3>היסטוריה</h3>' + historyRows(D.feeds.slice().sort(byTime('Time')).map((f) => ({ k: 'feed', a: feedLine(f), b: [f.Note, who(f.By)].filter(Boolean).join(' · '), t: hm(f.Time), when: f.Time, type: 'feed', id: f.ID })));
    },
    pump() {
      const tp = D.pumps.filter((p) => isToday(p.Time));
      const tot = tp.reduce((a, p) => a + pumpTotal(p), 0);
      const last = D.pumps.slice().sort(byTime('Time'))[0];
      return '<h2>שאיבות</h2>' + stats([[tot + ' מ״ל', 'שאיבה היום'], [tp.length, 'שאיבות היום'], [(tp.length ? Math.round(tot / tp.length) : 0) + ' מ״ל', 'ממוצע לשאיבה'], [last ? ago(last.Time) : 'אין', 'שאיבה אחרונה']], 'pump') +
        '<h3>היסטוריה</h3>' + historyRows(D.pumps.slice().sort(byTime('Time')).map((p) => ({ k: 'pump', a: pumpTotal(p) + ' מ״ל', b: 'שמאל ' + num(p.Left_Ml) + ', ימין ' + num(p.Right_Ml) + (num(p.Minutes) ? ', ' + p.Minutes + ' דק׳' : '') + (who(p.By) ? ' · ' + who(p.By) : ''), t: hm(p.Time), when: p.Time, type: 'pump', id: p.ID })));
    },
    sleep() {
      const st = D.sleepState.state;
      const open = D.sleeps.find((x) => x.ID === D.sleepState.id);
      const done = D.sleeps.filter((x) => x.Asleep && x.Woke).sort(byTime('Woke'));
      let card;
      if (st === 'sleeping') card = { l: g('ישן כבר', 'ישנה כבר'), v: dur((now() - open.Asleep) / 60000), p: g('נרדם', 'נרדמה') + ' ב ' + hm(open.Asleep), b: '<button type="button" data-sleep="wake">' + g('התעורר', 'התעוררה') + '</button>' };
      else if (st === 'putting') card = { l: 'מרדימים מ ' + hm(open.Put_Down), v: dur((now() - open.Put_Down) / 60000), p: 'מסמנים למטה מה עוזר', b: '<button type="button" data-sleep="asleep">' + g('נרדם', 'נרדמה') + '</button><button type="button" class="alt" data-sleep="cancel">ביטול</button>' };
      else card = { l: g('ער', 'ערה'), v: done.length ? dur((now() - done[0].Woke) / 60000) : '', p: 'הטיימר נשמר גם אם סוגרים את הטלפון', b: '<button type="button" data-sleep="put">מתחילים להרדים</button><button type="button" class="alt" data-sleep="asleep">כבר ' + g('נרדם', 'נרדמה') + '</button>' };
      const ts = D.sleeps.filter((x) => isToday(x.Asleep));
      const tot = ts.reduce((a, x) => a + sleepMin(x), 0);
      const fall = D.sleeps.filter((x) => x.Put_Down && x.Asleep).map((x) => (x.Asleep - x.Put_Down) / 60000);
      const sel = open ? String(open.Help || '').split(',') : [];
      return '<h2>שינה</h2><div class="sleep"><p>' + esc(card.l) + '</p><div class="big" id="sleepClock">' + esc(card.v || '0 דק׳') + '</div><p>' + esc(card.p) + '</p><div class="acts">' + card.b + '</div></div>' +
        (open ? '<h3>' + (st === 'putting' ? 'מה עוזר עכשיו?' : 'מה עזר?') + '</h3><div class="chips">' + Object.keys(D.help).map((c) => '<button type="button" data-help="' + c + '" data-id="' + esc(open.ID) + '" class="' + (sel.includes(c) ? 'on' : '') + '">' + esc(D.help[c]) + '</button>').join('') + '</div>' : '') +
        '<p><button class="ghost" type="button" data-form="sleep">רישום שינה שכבר הייתה</button></p>' +
        '<h3>היום</h3>' + stats([[dur(tot), 'שינה היום'], [ts.length, 'שינות היום'], [(fall.length ? Math.round(fall.reduce((a, b) => a + b, 0) / fall.length) : 0) + ' דק׳', 'ממוצע להירדם'], [ts.length ? dur(tot / ts.length) : 'אין', 'שינה ממוצעת']], 'sleep') +
        '<h3>היסטוריית הרדמות</h3>' + historyRows(D.sleeps.filter((x) => x.Asleep).sort(byTime('Asleep')).map((x) => ({
          k: 'sleep', a: (x.Put_Down ? g('נרדם', 'נרדמה') + ' תוך ' + Math.round((x.Asleep - x.Put_Down) / 60000) + ' דק׳, ' : '') + (x.Woke ? g('ישן', 'ישנה') + ' ' + dur(sleepMin(x)) : g('ישן', 'ישנה') + ' עכשיו'),
          b: helpNames(x.Help).length ? 'עזר: ' + helpNames(x.Help).join(', ') : '', t: hm(x.Asleep) + (x.Woke ? ' עד ' + hm(x.Woke) : ''), when: x.Asleep, type: 'sleep', id: x.ID })));
    },
    diaper() {
      const td = D.diapers.filter((d) => isToday(d.Time));
      const last = D.diapers.slice().sort(byTime('Time'))[0];
      return '<h2>חיתולים</h2>' + stats([[td.filter((d) => d.Kind !== 'poop').length, 'רטובים היום'], [td.filter((d) => d.Kind !== 'wet').length, 'קקי היום'], [td.length, 'חיתולים היום'], [last ? ago(last.Time) : 'אין', 'חיתול אחרון']], 'diaper') +
        '<h3>היסטוריה</h3>' + historyRows(D.diapers.slice().sort(byTime('Time')).map((d) => ({ k: 'diaper', a: 'חיתול ' + (DIAPERS[d.Kind] || ''), b: [d.Note, who(d.By)].filter(Boolean).join(' · '), t: hm(d.Time), when: d.Time, type: 'diaper', id: d.ID })));
    },
    more() {
      if (sub) return '<button class="back" type="button" data-back="1">חזרה לעוד</button>' + SUB[sub]();
      return '<h2>עוד</h2><div class="more">' + [['cal', 'יומן'], ['task', 'משימות'], ['cart', 'קניות'], ['bell', 'תזכורות'], ['chart', 'סטטיסטיקה'], ['heart', (D.babies || []).length > 1 ? 'התינוקות' : 'פרופיל ' + (D.settings.Baby_Gender === 'f' ? 'התינוקת' : 'התינוק')], ['gear', 'הגדרות']]
        .map((x) => '<button type="button" data-sub="' + x[0] + '">' + av(x[0]) + esc(x[1]) + '</button>').join('') + '</div>';
    }
  };

  function activity() {
    const out = [];
    D.feeds.forEach((f) => out.push({ k: 'feed', a: feedLine(f), b: who(f.By), t: hm(f.Time), when: f.Time }));
    D.pumps.forEach((p) => out.push({ k: 'pump', a: 'שאיבה ' + pumpTotal(p) + ' מ״ל', b: who(p.By), t: hm(p.Time), when: p.Time }));
    D.diapers.forEach((d) => out.push({ k: 'diaper', a: 'חיתול ' + (DIAPERS[d.Kind] || ''), b: who(d.By), t: hm(d.Time), when: d.Time }));
    D.sleeps.forEach((x) => { if (x.Asleep) out.push({ k: 'sleep', a: x.Woke ? 'שינה ' + dur(sleepMin(x)) : g('ישן', 'ישנה') + ' עכשיו', b: helpNames(x.Help).length ? 'עזר: ' + helpNames(x.Help).join(', ') : '', t: hm(x.Asleep), when: x.Asleep }); });
    return out.sort((a, b) => b.when - a.when);
  }

  function upcoming() {
    const out = [];
    const hrs = num(D.settings.Feed_Reminder_Hours);
    const lf = D.feeds.slice().sort(byTime('Time'))[0];
    if (hrs > 0 && lf) out.push({ k: 'bell', a: 'האכלה הבאה, בערך', b: hrs + ' שעות אחרי האחרונה', t: hm(lf.Time + hrs * 3600000) });
    const today = dayKey(now());
    D.events.filter((e) => e.Date >= today).sort((a, b) => (a.Date + a.Time).localeCompare(b.Date + b.Time)).slice(0, 4)
      .forEach((e) => out.push({ k: 'cal', a: e.Title, b: e.Note, t: dateText(e.Date) + (e.Time ? ' ' + e.Time : '') }));
    return out;
  }
  function dateText(ymd) {
    const today = dayKey(now()), tom = dayKey(now() + 86400000);
    if (ymd === today) return 'היום';
    if (ymd === tom) return 'מחר';
    return ymd.slice(8, 10) + '.' + ymd.slice(5, 7);
  }
  function ageText(birth, gender) {
    const b = new Date(birth + 'T00:00:00');
    const days = Math.floor((now() - b.getTime()) / 86400000);
    if (days < 0 || isNaN(days)) return '';
    const word = (gender || D.settings.Baby_Gender) === 'f' ? 'בת' : 'בן';
    if (days < 14) return word + ' ' + days + ' ימים';
    if (days < 120) return word + ' ' + Math.floor(days / 7) + ' שבועות';
    const months = Math.floor(days / 30.44);
    return word + ' ' + months + ' חודשים';
  }

  /* ---------- מסכים בתוך "עוד" ---------- */
  const SUB = {
    cal() {
      const base = calMonth || new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      const y = base.getFullYear(), m = base.getMonth();
      const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
      const evDays = new Set(D.events.filter((e) => e.Date.slice(0, 7) === y + '-' + pad(m + 1)).map((e) => +e.Date.slice(8, 10)));
      const todayK = dayKey(now());
      let c = '';
      for (let i = 0; i < first; i++) c += '<span></span>';
      for (let d = 1; d <= days; d++) c += '<span class="' + (y + '-' + pad(m + 1) + '-' + pad(d) === todayK ? 't ' : '') + (evDays.has(d) ? 'd' : '') + '">' + d + '</span>';
      const list = D.events.filter((e) => e.Date >= todayK).sort((a, b) => (a.Date + a.Time).localeCompare(b.Date + b.Time));
      return '<h2>יומן משפחתי</h2><div class="cal"><div class="head"><button type="button" data-cal="-1" aria-label="חודש קודם">›</button><b>' +
        esc(base.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' })) + '</b><button type="button" data-cal="1" aria-label="חודש הבא">‹</button></div>' +
        '<div class="gr">' + 'אבגדהוש'.split('').map((x) => '<span class="h">' + x + '׳</span>').join('') + c + '</div></div>' +
        '<h3>מה קרוב</h3>' + rows(list.map((e) => ({ k: 'cal', a: e.Title, b: e.Note, t: dateText(e.Date) + (e.Time ? ' ' + e.Time : ''), type: 'event', id: e.ID })), 'אין אירועים קרובים') +
        '<p class="note">בבוקר של כל אירוע נשלחת תזכורת לשני ההורים.</p><p><button class="go" type="button" data-form="event">הוספת אירוע</button></p>';
    },
    task() {
      const t = D.tasks.slice().sort((a, b) => (isDone(a.Done) - isDone(b.Done)) || (b.Created_At - a.Created_At));
      return '<h2>משימות</h2>' + checks(t, 'task', 'Text', 'Done') + '<p><button class="go" type="button" data-form="task">משימה חדשה</button></p>';
    },
    cart() {
      const s = D.shopping.slice().sort((a, b) => (isDone(a.Bought) - isDone(b.Bought)) || (b.Created_At - a.Created_At));
      return '<h2>קניות</h2>' + checks(s, 'shop', 'Item', 'Bought') + '<p><button class="go" type="button" data-form="cart">להוסיף לרשימה</button></p>';
    },
    bell() {
      return '<h2>תזכורות</h2>' + rows(D.reminders.map((r) => ({ k: 'bell', a: r.Text, b: r.Repeat === 'daily' ? 'כל יום ב ' + r.Time : dateText(r.Date) + ' ב ' + r.Time, type: 'reminder', id: r.ID })), 'אין תזכורות') +
        '<p class="note">כל תזכורת נשלחת לשני ההורים בבוט. תזכורת ההאכלה מוגדרת בהגדרות.</p><p><button class="go" type="button" data-form="bell">תזכורת חדשה</button></p>';
    },
    chart() {
      const days = [];
      for (let i = 6; i >= 0; i--) days.push(dayKey(now() - i * 86400000));
      const lbl = (k) => new Date(k + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'short' });
      const milk = days.map((k) => { const v = D.feeds.filter((f) => dayKey(f.Time) === k).reduce((a, f) => a + num(f.Ml), 0); return { l: lbl(k), v: v, t: v + ' מ״ל' }; });
      const feeds = days.map((k) => { const v = D.feeds.filter((f) => dayKey(f.Time) === k).length; return { l: lbl(k), v: v, t: v + ' האכלות' }; });
      const pumped = days.map((k) => { const v = D.pumps.filter((p) => dayKey(p.Time) === k).reduce((a, p) => a + pumpTotal(p), 0); return { l: lbl(k), v: v, t: v + ' מ״ל' }; });
      const sleep = days.map((k) => { const v = D.sleeps.filter((x) => x.Asleep && dayKey(x.Asleep) === k).reduce((a, x) => a + sleepMin(x), 0); return { l: lbl(k), v: v, t: (v / 60).toFixed(1) + ' שע׳' }; });
      const diapers = days.map((k) => { const v = D.diapers.filter((d) => dayKey(d.Time) === k).length; return { l: lbl(k), v: v, t: v + ' חיתולים' }; });
      const help = (D.helpStats || []).map((h) => ({ l: h.name, v: h.avg || 0.5, t: h.avg + ' דק׳ (' + h.n + ')' }));
      return '<h2>סטטיסטיקה</h2><h3>חלב בבקבוק, 7 ימים</h3>' + bars(milk, 'feed') + '<h3>מספר האכלות</h3>' + bars(feeds, 'feed') +
        (pumped.some((x) => x.v) ? '<h3>שאיבה</h3>' + bars(pumped, 'pump') : '') +
        '<h3>שעות שינה (לפי היום שבו ' + g('נרדם', 'נרדמה') + ')</h3>' + bars(sleep, 'sleep') + '<h3>חיתולים</h3>' + bars(diapers, 'diaper') +
        '<h3>כמה זמן לקח להירדם, לפי מה שעזר</h3>' + (help.length ? bars(help, 'diaper') + '<p class="note">ממוצע של השבועיים האחרונים. בסוגריים: כמה פעמים.</p>' : '<div class="empty">כשתסמנו מה עזר בזמן ההרדמה, יופיע כאן מה הכי עובד</div>');
    },
    heart() {
      const s = D.settings;
      const ws = D.weights.slice().sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
      const list = D.babies || [];
      return '<h2>התינוקות</h2><div class="list blist">' + list.map((b) => '<button type="button" class="row' + (b.id === D.baby ? ' on' : '') + '" data-baby="' + esc(b.id) + '">' +
          '<span class="av c-heart">' + (b.gender === 'f' ? '👧' : '👦') + '</span><div><b>' + esc(b.name) + '</b><small>' + esc(b.birth ? ageText(b.birth, b.gender) : 'בלי תאריך לידה') + '</small></div>' + (b.id === D.baby ? '<span class="tag">מוצג</span>' : '') + '</button>').join('') + '</div>' +
        (list.length < (D.maxBabies || 6) ? '<p><button class="ghost" type="button" data-form="baby">➕ הוספת תינוק</button></p>' : '') +
        '<h3>הפרטים של ' + esc(s.Baby_Name) + '</h3><div class="f"><label>שם<input id="pName" maxlength="30" value="' + esc(s.Baby_Name) + '"></label>' +
        '<label>בן או בת<select id="pGender"><option value="m"' + (s.Baby_Gender !== 'f' ? ' selected' : '') + '>בן</option><option value="f"' + (s.Baby_Gender === 'f' ? ' selected' : '') + '>בת</option></select></label>' +
        '<label>תאריך לידה<input id="pBirth" type="date" value="' + esc(s.Birth_Date) + '"></label><button class="go" type="button" data-save-profile="1">שמירה</button>' +
        (list.length > 1 ? '<button class="ghost" type="button" data-del-baby="' + esc(D.baby) + '">מחיקת ' + esc(s.Baby_Name) + ' (רק אם אין תיעוד)</button>' : '') + '</div>' +
        '<p class="note">משימות, קניות, תזכורות, אירועים ושאיבות משותפים לכל המשפחה. האכלות, חיתולים, שינה ומשקל נשמרים לכל תינוק בנפרד.</p>' +
        '<h3>משקל</h3>' + rows(ws.map((w) => ({ k: 'heart', a: w.Kg + ' ק״ג', b: w.Note, t: dateText(w.Date), type: 'weight', id: w.ID })), 'עוד לא נרשם משקל') +
        '<p><button class="ghost" type="button" data-form="weight">הוספת משקל</button></p>';
    },
    gear() {
      const s = D.settings;
      const opt = (v, t, cur) => '<option value="' + v + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + t + '</option>';
      const q = /^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/.exec(s.Quiet_Hours || '');
      return '<h2>הגדרות</h2><div class="f">' +
        '<label>סיכום יומי לשני ההורים<input id="sSum" type="time" value="' + esc(s.Summary_Time) + '"></label>' +
        '<label>תזכורת האכלה אחרי<select id="sFeed">' + [['0', 'כבוי'], ['2', 'שעתיים'], ['2.5', 'שעתיים וחצי'], ['3', '3 שעות'], ['3.5', '3 וחצי שעות'], ['4', '4 שעות']].map((o) => opt(o[0], o[1], s.Feed_Reminder_Hours)).join('') + '</select></label>' +
        '<div class="two"><label>שעות שקטות מ<input id="sQ1" type="time" value="' + (q ? pad5(q[1]) : '') + '"></label><label>עד<input id="sQ2" type="time" value="' + (q ? pad5(q[2]) : '') + '"></label></div>' +
        '<label>הודעה להורה השני כשמתעדים<select id="sNotify">' + opt('none', 'לא לשלוח', s.Notify_Other) + opt('sleep', 'רק על שינה', s.Notify_Other) + opt('all', 'על הכל', s.Notify_Other) + '</select></label>' +
        '<label>תזכורת בבוקר לאירועים של היום<input id="sMorning" type="time" value="' + esc(s.Events_Morning_Time) + '"></label>' +
        '<button class="go" type="button" data-save-settings="1">שמירה</button>' +
        '<label>הורים מחוברים<input value="' + esc(Object.values(D.names).join(', ')) + '" readonly></label>' +
        (D.parents < 2 ? '<button class="ghost" type="button" data-invite="1">קישור הצטרפות להורה השני</button><div id="inviteOut"></div>' : '') +
        '<button class="ghost" type="button" data-logout="1">יציאה מהמכשיר הזה</button></div>' +
        '<p class="note">שעות שקטות חלות רק על תזכורת ההאכלה. תזכורות רגילות נשלחות בשעה שקבעתם.</p>';
    }
  };
  const pad5 = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m ? pad(m[1]) + ':' + m[2] : ''; };
  const isDone = (v) => (v === true || String(v).toUpperCase() === 'TRUE' ? 1 : 0);
  function checks(arr, type, textKey, doneKey) {
    if (!arr.length) return '<div class="empty">הרשימה ריקה</div>';
    return '<div class="list">' + arr.map((x) => '<div class="row"><input type="checkbox" data-toggle="' + type + '" data-id="' + esc(x.ID) + '" aria-label="' + esc(x[textKey]) + '"' + (isDone(x[doneKey]) ? ' checked' : '') + '>' +
      '<div><b class="' + (isDone(x[doneKey]) ? 'done' : '') + '">' + esc(x[textKey]) + '</b>' + (who(x.By) ? '<small>' + esc(who(x.By)) + '</small>' : '') + '</div>' +
      '<button class="del" type="button" data-del="' + type + '" data-id="' + esc(x.ID) + '" aria-label="מחיקה">' + ic('trash') + '</button></div>').join('') + '</div>';
  }

  /* ---------- טפסים ---------- */
  const sheet = $('sheet'), pan = $('pan');
  const FORMS = {
    pick: () => '<h2>מה להוסיף?</h2><div class="pick">' + [['feed', 'האכלה'], ['pump', 'שאיבה'], ['diaper', 'חיתול'], ['sleep', 'שינה'], ['task', 'משימה'], ['cart', 'קניות'], ['bell', 'תזכורת'], ['cal', 'אירוע']]
      .map((x) => '<button type="button" data-form="' + (x[0] === 'cal' ? 'event' : x[0] === 'sleep' ? 'sleepTab' : x[0]) + '">' + av(x[0]) + x[1] + '</button>').join('') + '</div>',
    feed: () => '<h2>האכלה</h2><div class="f"><div class="chips" id="fk"><button type="button" data-v="breast" class="on">הנקה</button><button type="button" data-v="bottle">בקבוק</button><button type="button" data-v="solids">מוצקים</button></div>' +
      '<div id="fBreast" class="f"><div class="chips" id="fside"><button type="button" data-v="L" class="on">שמאל</button><button type="button" data-v="R">ימין</button></div><label>דקות<input id="fMin" type="number" min="1" max="120" value="15" inputmode="numeric"></label></div>' +
      '<div id="fBottle" class="f hidden"><label>כמות במ״ל<input id="fMl" type="number" min="5" max="400" value="120" inputmode="numeric"></label><div class="chips" id="fmilk"><button type="button" data-v="bm" class="on">חלב אם</button><button type="button" data-v="fm">תמ״ל</button></div></div>' +
      '<div id="fSolid" class="f hidden"><label>מה ' + g('אכל', 'אכלה') + '<input id="fFood" maxlength="80"></label></div>' +
      whenField('fWhen', 'מתי התחילה') + '<label>הערה<input id="fNote" maxlength="120"></label><button class="go" type="button" data-save="feed">שמירה</button></div>',
    pump: () => '<h2>שאיבה</h2><div class="f"><div class="two"><label>שמאל (מ״ל)<input id="pL" type="number" min="0" max="500" inputmode="numeric"></label><label>ימין (מ״ל)<input id="pR" type="number" min="0" max="500" inputmode="numeric"></label></div>' +
      '<label>דקות<input id="pMin" type="number" min="1" max="120" inputmode="numeric"></label>' + whenField('pWhen') + '<button class="go" type="button" data-save="pump">שמירה</button></div>',
    diaper: () => '<h2>חיתול</h2><div class="f"><div class="chips" id="dk"><button type="button" data-v="wet" class="on">רטוב</button><button type="button" data-v="poop">קקי</button><button type="button" data-v="both">רטוב וקקי</button></div>' +
      whenField('dWhen') + '<label>הערה<input id="dNote" maxlength="120"></label><button class="go" type="button" data-save="diaper">שמירה</button></div>',
    sleep: () => '<h2>שינה שכבר הייתה</h2><div class="f"><p class="note">לשינה שקורית עכשיו עדיף הכרטיס בלשונית שינה.</p>' + whenField('zPut', 'התחלנו להרדים (לא חובה)').replace('value="' + hm(now()) + '"', 'value=""') +
      whenField('zAsleep', g('נרדם', 'נרדמה')) + whenField('zWoke', g('התעורר', 'התעוררה') + ' (ריק אם עדיין ' + g('ישן', 'ישנה') + ')').replace('value="' + hm(now()) + '"', 'value=""') +
      '<div class="chips" id="zHelp">' + Object.keys(D.help).map((c) => '<button type="button" data-v="' + c + '">' + esc(D.help[c]) + '</button>').join('') + '</div>' +
      '<button class="go" type="button" data-save="sleep">שמירה</button></div>',
    task: () => '<h2>משימה</h2><div class="f"><label>מה צריך לעשות<input id="tX" maxlength="120"></label><button class="go" type="button" data-save="task">שמירה</button></div>',
    cart: () => '<h2>קניות</h2><div class="f"><label>מה לקנות (אפשר כמה, עם פסיק)<input id="cX" maxlength="200"></label><button class="go" type="button" data-save="cart">שמירה</button></div>',
    bell: () => '<h2>תזכורת</h2><div class="f"><label>על מה<input id="rX" maxlength="100"></label><div class="chips" id="rRep"><button type="button" data-v="once" class="on">פעם אחת</button><button type="button" data-v="daily">כל יום</button></div>' +
      '<div class="two"><label>תאריך<input id="rDate" type="date" value="' + dayKey(now()) + '"></label><label>שעה<input id="rTime" type="time" value="09:00"></label></div><button class="go" type="button" data-save="bell">שמירה</button></div>',
    event: () => '<h2>אירוע ביומן</h2><div class="f"><label>מה<input id="eX" maxlength="100" placeholder="למשל טיפת חלב"></label><div class="two"><label>תאריך<input id="eDate" type="date" value="' + dayKey(now()) + '"></label><label>שעה<input id="eTime" type="time"></label></div>' +
      '<label>הערה<input id="eNote" maxlength="200"></label><button class="go" type="button" data-save="event">שמירה</button></div>',
    baby: () => '<h2>תינוק חדש</h2><div class="f"><label>שם<input id="nN" maxlength="30"></label><div class="chips" id="ng"><button type="button" data-v="m" class="on">בן</button><button type="button" data-v="f">בת</button></div>' +
      '<label>תאריך לידה (לא חובה)<input id="nB" type="date" max="' + dayKey(now()) + '"></label><button class="go" type="button" data-save="baby">הוספה</button></div>',
    weight: () => '<h2>משקל</h2><div class="f"><label>ק״ג<input id="wKg" inputmode="decimal" placeholder="4.25"></label><label>תאריך<input id="wDate" type="date" value="' + dayKey(now()) + '"></label><label>הערה<input id="wNote" maxlength="80" placeholder="למשל בטיפת חלב"></label><button class="go" type="button" data-save="weight">שמירה</button></div>'
  };
  function openForm(k) { pan.innerHTML = '<div class="grab"></div>' + FORMS[k](); sheet.classList.add('open'); const first = pan.querySelector('input:not([type=time]):not([type=date]),button'); if (first) first.focus(); }
  function closeForm() { sheet.classList.remove('open'); pan.innerHTML = ''; }
  $('fab').addEventListener('click', () => openForm('pick'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet.classList.contains('open')) closeForm(); });

  const val = (id) => { const el = $(id); return el ? el.value.trim() : ''; };
  const on = (id) => { const b = document.querySelector('#' + id + ' .on'); return b ? b.dataset.v : ''; };

  sheet.addEventListener('click', async (e) => {
    if (e.target === sheet) return closeForm();
    const f = e.target.closest('[data-form]');
    if (f) {
      if (f.dataset.form === 'sleepTab') { closeForm(); tab = 'sleep'; sub = null; draw(); window.scrollTo(0, 0); return; }
      return openForm(f.dataset.form);
    }
    const ch = e.target.closest('.chips button');
    if (ch) {
      if (ch.parentNode.id === 'zHelp') { ch.classList.toggle('on'); return; }
      ch.parentNode.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === ch));
      if (ch.parentNode.id === 'fk') {
        $('fBreast').classList.toggle('hidden', ch.dataset.v !== 'breast');
        $('fBottle').classList.toggle('hidden', ch.dataset.v !== 'bottle');
        $('fSolid').classList.toggle('hidden', ch.dataset.v !== 'solids');
      }
      if (ch.parentNode.id === 'rRep') $('rDate').parentNode.classList.toggle('hidden', ch.dataset.v === 'daily');
      return;
    }
    const s = e.target.closest('[data-save]');
    if (!s) return;
    const k = s.dataset.save;
    let req = null, go = null;
    if (k === 'baby') {
      if (!val('nN')) return toast('מה השם?');
      s.disabled = true;
      const out = await act('baby', { op: 'add', data: { name: val('nN'), gender: on('ng'), birth: val('nB') } }, 'נוסף ✓');
      s.disabled = false;
      if (!out) return;
      closeForm(); tab = 'home'; sub = null; draw(); window.scrollTo(0, 0);
      return;
    }
    if (k === 'feed') {
      const kind = on('fk');
      const t = timeFromInput(val('fWhen'));
      req = { type: 'feed', data: { kind: kind, side: on('fside'), minutes: val('fMin'), ml: val('fMl'), milk: on('fmilk'), food: val('fFood'), note: val('fNote'), time: t } };
      if (kind === 'bottle' && !(num(val('fMl')) > 0)) return toast('כמה מ״ל?');
      if (kind === 'solids' && !val('fFood')) return toast('מה ' + g('הוא אכל', 'היא אכלה') + '?');
      go = 'feed';
    } else if (k === 'pump') {
      if (!(num(val('pL')) + num(val('pR')) > 0)) return toast('כמה שאבת?');
      req = { type: 'pump', data: { left: val('pL') || 0, right: val('pR') || 0, minutes: val('pMin'), time: timeFromInput(val('pWhen')) } }; go = 'pump';
    } else if (k === 'diaper') {
      req = { type: 'diaper', data: { kind: on('dk'), note: val('dNote'), time: timeFromInput(val('dWhen')) } }; go = 'diaper';
    } else if (k === 'sleep') {
      const asleep = timeFromInput(val('zAsleep'));
      const woke = val('zWoke') ? timeFromInput(val('zWoke')) : '';
      let put = val('zPut') ? timeFromInput(val('zPut')) : '';
      let a = asleep;
      if (woke && woke <= a) a -= 86400000; // נרדם אתמול בלילה
      if (put && put > a) put -= 86400000;
      const help = Array.from(document.querySelectorAll('#zHelp .on')).map((b) => b.dataset.v).join(',');
      req = { type: 'sleep', data: { asleep: a, woke: woke, put_down: put, help: help } }; go = 'sleep';
    } else if (k === 'task') {
      if (!val('tX')) return toast('מה המשימה?');
      req = { type: 'task', data: { text: val('tX') } }; go = 'more:task';
    } else if (k === 'cart') {
      if (!val('cX')) return toast('מה לקנות?');
      req = { type: 'shop', data: { item: val('cX') } }; go = 'more:cart';
    } else if (k === 'bell') {
      if (!val('rX') || !val('rTime')) return toast('על מה ומתי?');
      req = { type: 'reminder', data: { text: val('rX'), repeat: on('rRep'), date: val('rDate'), time_of_day: val('rTime') } }; go = 'more:bell';
    } else if (k === 'event') {
      if (!val('eX') || !val('eDate')) return toast('מה ומתי?');
      req = { type: 'event', data: { title: val('eX'), date: val('eDate'), time_of_day: val('eTime'), note: val('eNote') } }; go = 'more:cal';
    } else if (k === 'weight') {
      if (!val('wKg')) return toast('כמה ק״ג?');
      req = { type: 'weight', data: { kg: val('wKg'), date: val('wDate'), note: val('wNote') } }; go = 'more:heart';
    }
    s.disabled = true;
    const out = await act('add', req, 'נשמר ✓');
    s.disabled = false;
    if (!out) return;
    closeForm();
    const p = go.split(':'); tab = p[0]; sub = p[1] || null; draw();
  });

  /* ---------- לחיצות במסך ---------- */
  $('scr').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.baby) {
      if (b.dataset.baby === D.baby) return;
      baby = b.dataset.baby; store('set', BABY_KEY, baby);
      setSync('טוען…'); await load(); return;
    }
    if (b.dataset.delBaby) {
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'בטוח? לחיצה נוספת מוחקת'; return; }
      const out = await act('baby', { op: 'del', id: b.dataset.delBaby }, 'נמחק');
      if (out) { baby = D.baby; store('set', BABY_KEY, baby); }
      return;
    }
    if (b.dataset.sub) { sub = b.dataset.sub; calMonth = null; draw(); return; }
    if (b.dataset.back) { sub = null; draw(); return; }
    if (b.dataset.form) { openForm(b.dataset.form); return; }
    if (b.dataset.cal) { const base = calMonth || new Date(new Date().getFullYear(), new Date().getMonth(), 1); calMonth = new Date(base.getFullYear(), base.getMonth() + Number(b.dataset.cal), 1); draw(); return; }
    if (b.dataset.sleep) { await act('sleep', { act: b.dataset.sleep }); return; }
    if (b.dataset.help) { await act('help', { code: b.dataset.help, id: b.dataset.id }); return; }
    if (b.dataset.del) {
      if (!b.classList.contains('sure')) {
        b.classList.add('sure'); b.textContent = 'למחוק?';
        setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.innerHTML = ic('trash'); } }, 3000);
        return;
      }
      await act('del', { type: b.dataset.del, id: b.dataset.id }, 'נמחק');
      return;
    }
    if (b.dataset.saveProfile) {
      await act('settings', { values: { Baby_Name: val('pName'), Baby_Gender: val('pGender'), Birth_Date: val('pBirth') } }, 'נשמר ✓');
      return;
    }
    if (b.dataset.saveSettings) {
      const q1 = val('sQ1'), q2 = val('sQ2');
      await act('settings', { values: { Summary_Time: val('sSum'), Feed_Reminder_Hours: val('sFeed'), Quiet_Hours: q1 && q2 ? q1 + '-' + q2 : '',
        Notify_Other: val('sNotify'), Events_Morning_Time: val('sMorning') } }, 'נשמר ✓');
      return;
    }
    if (b.dataset.invite) {
      const out = await act('invite', {});
      if (out && out.result && out.result.link) {
        tab = 'more'; sub = 'gear'; draw();
        $('inviteOut').innerHTML = '<p class="muted">שולחים את הקישור להורה השני. הוא עובד פעם אחת ובתוקף 48 שעות:</p><div class="link">' + esc(out.result.link) + '</div>';
      }
      return;
    }
    if (b.dataset.logout) { logout(false); return; }
  });
  $('scr').addEventListener('change', async (e) => {
    const c = e.target;
    if (c.dataset && c.dataset.toggle) await act('toggle', { type: c.dataset.toggle, id: c.dataset.id });
  });

  /* ---------- ציור ---------- */
  /** בחירת תינוק בראש המסך, רק כשיש יותר מאחד */
  function babySwitch() {
    const list = D.babies || [];
    if (list.length < 2 || (tab === 'more' && (sub === 'gear' || sub === 'task' || sub === 'cart' || sub === 'bell' || sub === 'cal'))) return '';
    return '<div class="bsw" role="tablist" aria-label="בחירת תינוק">' + list.map((b) => '<button type="button" role="tab" data-baby="' + esc(b.id) + '" aria-selected="' + (b.id === D.baby) + '" class="' + (b.id === D.baby ? 'on' : '') + '">' +
      (b.gender === 'f' ? '👧 ' : '👦 ') + esc(b.name) + '</button>').join('') + '</div>';
  }
  function draw() {
    if (!D) return;
    $('title').textContent = 'מעקב ' + D.settings.Baby_Name;
    drawNav();
    $('scr').innerHTML = babySwitch() + V[tab]();
    applyBars();
  }

  // שעון השינה והזמנים "לפני X" מתעדכנים כל חצי דקה גם בלי שינוי בנתונים
  setInterval(() => { if (D && !sheet.classList.contains('open') && (tab === 'home' || tab === 'sleep')) { const y = window.scrollY; draw(); window.scrollTo(0, y); } }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && token) poll(); });

  /* ---------- התחלה ---------- */
  if (!API || /PASTE_YOUR/.test(API)) { showLogin(); toast('חסרה כתובת ה API בקובץ config.js'); return; }
  token = readToken();
  if (token) start(); else showLogin();
})();
