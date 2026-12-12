/* Clean Dog Club · customer app (stage 1: sign-up, login, home, club card, activity).
   The app only shows what the database calculates: paws, points and vouchers can change at the till only. */
(function () {
  'use strict';

  var cfg = window.CLEANDOG;
  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
  var root = document.getElementById('app');
  var LOGO = 'img/logo-176.png';

  var S = {
    lang: localStorage.getItem('cd_lang') || ((navigator.language || 'it').toLowerCase().indexOf('it') === 0 ? 'it' : 'en'),
    t: null,
    screen: 'loading',
    session: null,
    data: null,          // member state from the database
    history: null,
    form: loadForm(),    // sign-up form, kept until the card exists
    email: '',           // address the code was sent to
    codeFor: 'login',    // 'login' or 'signup'
    code: '',
    busy: false,
    error: '',
    needPrivacy: false,
    os: /android/i.test(navigator.userAgent) ? 'android' : 'iphone'
  };

  // ------------------------------------------------------------------ helpers
  function loadForm() {
    try { return JSON.parse(localStorage.getItem('cd_signup')) || {}; } catch (e) { return {}; }
  }
  function saveForm() { localStorage.setItem('cd_signup', JSON.stringify(S.form)); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function tx(str, vars) {
    return String(str).replace(/\{(\w+)\}/g, function (_, k) { return vars && vars[k] != null ? vars[k] : ''; });
  }
  function num(n) { return Number(n).toLocaleString(S.lang === 'it' ? 'it-IT' : 'en-GB', { maximumFractionDigits: 2 }); }
  function euro(n) { return '€' + num(n); }
  function dayMonth(iso, long) {
    return new Date(iso).toLocaleDateString(S.lang === 'it' ? 'it-IT' : 'en-GB', { day: 'numeric', month: long ? 'long' : 'short' });
  }
  function daysBetween(a, b) { return Math.floor((new Date(b) - new Date(a)) / 86400000); }
  function when(iso) {
    var d = Math.max(0, daysBetween(new Date(), iso));
    var w = S.t.when;
    if (d === 0) return w.today;
    if (d === 1) return w.tomorrow;
    if (d < 14) return tx(w.days, { n: d });
    var weeks = Math.round(d / 7);
    return weeks === 1 ? w.week : tx(w.weeks, { n: weeks });
  }
  function firstName(n) { return String(n || '').trim().split(/\s+/)[0]; }
  function errText(err) {
    var m = (err && (err.message || err.error_description)) || '';
    var e = S.t.err;
    if (e[m]) return tx(e[m], { cost: S.data ? S.data.voucher.points_cost : 100 });
    if (/failed to fetch|network|load failed/i.test(m)) return e.offline;
    if (/rate limit/i.test(m)) return e.rate;
    if (/security purposes|only request this after/i.test(m)) return e.wait;
    if (/signups not allowed|user not found/i.test(m)) return e.noMember;
    if (/expired|invalid|otp/i.test(m)) return e.code;
    return e.generic;
  }

  var ICON = {
    check: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>',
    paw: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-fill"><ellipse cx="5.5" cy="10.5" rx="2" ry="2.6"></ellipse><ellipse cx="9.7" cy="6" rx="2" ry="2.6"></ellipse><ellipse cx="14.3" cy="6" rx="2" ry="2.6"></ellipse><ellipse cx="18.5" cy="10.5" rx="2" ry="2.6"></ellipse><path d="M12 11.2c-3 0-5.4 2.5-5.4 5 0 1.8 1.3 2.8 2.9 2.8 1 0 1.6-.4 2.5-.4s1.5.4 2.5.4c1.6 0 2.9-1 2.9-2.8 0-2.5-2.4-5-5.4-5z"></path></svg>',
    gift: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><rect x="4" y="10" width="16" height="10" rx="1.5"></rect><path d="M3 7h18v3H3zM12 7v13M12 7c-1.5-3.5-5-3.5-5-1.2C7 7 9.5 7 12 7zM12 7c1.5-3.5 5-3.5 5-1.2C17 7 14.5 7 12 7z"></path></svg>',
    home: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><path d="M3 11l9-7 9 7"></path><path d="M5 10v10h14V10"></path></svg>',
    card: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><path d="M14 14h3v3M21 14v3M14 21h3M21 21v-1"></path></svg>',
    book: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><rect x="4" y="5" width="16" height="15" rx="2"></rect><path d="M4 10h16M8 3v4M16 3v4"></path></svg>',
    shop: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><path d="M5 8h14l-1 12H6L5 8z"></path><path d="M9 8V7a3 3 0 016 0v1"></path></svg>'
  };

  // ------------------------------------------------------------------ data
  async function loadStrings() {
    var res = await fetch('i18n/' + S.lang + '.json');
    S.t = await res.json();
    document.documentElement.lang = S.lang;
  }
  async function rpc(name, args) {
    var r = await sb.rpc(name, args || {});
    if (r.error) throw r.error;
    return r.data;
  }
  async function refresh() {
    S.data = await rpc('club_state');
    return S.data;
  }
  // After login: open the card, or create it from the saved sign-up form.
  async function enter() {
    var data = await refresh();
    if (!data && S.form.name && S.form.dog && S.form.privacy) {
      try {
        S.data = await rpc('club_signup', {
          p_name: S.form.name, p_phone: S.form.phone || '', p_dog_name: S.form.dog, p_friend_code: S.form.code || '',
          p_language: S.lang, p_privacy: true, p_marketing: !!S.form.marketing
        });
      } catch (e) {
        S.screen = 'welcome';   // e.g. unknown friend code: back to the form, already signed in
        throw e;
      }
      localStorage.removeItem('cd_signup');
      S.form = {};
      go('install');
      return;
    }
    if (!data) { go('welcome'); return; }
    localStorage.removeItem('cd_signup');
    S.form = {};
    go('home');
  }

  // ------------------------------------------------------------------ screens
  function header() {
    return '<div class="top"><div class="brand"><img src="' + LOGO + '" alt=""><span class="brand-name">CLEAN DOG</span>' +
      '<span class="brand-tag">Club</span></div><div class="top-actions">' +
      '<button class="top-btn" data-act="lang" aria-label="' + esc(S.t.langAria) + '">' + esc(S.t.langBtn) + '</button></div></div>';
  }
  function tabs() {
    var cur = { history: 'card', install: 'dog' }[S.screen] || S.screen;
    function tab(id, icon) {
      return '<button data-go="' + id + '"' + (cur === id ? ' aria-current="page"' : '') + '>' + icon + '<span>' + esc(S.t.tabs[id]) + '</span></button>';
    }
    return '<nav class="tabs">' + tab('home', ICON.home) + tab('card', ICON.card) + tab('book', ICON.book) +
      tab('shop', ICON.shop) + tab('dog', ICON.paw) + '</nav>';
  }
  function errorNote() { return S.error ? '<p class="note orange small" role="alert">' + esc(S.error) + '</p>' : ''; }
  function field(id, label, key, type, extra) {
    return '<div class="field"><label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" type="' + type +
      '" data-field="' + key + '" value="' + esc(S.form[key] || '') + '" ' + (extra || '') + '></div>';
  }
  function checkbox(key, label) {
    return '<button class="check" role="checkbox" data-check="' + key + '" aria-checked="' + (S.form[key] ? 'true' : 'false') + '">' +
      '<span class="box">' + ICON.check + '</span><span>' + esc(label) + '</span></button>';
  }

  function welcome() {
    var w = S.t.welcome;
    var signedIn = !!S.session;
    return '<div class="screen loose">' +
      '<div class="hero"><span class="bubble" style="right:-18px;top:-22px;width:86px;height:86px"></span>' +
      '<span class="bubble" style="right:62px;top:10px;width:22px;height:22px"></span>' +
      '<span class="bubble" style="right:22px;bottom:-14px;width:44px;height:44px"></span>' +
      '<img src="' + LOGO + '" alt=""><div class="col" style="position:relative"><span class="t1">CLEAN DOG</span><span class="t2">SELF DOG WASH</span></div></div>' +
      '<div><h1>' + esc(w.title) + '</h1><p class="sub big">' + esc(signedIn ? w.completeSub : w.sub) + '</p></div>' +
      field('f-name', w.name, 'name', 'text', 'autocomplete="name" maxlength="80"') +
      '<div class="grid2">' +
      (signedIn
        ? '<div class="field"><label for="f-mail">' + esc(w.email) + '</label><input id="f-mail" type="email" value="' + esc(S.session.user.email || '') + '" disabled></div>'
        : field('f-mail', w.email, 'email', 'email', 'autocomplete="email" inputmode="email" autocapitalize="off"')) +
      field('f-phone', w.phone, 'phone', 'tel', 'autocomplete="tel" maxlength="20"') + '</div>' +
      '<div class="grid2">' + field('f-dog', w.dog, 'dog', 'text', 'maxlength="40"') +
      field('f-code', w.code, 'code', 'text', 'placeholder="' + esc(S.t.optional) + '" autocapitalize="characters" maxlength="12"') + '</div>' +
      '<div class="col" style="gap:4px">' + checkbox('privacy', w.privacy) + checkbox('marketing', w.marketing) + '</div>' +
      errorNote() +
      '<button class="btn primary big" data-act="join"' + (S.busy ? ' disabled' : '') + '>' + esc(w.join) + '</button>' +
      (signedIn
        ? '<button class="link grey" data-act="logout">' + esc(S.t.dog.logout) + '</button>'
        : '<button class="link" data-go="login">' + esc(w.have) + '</button>') +
      '</div>';
  }

  function login() {
    var l = S.t.login;
    return '<div class="screen loose"><div><h1 style="line-height:1.2">' + esc(l.title) + '</h1><p class="sub big">' + esc(l.sub) + '</p></div>' +
      '<div class="field"><label for="l-mail">Email</label><input id="l-mail" class="tall" type="email" data-model="email" value="' + esc(S.email) +
      '" autocomplete="email" inputmode="email" autocapitalize="off"></div>' + errorNote() +
      '<button class="btn primary big" data-act="send-login"' + (S.busy ? ' disabled' : '') + '>' + esc(l.send) + '</button>' +
      '<button class="link grey" data-go="welcome">' + esc(l.new) + '</button></div>';
  }

  function code() {
    var l = S.t.login;
    var signup = S.codeFor === 'signup';
    return '<div class="screen loose"><div><h1 style="line-height:1.2">' + esc(signup ? l.signupTitle : l.title) + '</h1>' +
      '<p class="sub big">' + esc(signup ? l.signupSub : l.sub) + '</p></div>' +
      '<p class="note aqua">' + esc(tx(l.sent, { email: S.email })) + '</p>' +
      '<div class="field"><label for="l-code">' + esc(l.codeLabel) + '</label><input id="l-code" class="code" type="text" data-model="code" value="' + esc(S.code) +
      '" inputmode="numeric" autocomplete="one-time-code" maxlength="8"></div>' + errorNote() +
      '<button class="btn cta big" data-act="verify"' + (S.busy ? ' disabled' : '') + '>' + esc(l.enter) + '</button>' +
      '<button class="link" data-act="resend"' + (S.busy ? ' disabled' : '') + '>' + esc(l.again) + '</button>' +
      '<button class="link grey" data-go="' + (signup ? 'welcome' : 'login') + '">' + esc(l.changeEmail) + '</button></div>';
  }

  function install() {
    var i = S.t.install;
    var steps = i[S.os].map(function (s, n) {
      return '<div class="step"><span class="n">' + (n + 1) + '</span><span class="tx">' + esc(s) + '</span></div>';
    }).join('');
    return '<div class="screen loose"><div><h1 style="line-height:1.2">' + esc(i.title) + '</h1><p class="sub big">' + esc(i.sub) + '</p></div>' +
      '<div class="seg" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">' +
      '<button data-os="iphone" aria-pressed="' + (S.os === 'iphone') + '">iPhone</button>' +
      '<button data-os="android" aria-pressed="' + (S.os === 'android') + '">Android</button></div>' +
      '<div class="card steps">' + steps + '</div>' +
      '<div class="app-icon"><img src="' + LOGO + '" alt=""><span>Clean Dog</span></div>' +
      '<button class="btn cta big" data-go="home">' + esc(i.done) + '</button>' +
      '<button class="link grey" data-go="home">' + esc(i.later) + '</button></div>';
  }

  function home() {
    var d = S.data, h = S.t.home;
    var dog = d.dog.name, need = d.paws.needed, count = Math.min(d.paws.count, need);
    var free = d.free_washes[0];
    var last = h.lastNone;
    if (d.last_wash_at) {
      var days = Math.max(0, daysBetween(d.last_wash_at, new Date()));
      var weeks = Math.round(days / 7);
      last = days === 0 ? h.lastToday : days === 1 ? h.lastDay : days < 7 ? h.lastDays : weeks === 1 ? h.lastWeek : h.lastWeeks;
      last = tx(last, { dog: dog, n: days < 7 ? days : weeks });
    }
    var stamps = '';
    for (var i = 1; i <= need; i++) stamps += '<div class="stamp' + (i <= count ? ' on' : '') + '">' + ICON.paw + '</div>';
    stamps += '<div class="stamp gift' + (free ? ' on' : '') + '" role="img" aria-label="' + esc(h.freeAria) + '">' + ICON.gift + '</div>';
    var left = need - count;
    var line = free ? tx(h.freeReady, { date: dayMonth(free.expires_at, true) }) : left === 1 ? h.more1 : tx(h.more, { k: left });
    var exp = d.paws.oldest_expires_at ? '<span class="soft">' + esc(tx(h.pawExp, { when: when(d.paws.oldest_expires_at) })) + '</span>' : '';
    var amount = euro(d.voucher.amount), ready = d.points.vouchers_ready;
    var vt = ready > 1 ? tx(h.vouchers, { n: ready, amount: amount }) : ready === 1 ? tx(h.voucher1, { amount: amount })
      : tx(h.voucherMore, { k: d.voucher.points_cost - d.points.balance, amount: amount });
    var rate = Number(d.points.rate) === 1 ? h.rate1 : tx(h.rate, { r: num(d.points.rate) });
    return '<div class="screen"><div><h1>' + esc(tx(h.hello, { name: firstName(d.member.name), dog: dog })) + '</h1><p class="sub">' + esc(last) + '</p></div>' +
      '<div class="blue-card"><span class="bubble" style="right:-26px;top:-30px;width:110px;height:110px"></span>' +
      '<span class="bubble" style="left:-20px;bottom:-28px;width:80px;height:80px;background:rgba(255,255,255,0.07)"></span>' +
      '<div class="row" style="align-items:baseline"><span class="fredoka" style="font-weight:600;font-size:18px">' + esc(h.cardTitle) + '</span>' +
      '<span class="heavy" style="color:#FFC27A">' + esc(tx(h.count, { c: count, n: need })) + '</span></div>' +
      '<div class="stamps" style="grid-template-columns:repeat(' + (need + 1) + ',minmax(0,1fr))">' + stamps + '</div>' +
      '<div class="col" style="gap:2px"><span class="bold">' + esc(line) + '</span>' + exp + '</div></div>' +
      '<div class="home-grid"><div class="card" style="grid-column:span 2"><span class="muted small" style="font-weight:600">' + esc(h.points) + '</span>' +
      '<span class="big-number">' + num(d.points.balance) + '</span><span class="muted small">' + esc(vt) + '</span></div>' +
      '<div class="card" style="grid-column:span 3"><span class="muted small" style="font-weight:600">' + esc(h.level) + '</span>' +
      '<span class="level-name">' + esc(S.t.levels[d.member.level]) + '</span><span class="muted small">' + esc(rate) + '</span></div></div>' +
      '<button class="btn cta big" data-go="card">' + esc(h.cta) + '</button></div>';
  }

  function qrSvg(text) {
    var q = window.qrcode(0, 'M');
    q.addData(text);
    q.make();
    var n = q.getModuleCount(), path = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) path += 'M' + c + ' ' + r + 'h1v1h-1z';
    return '<svg viewBox="-2 -2 ' + (n + 4) + ' ' + (n + 4) + '" shape-rendering="crispEdges"><rect x="-2" y="-2" width="' + (n + 4) + '" height="' + (n + 4) +
      '" fill="#FFFFFF"></rect><path d="' + path + '" fill="#0B1533"></path></svg>';
  }

  function card() {
    var d = S.data, c = S.t.card;
    var need = d.paws.needed, count = Math.min(d.paws.count, need), left = need - count;
    var free = d.free_washes[0];
    var amount = euro(d.voucher.amount), pending = !!d.voucher.pending;
    var canUse = d.points.balance >= d.voucher.points_cost;
    var rules = tx(c.rules, { min: euro(d.voucher.min_spend) });
    if (d.points.expiring) rules += ' ' + tx(c.ptsExp, { p: num(d.points.expiring.points), when: when(d.points.expiring.at) });
    return '<div class="screen"><div class="row" style="gap:8px"><h1>' + esc(c.title) + '</h1><button class="link" data-go="history">' + esc(c.history) + '</button></div>' +
      '<div class="card qr-card"><div class="qr" role="img" aria-label="' + esc(c.qrAria) + '">' + qrSvg(d.qr) + '</div>' +
      '<span class="heavy" style="font-size:17px">' + esc(d.member.name + ' · ' + d.dog.name) + '</span>' +
      '<div class="row" style="gap:8px"><span class="muted">' + esc(tx(c.memberNo, { no: d.member.member_no })) + '</span>' +
      '<span class="chip blue">' + esc(S.t.levels[d.member.level]) + '</span></div></div>' +
      '<p class="muted">' + esc(c.hint) + '</p>' +
      '<div class="card list"><div class="item"><div class="col"><span class="bold">' + esc(c.wash) + '</span><span class="muted small">' +
      esc(free ? tx(c.washReadySub, { date: dayMonth(free.expires_at, true) }) : tx(c.washSub, { c: count, n: need, m: num(d.rules.free_wash_valid_months) })) + '</span></div>' +
      '<span class="chip aqua">' + esc(free ? c.washReady : left === 1 ? c.washMissing1 : tx(c.washMissing, { k: left })) + '</span></div>' +
      '<div class="item"><div class="col"><span class="bold">' + esc(tx(c.voucher, { amount: amount })) + '</span><span class="muted small">' +
      esc(tx(c.voucherSub, { cost: d.voucher.points_cost, p: num(d.points.balance) })) + '</span></div>' +
      '<button class="btn fixed ' + (pending || canUse ? 'primary' : 'off') + '" data-act="voucher"' + (S.busy || (!pending && !canUse) ? ' disabled' : '') + '>' +
      esc(pending ? c.undo : c.use) + '</button></div></div>' +
      (pending ? '<p class="note orange">' + esc(tx(c.voucherOn, { amount: amount })) + '</p>' : '') + errorNote() +
      '<p class="muted small">' + esc(rules) + '</p></div>';
  }

  function history() {
    var h = S.t.history;
    var body;
    if (!S.history) body = '<p class="loading">' + esc(S.t.loading) + '</p>';
    else if (!S.history.length) body = '<p class="card">' + esc(h.empty) + '</p>';
    else {
      body = '<div class="card list">' + S.history.map(function (e) {
        var v = '';
        if (e.paws) v = (e.paws > 0 ? '+' : '−') + tx(Math.abs(e.paws) === 1 ? h.paw : h.paws, { n: Math.abs(e.paws) });
        else if (e.points) v = (e.points > 0 ? '+' : '−') + tx(h.points, { n: num(Math.abs(e.points)) });
        var plus = e.paws > 0 || e.points > 0 || e.kind === 'free_wash_unlocked';
        return '<div class="item short"><span class="col"><span class="bold">' + esc(h.kinds[e.kind] || e.kind) + '</span>' +
          '<span class="muted tiny">' + esc(dayMonth(e.at)) + '</span></span>' +
          '<span class="heavy small" style="flex:none;color:' + (plus ? 'var(--blue)' : 'var(--muted)') + '">' + esc(v) + '</span></div>';
      }).join('') + '</div>';
    }
    return '<div class="screen"><div><h1>' + esc(h.title) + '</h1><p class="sub">' + esc(h.sub) + '</p></div>' + body + '</div>';
  }

  function dog() {
    var d = S.data, t = S.t;
    return '<div class="screen"><div><h1 style="line-height:1.2">' + esc(d.dog.name) + '</h1>' +
      '<p class="sub">' + esc(tx(t.dog.member, { name: d.member.name, no: d.member.member_no })) + '</p></div>' +
      '<div class="grid3"><button class="btn soft small" data-go="history">' + esc(t.card.history) + '</button>' +
      '<button class="btn soft small" data-go="install">' + esc(t.dog.install) + '</button>' +
      '<button class="btn outline small" data-act="logout">' + esc(t.dog.logout) + '</button></div></div>';
  }

  function soon(title) {
    return '<div class="screen"><h1>' + esc(title) + '</h1><p class="card">' + esc(S.t.soon.text) + '</p></div>';
  }

  var SCREENS = {
    welcome: welcome, login: login, code: code, install: install, home: home, card: card, history: history, dog: dog,
    book: function () { return soon(S.t.soon.bookTitle); },
    shop: function () { return soon(S.t.soon.shopTitle); }
  };
  var WITH_TABS = ['home', 'card', 'history', 'dog', 'book', 'shop'];

  function render() {
    if (!S.t) return;
    if (S.screen === 'loading') {
      root.innerHTML = header() + '<div class="page"><p class="loading">' + esc(S.t.loading) + '</p></div>';
      return;
    }
    var withTabs = WITH_TABS.indexOf(S.screen) >= 0 || (S.screen === 'install' && S.data && S.fromDog);
    root.innerHTML = header() + '<div class="page' + (withTabs ? ' with-tabs' : '') + '">' + SCREENS[S.screen]() + '</div>' + (withTabs ? tabs() : '');
  }

  function go(screen) {
    if (WITH_TABS.indexOf(screen) >= 0 && !S.data) screen = S.session ? 'welcome' : 'welcome';
    S.fromDog = screen === 'install' && S.screen === 'dog';
    S.screen = screen;
    S.error = '';
    S.busy = false;
    render();
    window.scrollTo(0, 0);
    if (screen === 'history') {
      S.history = null;
      rpc('club_history').then(function (h) { S.history = h || []; if (S.screen === 'history') render(); })
        .catch(function (e) { S.error = errText(e); S.history = []; render(); });
    }
  }

  // ------------------------------------------------------------------ actions
  async function run(fn) {
    if (S.busy) return;
    S.busy = true; S.error = '';
    render();
    try { await fn(); } catch (e) { S.error = errText(e); }
    S.busy = false;
    render();
  }

  async function sendCode(create) {
    var r = await sb.auth.signInWithOtp({ email: S.email, options: { shouldCreateUser: create, emailRedirectTo: location.origin + '/' } });
    if (r.error) throw r.error;
  }

  var ACTIONS = {
    lang: function () {
      S.lang = S.lang === 'it' ? 'en' : 'it';
      localStorage.setItem('cd_lang', S.lang);
      loadStrings().then(render);
      if (S.data) rpc('club_set_language', { p_language: S.lang }).catch(function () {});
    },
    join: function () {
      var w = S.t.welcome, f = S.form;
      f.name = (f.name || '').trim(); f.dog = (f.dog || '').trim(); f.email = (f.email || '').trim().toLowerCase();
      saveForm();
      S.needPrivacy = false;
      if (f.name.length < 2) { S.error = w.needName; return render(); }
      if (!S.session && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) { S.error = w.needEmail; return render(); }
      if (!f.dog) { S.error = w.needDog; return render(); }
      if (!f.privacy) { S.error = w.needPrivacy; return render(); }
      run(async function () {
        if (S.session) { await enter(); return; }
        S.email = f.email; S.codeFor = 'signup'; S.code = '';
        await sendCode(true);
        S.screen = 'code';
      });
    },
    'send-login': function () {
      S.email = (S.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(S.email)) { S.error = S.t.welcome.needEmail; return render(); }
      run(async function () {
        S.codeFor = 'login'; S.code = '';
        await sendCode(false);
        S.screen = 'code';
      });
    },
    resend: function () { run(function () { return sendCode(S.codeFor === 'signup'); }); },
    verify: function () {
      var token = (S.code || '').replace(/\D/g, '');
      if (token.length < 6) { S.error = S.t.err.code; return render(); }
      run(async function () {
        var r = await sb.auth.verifyOtp({ email: S.email, token: token, type: 'email' });
        if (r.error) throw r.error;
        S.session = r.data.session;
        S.code = '';
        await enter();
      });
    },
    voucher: function () {
      run(async function () {
        S.data = await rpc(S.data.voucher.pending ? 'club_voucher_cancel' : 'club_voucher_request');
      });
    },
    logout: function () {
      run(async function () {
        await sb.auth.signOut();
        S.session = null; S.data = null; S.history = null; S.email = '';
        S.screen = 'welcome';
      });
    }
  };

  root.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act],[data-go],[data-check],[data-os]');
    if (!el || el.disabled) return;
    if (el.dataset.act) ACTIONS[el.dataset.act]();
    else if (el.dataset.go) go(el.dataset.go);
    else if (el.dataset.check) { S.form[el.dataset.check] = !S.form[el.dataset.check]; saveForm(); S.error = ''; render(); }
    else if (el.dataset.os) { S.os = el.dataset.os; render(); }
  });
  root.addEventListener('input', function (ev) {
    var el = ev.target;
    if (el.dataset.field) { S.form[el.dataset.field] = el.value; saveForm(); }
    else if (el.dataset.model) S[el.dataset.model] = el.value;
  });
  root.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT') return;
    var act = { login: 'send-login', code: 'verify', welcome: 'join' }[S.screen];
    if (act) { ev.preventDefault(); ACTIONS[act](); }
  });

  // Keep the card up to date: what staff add at the till shows here within seconds.
  function live() {
    if (document.visibilityState !== 'visible' || !S.data || S.busy) return;
    if (['home', 'card'].indexOf(S.screen) < 0) return;
    var before = JSON.stringify(S.data);
    refresh().then(function () {
      var a = JSON.parse(before), b = JSON.parse(JSON.stringify(S.data));
      delete a.now; delete b.now;
      if (JSON.stringify(a) !== JSON.stringify(b) && !S.busy) render();
    }).catch(function () {});
  }
  setInterval(live, 8000);
  document.addEventListener('visibilitychange', live);

  // ------------------------------------------------------------------ start
  (async function start() {
    try {
      await loadStrings();
      render();
      var r = await sb.auth.getSession();
      S.session = r.data.session;
      if (S.session) await enter(); else go('welcome');
    } catch (e) {
      if (!S.t) { root.innerHTML = '<div class="page"><p class="loading">Clean Dog Club: connessione assente. Riprova.</p></div>'; return; }
      S.screen = S.session ? 'welcome' : 'welcome';
      S.error = errText(e);
      render();
    }
    sb.auth.onAuthStateChange(function (event, session) {
      S.session = session;
      if (event === 'SIGNED_OUT' && S.data) { S.data = null; go('welcome'); }
    });
  })();
})();
