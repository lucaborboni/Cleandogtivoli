/* Clean Dog Club · customer app (sign-up, login, home, club card, activity, bookings, wash packages, shop, food timer,
   levels, friends, challenge, offers, notifications, dog profile and album, info, terms, privacy).
   The app only shows what the database calculates: paws, points and vouchers can change at the till only. */
(function () {
  'use strict';

  var cfg = window.CLEANDOG;
  // Opened from the email link: the new login replaces any older one kept on this phone.
  // Two logins handled at the same moment can leave the app with none.
  if (/[#&]access_token=/.test(location.hash)) {
    try { localStorage.removeItem('sb-' + cfg.supabaseUrl.split('//')[1].split('.')[0] + '-auth-token'); } catch (e) { /* storage not available */ }
  }
  // The "forgot password" link: read now, because the library clears the address as soon as it starts.
  var fromReset = /[#&]type=recovery/.test(location.hash);
  var badLink = /[#&]error(_code)?=/.test(location.hash);
  // The QR code of the tablet at the counter: a pass that opens the new member's card, once.
  var counterPass = (/[#&]banco=([0-9a-f.-]+)/.exec(location.hash) || [])[1] || '';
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
    bookData: null,      // bookable days and the member's booking
    bkDay: null,
    bkSlot: null,
    shop: null,          // products on sale and the member's orders
    cart: loadCart(), cat: 'all', pickup: null, orderSent: false,
    offers: null, ofFilter: 'all',   // offers and news
    notes: null,         // notifications
    prefs: null,         // message choices and consents
    info: null,          // opening hours, contacts, rule numbers
    photos: null, photoUrls: {}, photoUrlsAt: 0, photoCaption: '',
    dogEdit: null, delAsk: false, exported: false, copied: false, notice: '',
    form: loadForm(),    // sign-up form, kept until the card exists
    email: '',           // address typed in the login screens
    pw: '',              // password being typed: never saved on the phone
    pwSaved: false, resetSent: false,
    busy: false,
    error: '',
    needPrivacy: false,
    os: /android/i.test(navigator.userAgent) ? 'android' : 'iphone'
  };

  // ------------------------------------------------------------------ helpers
  function loadForm() {
    try { return JSON.parse(localStorage.getItem('cd_signup')) || {}; } catch (e) { return {}; }
  }
  function loadCart() {
    try { return JSON.parse(localStorage.getItem('cd_cart')) || {}; } catch (e) { return {}; }
  }
  function saveCart() { localStorage.setItem('cd_cart', JSON.stringify(S.cart)); }
  function cartCount() { return Object.keys(S.cart).reduce(function (a, k) { return a + S.cart[k]; }, 0); }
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
  function fullDate(iso) {
    return new Date(iso).toLocaleDateString(S.lang === 'it' ? 'it-IT' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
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
    if (m === 'BAD_PHOTO') return S.t.album.bad;
    if (m === 'PUSH_FAILED') return S.t.push.failed;
    if (m === 'SESSION_LOST') return S.t.err.session;
    if (e[m]) return tx(e[m], { cost: S.data ? S.data.voucher.points_cost : 100 });
    if (/failed to fetch|network|load failed/i.test(m)) return e.offline;
    if (/rate limit/i.test(m)) return e.rate;
    if (/security purposes|only request this after/i.test(m)) return e.wait;
    if (/invalid login credentials/i.test(m)) return e.badLogin;
    if (/different from the old/i.test(m)) return e.samePassword;
    if (/password should/i.test(m)) return e.BAD_PASSWORD;
    if (/reauthentication/i.test(m)) return e.reauth;
    return e.generic;
  }

  var ICON = {
    check: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>',
    paw: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-fill"><ellipse cx="5.5" cy="10.5" rx="2" ry="2.6"></ellipse><ellipse cx="9.7" cy="6" rx="2" ry="2.6"></ellipse><ellipse cx="14.3" cy="6" rx="2" ry="2.6"></ellipse><ellipse cx="18.5" cy="10.5" rx="2" ry="2.6"></ellipse><path d="M12 11.2c-3 0-5.4 2.5-5.4 5 0 1.8 1.3 2.8 2.9 2.8 1 0 1.6-.4 2.5-.4s1.5.4 2.5.4c1.6 0 2.9-1 2.9-2.8 0-2.5-2.4-5-5.4-5z"></path></svg>',
    gift: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><rect x="4" y="10" width="16" height="10" rx="1.5"></rect><path d="M3 7h18v3H3zM12 7v13M12 7c-1.5-3.5-5-3.5-5-1.2C7 7 9.5 7 12 7zM12 7c1.5-3.5 5-3.5 5-1.2C17 7 14.5 7 12 7z"></path></svg>',
    home: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><path d="M3 11l9-7 9 7"></path><path d="M5 10v10h14V10"></path></svg>',
    card: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><path d="M14 14h3v3M21 14v3M14 21h3M21 21v-1"></path></svg>',
    book: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><rect x="4" y="5" width="16" height="15" rx="2"></rect><path d="M4 10h16M8 3v4M16 3v4"></path></svg>',
    shop: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><path d="M5 8h14l-1 12H6L5 8z"></path><path d="M9 8V7a3 3 0 016 0v1"></path></svg>',
    lock: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 018 0v3"></path></svg>'
  };

  ICON.bell = '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><path d="M6 17V11a6 6 0 0112 0v6l1.5 2h-15L6 17z"></path><path d="M10 21h4"></path></svg>';

  // ------------------------------------------------------------------ data
  async function loadStrings() {
    var res = await fetch('i18n/' + S.lang + '.json');
    S.t = await res.json();
    document.documentElement.lang = S.lang;
  }
  // ---- keeping the login alive
  // The database refuses a call that arrives without a valid login. When that happens to a member who is logged in,
  // the app first tries to put the login back (fresh token, or the last working login kept in memory) and repeats the call.
  // Only if that fails does it show the login screen, with a clear message, instead of errors on every screen.
  var kept = null;        // last working login
  var leaving = false;    // true while the member signs out on purpose
  var recovering = null;
  function isAuthError(e) {
    return !!e && (e.code === '42501' || e.code === 'PGRST301' || e.code === 'PGRST302' || e.code === 'PGRST303' || e.status === 401 || /jwt/i.test(e.message || ''));
  }
  function recover() {
    if (recovering) return recovering;
    recovering = (async function () {
      try {
        var cur = (await sb.auth.getSession()).data.session;
        if (cur) {
          var r = await sb.auth.refreshSession();
          if (!r.error && r.data.session) return true;
        }
        if (kept && kept.refresh_token) {
          var s = await sb.auth.setSession({ access_token: kept.access_token, refresh_token: kept.refresh_token });
          if (!s.error && s.data.session) return true;
        }
      } catch (e) { /* treated as not recovered */ }
      return false;
    })();
    recovering.then(function () { recovering = null; }, function () { recovering = null; });
    return recovering;
  }
  function sessionLost() {
    kept = null;
    clearMember();
    S.busy = false; S.screen = 'login'; S.error = S.t.err.session;
    render();
  }
  async function rpc(name, args) {
    var r = await sb.rpc(name, args || {});
    if (r.error && isAuthError(r.error) && (S.data || S.session) && !leaving) {
      if (await recover()) r = await sb.rpc(name, args || {});
      if (r.error && isAuthError(r.error)) { sessionLost(); throw new Error('SESSION_LOST'); }
    }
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
      '<span class="brand-tag">Club</span></div><div class="top-actions">' + bellBtn() +
      '<button class="top-btn" data-act="lang" aria-label="' + esc(S.t.langAria) + '">' + esc(S.t.langBtn) + '</button></div></div>';
  }
  function tabs() {
    var cur = { history: 'card', install: 'dog', packs: 'book', basket: 'shop', levels: 'home', offers: 'home', notes: 'home',
      friends: 'dog', settings: 'dog', album: 'dog', info: 'dog', terms: 'dog', privacy: 'dog' }[S.screen] || S.screen;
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
      (S.notice ? '<p class="note aqua">' + esc(S.notice) + '</p>' : '') +
      field('f-name', w.name, 'name', 'text', 'autocomplete="name" maxlength="80"') +
      '<div class="grid2">' +
      (signedIn
        ? '<div class="field"><label for="f-mail">' + esc(w.email) + '</label><input id="f-mail" type="email" value="' + esc(S.session.user.email || '') + '" disabled></div>'
        : field('f-mail', w.email, 'email', 'email', 'autocomplete="email" inputmode="email" autocapitalize="off"')) +
      field('f-phone', w.phone, 'phone', 'tel', 'autocomplete="tel" maxlength="20"') + '</div>' +
      (signedIn ? '' : pwField('f-pw', w.password, 'new-password')) +
      '<div class="grid2">' + field('f-dog', w.dog, 'dog', 'text', 'maxlength="40"') +
      field('f-code', w.code, 'code', 'text', 'placeholder="' + esc(S.t.optional) + '" autocapitalize="characters" maxlength="12"') + '</div>' +
      '<div class="col" style="gap:4px">' + checkbox('privacy', w.privacy) + checkbox('marketing', w.marketing) + '</div>' +
      errorNote() +
      '<button class="btn primary big" data-act="join"' + (S.busy ? ' disabled' : '') + '>' + esc(w.join) + '</button>' +
      (signedIn
        ? '<button class="link grey" data-act="logout">' + esc(S.t.dog.logout) + '</button>'
        : '<button class="link" data-go="login">' + esc(w.have) + '</button>') +
      '<button class="link grey small" data-go="terms">' + esc(w.terms) + '</button></div>';
  }

  function login() {
    var l = S.t.login;
    return '<div class="screen loose"><div><h1 style="line-height:1.2">' + esc(l.title) + '</h1><p class="sub big">' + esc(l.sub) + '</p></div>' +
      '<div class="field"><label for="l-mail">Email</label><input id="l-mail" class="tall" type="email" data-model="email" value="' + esc(S.email) +
      '" autocomplete="username" inputmode="email" autocapitalize="off"></div>' + pwField('l-pw', l.password, 'current-password') + errorNote() +
      '<button class="btn primary big" data-act="log-in"' + (S.busy ? ' disabled' : '') + '>' + esc(l.enter) + '</button>' +
      '<button class="link" data-go="forgot">' + esc(l.forgot) + '</button>' +
      '<button class="link grey" data-go="welcome">' + esc(l.new) + '</button></div>';
  }

  function pwField(id, label, auto) {
    return '<div class="field"><label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" class="tall" type="password" data-model="pw" value="' +
      esc(S.pw) + '" autocomplete="' + auto + '" autocapitalize="off" maxlength="72"></div>';
  }
  // Forgot password, or first time with a password: an email with a link to choose one.
  function forgot() {
    var p = S.t.password;
    return '<div class="screen loose"><div><h1 style="line-height:1.2">' + esc(p.forgotTitle) + '</h1><p class="sub big">' + esc(p.forgotSub) + '</p></div>' +
      (S.resetSent ? '<p class="note aqua" role="status">' + esc(tx(p.sent, { email: S.email })) + '</p>' : '') +
      '<div class="field"><label for="g-mail">Email</label><input id="g-mail" class="tall" type="email" data-model="email" value="' + esc(S.email) +
      '" autocomplete="email" inputmode="email" autocapitalize="off"></div>' + errorNote() +
      '<button class="btn primary big" data-act="send-reset"' + (S.busy ? ' disabled' : '') + '>' + esc(S.resetSent ? p.sendAgain : p.send) + '</button>' +
      '<button class="link" data-go="login">' + esc(p.back) + '</button></div>';
  }
  // Opened from that link.
  function newpass() {
    var p = S.t.password, mail = S.session ? S.session.user.email : '';
    return '<div class="screen loose"><div><h1 style="line-height:1.2">' + esc(S.fromCounter ? p.counterTitle : p.newTitle) + '</h1><p class="sub big">' +
      esc(S.fromCounter ? tx(p.counterSub, { email: mail }) : p.newSub) + '</p></div>' +
      (S.fromCounter && S.data && S.data.points.balance > 0 ? '<p class="note orange">' + esc(tx(p.counterGift, { n: num(S.data.points.balance) })) + '</p>' : '') +
      // The phone saves the password together with the email.
      '<input type="email" autocomplete="username" value="' + esc(mail) + '" readonly hidden>' +
      pwField('n-pw', p.label, 'new-password') + errorNote() +
      '<button class="btn cta big" data-act="new-password"' + (S.busy ? ' disabled' : '') + '>' + esc(p.save) + '</button>' +
      (S.fromCounter ? '<button class="link grey" data-go="install">' + esc(p.skip) + '</button>' : '') + '</div>';
  }
  // ---- one-time passes (app-pass function)
  async function passCall(body, token) {
    var h = { 'Content-Type': 'application/json', apikey: cfg.supabaseKey };
    if (token) h.Authorization = 'Bearer ' + token;
    var res = await fetch(cfg.supabaseUrl + '/functions/v1/app-pass', { method: 'POST', headers: h, body: JSON.stringify(body) });
    return res.json();
  }
  // Logs in with a pass. A login already on this phone is replaced only if the pass is good.
  async function usePass(pass) {
    var r = await passCall({ action: 'redeem', pass: pass });
    if (!r.ok) throw new Error(/^PASS_/.test(r.error || '') ? 'passBad' : 'generic');
    var v = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'magiclink' });
    if (v.error) throw v.error;
    S.session = kept = v.data.session;
  }
  // iPhone: the Home Screen app does not see Safari's login, but since iOS 17.2 it starts with a copy of its cookies.
  // A one-time pass left in a cookie lets it log in by itself; on older phones the member types email and password.
  var standalone = navigator.standalone === true;
  function passCookie(value, seconds) {
    document.cookie = 'cd_pass=' + value + '; path=/; max-age=' + seconds + '; samesite=strict' + (location.protocol === 'https:' ? '; secure' : '');
  }
  async function leavePass() {
    if (navigator.standalone !== false || !S.session) return;   // only Safari on iPhone and iPad
    try {
      var cur = (await sb.auth.getSession()).data.session;
      var r = await passCall({ action: 'handoff' }, cur && cur.access_token);
      if (r.ok) passCookie(r.pass, r.minutes * 60);
    } catch (e) { /* the member types the password instead */ }
  }
  async function takePass() {
    var m = standalone && /(?:^|; )cd_pass=([0-9a-f.-]+)/.exec(document.cookie);
    if (!m) return;
    passCookie('', 0);
    try { await usePass(m[1]); } catch (e) { /* the login screen follows */ }
  }

  function hasPassword() { return !!(S.session && S.session.user.user_metadata && S.session.user.user_metadata.has_password); }
  // For a member who is logged in: choose or change the password.
  function passwordCard(sub) {
    var p = S.t.password;
    return '<div class="card"><span class="bold">' + esc(p.cardTitle) + '</span><span class="muted small">' + esc(sub || (hasPassword() ? p.cardChange : p.cardSub)) + '</span>' +
      (S.pwSaved ? '<p class="note aqua small" role="status">' + esc(p.saved) + '</p>' : '') +
      pwField('c-pw', p.label, 'new-password') +
      '<button class="btn soft" data-act="save-password"' + (S.busy ? ' disabled' : '') + '>' + esc(p.save) + '</button></div>';
  }
  // On iPhone the Home Screen app has its own login, so the member needs the password there.
  function installPassword() {
    var p = S.t.password;
    if (!hasPassword() || S.pwSaved) return passwordCard(p.iphoneSet) + errorNote();
    return '<p class="note aqua small">' + esc(navigator.standalone === false ? p.iphoneAuto : p.iphoneNote) + '</p>';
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
      '<div class="card steps">' + steps + '</div>' + (S.data && S.os === 'iphone' ? installPassword() : '') +
      '<div class="app-icon"><img src="' + LOGO + '" alt=""><span>Clean Dog</span></div>' +
      '<button class="btn cta big" data-go="home">' + esc(i.done) + '</button>' +
      '<button class="link grey" data-go="home">' + esc(i.later) + '</button></div>';
  }

  // The active wash package, as a second card: one paw for each wash of the package, filled as they are used.
  function packCard() {
    var d = S.data, h = S.t.home, a = d.package && d.package.active;
    if (!a) return '';
    var until = a.expires_at ? '<span class="soft">' + esc(tx(h.packUntil, { date: fullDate(a.expires_at) })) + '</span>' : '';
    var head = '<span class="fredoka" style="font-weight:600;font-size:18px">' + esc(tx(h.packTitle, { name: a.name })) + '</span>';
    if (a.washes_total == null) {
      return '<button class="blue-card pack-card" data-go="packs"><div class="row" style="align-items:baseline">' + head + '</div>' +
        '<div class="col" style="gap:2px"><span class="bold">' + esc(h.packUnl) + '</span>' + until + '</div></button>';
    }
    var total = Number(a.washes_total), left = Math.max(0, Number(a.washes_left)), used = Math.max(0, total - left), stamps = '';
    for (var i = 1; i <= total; i++) stamps += '<div class="stamp' + (i <= used ? ' on' : '') + '">' + ICON.paw + '</div>';
    var line = left === 0 ? h.packNone : left === 1 ? h.packLeft1 : tx(h.packLeft, { n: left });
    return '<button class="blue-card pack-card" data-go="packs"><div class="row" style="align-items:baseline">' + head +
      '<span class="heavy" style="color:#FFC27A">' + esc(tx(h.packCount, { c: used, n: total })) + '</span></div>' +
      '<div class="stamps" style="grid-template-columns:repeat(' + Math.min(total, 5) + ',minmax(0,1fr))">' + stamps + '</div>' +
      '<div class="col" style="gap:2px"><span class="bold">' + esc(line) + '</span>' + (until || '<span class="soft">' + esc(h.packHint) + '</span>') + '</div></button>';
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
    var ords = d.orders || [], ord = ords.filter(function (o) { return o.status === 'ready'; })[0] || ords.filter(function (o) { return o.status === 'sent'; })[0];
    var ordNote = ord ? '<button class="strip aqua" data-go="basket"><span>' + esc(ord.status === 'ready' ? h.orderReady : h.orderSent) + '</span><span aria-hidden="true" class="chev">›</span></button>' : '';
    return '<div class="screen"><div><h1>' + esc(tx(h.hello, { name: firstName(d.member.name), dog: dog })) + '</h1><p class="sub">' + esc(last) + '</p></div>' + ordNote + halfNote() +
      '<div class="blue-card"><span class="bubble" style="right:-26px;top:-30px;width:110px;height:110px"></span>' +
      '<span class="bubble" style="left:-20px;bottom:-28px;width:80px;height:80px;background:rgba(255,255,255,0.07)"></span>' +
      '<div class="row" style="align-items:baseline"><span class="fredoka" style="font-weight:600;font-size:18px">' + esc(h.cardTitle) + '</span>' +
      '<span class="heavy" style="color:#FFC27A">' + esc(tx(h.count, { c: count, n: need })) + '</span></div>' +
      '<div class="stamps" style="grid-template-columns:repeat(' + (need + 1) + ',minmax(0,1fr))">' + stamps + '</div>' +
      '<div class="col" style="gap:2px"><span class="bold">' + esc(line) + '</span>' + exp + '</div></div>' + packCard() +
      '<div class="home-grid"><div class="card" style="grid-column:span 2"><span class="muted small" style="font-weight:600">' + esc(h.points) + '</span>' +
      '<span class="big-number">' + num(d.points.balance) + '</span><span class="muted small">' + esc(vt) + '</span></div>' +
      levelCard() + '</div>' + challengeCard() + offerCard() +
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
        return '<div class="item short"><span class="col"><span class="bold">' + esc(tx(h.kinds[e.kind] || e.kind, { name: e.name || '' })) + '</span>' +
          '<span class="muted tiny">' + esc(dayMonth(e.at)) + '</span></span>' +
          '<span class="heavy small" style="flex:none;color:' + (plus ? 'var(--blue)' : 'var(--muted)') + '">' + esc(v) + '</span></div>';
      }).join('') + '</div>';
    }
    return '<div class="screen"><div><h1>' + esc(h.title) + '</h1><p class="sub">' + esc(h.sub) + '</p></div>' + body + '</div>';
  }

  function dog() {
    var d = S.data, t = S.t, g = d.dog, td = t.dog;
    if (S.dogEdit) return dogEdit();
    var meta = [g.breed, g.size ? td.size[g.size] : null, g.coat ? td.coat[g.coat] : null].filter(Boolean).join(' · ');
    var bday = '';
    if (g.birthday) {
      var when = localDate(g.birthday).toLocaleDateString(loc(), { day: 'numeric', month: 'long' });
      bday = '<p class="note aqua small">' + esc(tx(d.level.level === 'friend' ? td.bday : td.bdayGift, { date: when })) + '</p>';
    }
    var links = ['friends', 'levels', 'offers', 'settings', 'info', 'terms', 'privacy', 'history'].map(function (k) {
      return '<button class="item short" data-go="' + k + '"><span class="bold">' + esc(td.links[k]) + '</span><span class="chev" aria-hidden="true">›</span></button>';
    }).join('');
    return '<div class="screen"><div class="row" style="align-items:flex-start;gap:8px"><div><h1 style="line-height:1.2">' + esc(g.name) + '</h1>' +
      (meta ? '<p class="sub">' + esc(meta) + '</p>' : '') +
      '<p class="muted small" style="margin:2px 0 0">' + esc(tx(td.member, { name: d.member.name, no: d.member.member_no })) + '</p></div>' +
      '<button class="link" style="flex:none" data-act="dog-edit">' + esc(td.edit) + '</button></div>' + bday + errorNote() +
      rhythmCard() + foodCard() + albumCard() + '<div class="card list links">' + links + '</div>' +
      '<div class="grid2 tight"><button class="btn soft small" data-go="install">' + esc(td.install) + '</button>' +
      '<button class="btn outline small" data-act="logout">' + esc(td.logout) + '</button></div></div>';
  }

  function localDate(iso) { return new Date(iso + 'T12:00:00'); }
  function dayLong(iso) {
    return localDate(iso).toLocaleDateString(S.lang === 'it' ? 'it-IT' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  function book() {
    var b = S.t.book, bd = S.bookData;
    var head = '<div><h1>' + esc(b.title) + '</h1><p class="sub">' + esc(b.sub) + '</p></div>';
    var packsLink = '<button class="strip" data-go="packs"><span>' + esc(b.packs) + '</span><span aria-hidden="true" class="chev">›</span></button>';
    if (!bd) return '<div class="screen">' + head + '<p class="loading">' + esc(S.t.loading) + '</p>' + errorNote() + '</div>';
    if (!bd.days.length) return '<div class="screen">' + head + '<p class="card">' + esc(b.noDays) + '</p>' + packsLink + '</div>';
    var day = bd.days.filter(function (d) { return d.date === S.bkDay; })[0] || bd.days[0];
    var mine = bd.mine;
    var loc = S.lang === 'it' ? 'it-IT' : 'en-GB';
    var pills = bd.days.map(function (d) {
      var dt = localDate(d.date);
      return '<button data-act="pick-day" data-day="' + d.date + '" aria-pressed="' + (d.date === day.date) + '" aria-label="' + esc(dayLong(d.date)) + '">' +
        '<span class="wd">' + esc(dt.toLocaleDateString(loc, { weekday: 'short' }).replace('.', '')) + '</span><span class="dn">' + dt.getDate() + '</span></button>';
    }).join('');
    var slots = day.slots.map(function (sl) {
      var isMine = mine && mine.date === day.date && mine.time === sl.t;
      var sel = isMine || (!mine && sl.free && S.bkSlot === sl.t);
      return '<button class="slot' + (sl.free || isMine ? '' : ' full') + '" data-act="pick-slot" data-slot="' + sl.t + '" aria-pressed="' + !!sel + '"' +
        (sl.free && !mine ? '' : ' disabled') + '>' + sl.t + '</button>';
    }).join('');
    var legend = bd.prices ? tx(b.legend, { min: num(bd.slot_minutes), s: euro(bd.prices.small), m: euro(bd.prices.medium), l: euro(bd.prices.large) })
      : tx(b.legendShort, { min: 30 });
    var slotOk = !mine && S.bkSlot && day.slots.some(function (sl) { return sl.t === S.bkSlot && sl.free; });
    var action;
    if (mine) {
      action = '<div class="blue-card tight"><span class="fredoka" style="font-weight:600;font-size:18px">' +
        esc(mine.status === 'arrived' ? b.arrived : tx(b.done, { day: dayLong(mine.date), time: mine.time })) + '</span>' +
        '<span class="soft">' + esc(mine.can_cancel ? tx(b.pay, { min: num(bd.cancel_minutes) }) : b.payLate) + '</span>' +
        (mine.can_cancel ? '<button class="link white" style="align-self:flex-start" data-act="cancel-book"' + (S.busy ? ' disabled' : '') + '>' + esc(b.cancel) + '</button>' : '') + '</div>';
    } else {
      action = '<button class="btn cta big" data-act="book"' + (slotOk && !S.busy ? '' : ' disabled') + '>' +
        esc(slotOk ? tx(b.btn, { day: dayLong(day.date), time: S.bkSlot }) : b.choose) + '</button>';
    }
    return '<div class="screen">' + head + '<div class="days" role="group" aria-label="' + esc(b.daysAria) + '">' + pills + '</div>' +
      '<div class="card"><span class="card-title">' + esc(b.slots) + '</span><div class="slots">' + slots + '</div>' +
      '<span class="muted small">' + esc(legend) + '</span></div>' + errorNote() + action + packsLink + '</div>';
  }

  function packs() {
    var p = S.t.packs, d = S.data, pk = d.package || { types: [] };
    var size = d.dog.size, active = pk.active, req = pk.request;
    var sub = size ? tx(p.sub, { dog: d.dog.name, size: p.size[size] }) : p.subNoSize;
    var top = '';
    if (active) {
      var line = active.washes_total == null ? tx(p.activeUnl, { name: active.name, date: fullDate(active.expires_at) })
        : active.washes_left === 1 ? tx(p.activeLeft1, { name: active.name }) : tx(p.activeLeft, { name: active.name, n: active.washes_left });
      top = '<div class="blue-card tight"><span class="fredoka" style="font-weight:600;font-size:18px">' + esc(line) + '</span>' +
        '<span class="soft">' + esc(p.activeHint) + '</span></div>';
    }
    var cards = pk.types.map(function (t) {
      var isReq = req && req.type === t.type;
      var what = t.washes == null ? tx(p.unlimited, { m: t.valid_months })
        : t.valid_months ? tx(p.washesMonths, { n: t.washes, m: t.valid_months }) : tx(p.washes, { n: t.washes });
      var label = active ? p.has : isReq ? p.wait : p.want;
      return '<div class="card pack' + (isReq ? ' on' : '') + '"><div class="row" style="align-items:baseline;gap:8px">' +
        '<span class="pack-name">' + esc(t.name) + '</span><span class="pack-price">' + esc(t.price != null ? euro(t.price) : tx(p.from, { p: euro(t.price_small) })) + '</span></div>' +
        '<span class="bold">' + esc(what) + '</span>' +
        '<span class="muted small">' + esc(tx(p.sizes, { s: euro(t.price_small), m: euro(t.price_medium), l: euro(t.price_large) })) + '</span>' +
        '<button class="btn ' + (active ? 'off' : isReq ? 'soft' : 'primary') + '" style="padding:4px 8px" data-act="pack" data-type="' + esc(t.type) + '"' +
        (active || S.busy ? ' disabled' : '') + '>' + esc(label) + '</button></div>';
    }).join('');
    return '<div class="screen"><div><h1>' + esc(p.title) + '</h1><p class="sub">' + esc(sub) + '</p></div>' + top + errorNote() + cards +
      '<p class="muted small">' + esc(p.note) + '</p><button class="link" style="align-self:flex-start" data-go="book">‹ ' + esc(p.back) + '</button></div>';
  }

  // ---------------------------------------------------------------- shop
  var CATS = ['Cibo', 'Snack', 'Masticativi', 'Cosmesi', 'Integratori', 'Accessori', 'Cura'];
  function unitPrice(p) { return S.shop.ambassador && p.ambassador_price != null ? Number(p.ambassador_price) : Number(p.price); }
  function euro2(n) { return '€' + Number(n).toLocaleString(S.lang === 'it' ? 'it-IT' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function kindOf(p) { return [p.brand, p.format].filter(Boolean).join(' · '); }
  function photo(p) {
    return p.photo ? '<img class="ph" loading="lazy" alt="" src="' + esc(cfg.supabaseUrl + '/storage/v1/object/public/products/' + p.photo) + '">'
      : '<div class="ph" aria-hidden="true">' + ICON.shop + '</div>';
  }
  function stepper(id, qty) {
    var t = S.t.shop;
    return '<div class="qty"><button class="step-btn less" data-qty="-1" data-id="' + id + '" aria-label="' + esc(t.lessAria) + '">−</button>' +
      '<span class="count">' + qty + '</span><button class="step-btn more" data-qty="1" data-id="' + id + '" aria-label="' + esc(t.moreAria) + '">+</button></div>';
  }
  function openOrders() {
    return (S.shop ? S.shop.orders : []).filter(function (o) { return o.status === 'sent' || o.status === 'ready'; });
  }
  function shop() {
    var t = S.t.shop, sh = S.shop, n = cartCount();
    var head = '<div class="row" style="gap:8px"><h1>' + esc(t.title) + '</h1><button class="btn cta" style="flex:none" data-go="basket">' +
      esc(n ? tx(t.cartN, { n: n }) : t.cart) + '</button></div>';
    if (!sh) return '<div class="screen">' + head + errorNote() + '<p class="loading">' + esc(S.t.loading) + '</p></div>';
    var banner = openOrders().map(function (o) {
      return '<button class="strip aqua" data-go="basket"><span>' + esc(tx(o.status === 'ready' ? t.orderReady : t.orderSent, { no: o.no })) +
        '</span><span aria-hidden="true" class="chev">›</span></button>';
    }).join('');
    if (!sh.products.length) return '<div class="screen">' + head + banner + '<p class="card">' + esc(t.empty) + '</p></div>';
    var cats = ['all'].concat(CATS.filter(function (c) { return sh.products.some(function (p) { return p.category === c; }); }));
    if (cats.indexOf(S.cat) < 0) S.cat = 'all';
    var chips = '<div class="catbar">' + cats.map(function (c) {
      return '<button data-cat="' + c + '" aria-pressed="' + (S.cat === c) + '">' + esc(c === 'all' ? t.all : t.cats[c]) + '</button>';
    }).join('') + '</div>';
    var list = sh.products.filter(function (p) { return S.cat === 'all' || p.category === S.cat; });
    function prodCard(p) {
      var qty = S.cart[p.id] || 0, amb = p.ambassador_price != null;
      var price = '<span class="price">' + euro2(unitPrice(p)) + '</span>';
      if (amb && sh.ambassador) price += ' <span class="muted tiny strike">' + euro2(p.price) + '</span> <span class="tiny bold" style="color:var(--brown)">' + esc(t.ambYours) + '</span>';
      else if (amb) price += ' <span class="muted tiny lock">' + ICON.lock + esc(tx(t.ambLocked, { p: euro2(p.ambassador_price) })) + '</span>';
      return '<div class="card prod">' + photo(p) + '<div class="col" style="flex:1"><span class="bold">' + esc(p.name) + '</span>' +
        (kindOf(p) ? '<span class="muted small">' + esc(kindOf(p)) + '</span>' : '') + '<span>' + price + '</span></div>' +
        (qty ? stepper(p.id, qty) : '<button class="btn soft" style="flex:none" data-qty="1" data-id="' + p.id + '">' + esc(t.add) + '</button>') + '</div>';
    }
    var rows = '';
    if (S.cat === 'all') {
      // Everything: the most ordered first, then one group for each category.
      var top = (sh.top || []).map(function (id) { return sh.products.filter(function (p) { return p.id === id; })[0]; }).filter(Boolean);
      if (top.length) rows += '<span class="h2">' + esc(t.top) + '</span>' + top.map(prodCard).join('');
      cats.slice(1).forEach(function (c) {
        rows += '<span class="h2">' + esc(t.cats[c]) + '</span>' + list.filter(function (p) { return p.category === c; }).map(prodCard).join('');
      });
    } else rows = list.map(prodCard).join('');
    return '<div class="screen">' + head + banner + chips + errorNote() + (rows || '<p class="card">' + esc(t.emptyCat) + '</p>') + '</div>';
  }

  function pickupChoices() {
    var sh = S.shop, list = [];
    if (sh.pickup_today) list.push('today');
    if (sh.pickup_tomorrow) list.push('tomorrow');
    list.push('next_wash');
    return list;
  }
  function basket() {
    var b = S.t.basket, sh = S.shop;
    var head = '<div><h1>' + esc(b.title) + '</h1><p class="sub">' + esc(b.sub) + '</p></div>';
    if (!sh) return '<div class="screen">' + head + errorNote() + '<p class="loading">' + esc(S.t.loading) + '</p></div>';
    var items = sh.products.filter(function (p) { return S.cart[p.id] > 0; });
    var body;
    if (!items.length) {
      body = (S.orderSent ? '<p class="note aqua">' + esc(b.sent) + '</p>' : '<p class="card">' + esc(b.empty) + '</p>') +
        '<button class="btn soft mid" data-go="shop">' + esc(b.back) + '</button>';
    } else {
      var total = items.reduce(function (a, p) { return a + unitPrice(p) * S.cart[p.id]; }, 0);
      var choices = pickupChoices();
      if (choices.indexOf(S.pickup) < 0) S.pickup = choices[0];
      body = '<div class="card list">' + items.map(function (p) {
        return '<div class="item"><div class="col"><span class="bold">' + esc(p.name) + '</span><span class="muted small">' +
          esc([kindOf(p), euro2(unitPrice(p))].filter(Boolean).join(' · ')) + '</span></div>' + stepper(p.id, S.cart[p.id]) + '</div>';
      }).join('') + '</div>' +
        '<div class="card"><span class="card-title">' + esc(b.when) + '</span><div class="seg" style="grid-template-columns:repeat(' + choices.length + ',minmax(0,1fr))">' +
        choices.map(function (c) { return '<button data-pickup="' + c + '" aria-pressed="' + (S.pickup === c) + '">' + esc(b[c]) + '</button>'; }).join('') + '</div>' +
        '<div class="row"><span class="bold">' + esc(b.total) + '</span><span class="pack-price">' + euro2(total) + '</span></div></div>' + errorNote() +
        '<button class="btn cta big" data-act="send-order"' + (S.busy ? ' disabled' : '') + '>' + esc(b.send) + '</button>' +
        '<p class="muted small">' + esc(b.note) + '</p>';
    }
    var orders = sh.orders.map(function (o) {
      var chip = { sent: 'warm', ready: 'blue', collected: 'grey', cancelled: 'grey' }[o.status];
      return '<div class="card" style="gap:6px"><div class="row"><span class="bold">' + esc(tx(b.orderNo, { no: o.no })) + '</span>' +
        '<span class="chip ' + chip + '">' + esc(b.status[o.status]) + '</span></div>' +
        '<span class="muted small">' + esc(o.pickup_on ? tx(b.pickOn, { date: dayLong(o.pickup_on) }) : b.pickWash) + '</span>' +
        o.items.map(function (i) { return '<span class="small">' + i.qty + ' × ' + esc(i.name) + '</span>'; }).join('') +
        '<div class="row"><span class="muted small">' + esc(b.total) + '</span><span class="bold">' + euro2(o.total) + '</span></div>' +
        (o.status === 'sent' ? '<button class="link grey" style="align-self:flex-start" data-act="cancel-order" data-id="' + o.id + '"' + (S.busy ? ' disabled' : '') + '>' + esc(b.cancel) + '</button>' : '') + '</div>';
    }).join('');
    return '<div class="screen">' + head + body + (!items.length ? errorNote() : '') +
      (orders ? '<h2 class="h2">' + esc(b.orders) + '</h2>' + orders : '') + '</div>';
  }

  // ---------------------------------------------------------------- food timer (on My dog)
  function foodCard() {
    var f = S.t.food, d = S.data, ft = d.food;
    var foods = S.shop ? S.shop.products.filter(function (p) { return p.category === 'Cibo'; }) : [];
    var title = '<span class="card-title">' + esc(tx(f.title, { dog: d.dog.name })) + '</span>';
    if (!ft) {
      var pick = S.foodPick !== undefined ? S.foodPick : (foods[0] ? foods[0].id : '');
      var select = foods.length ? '<div class="field"><label for="f-food">' + esc(f.pick) + '</label><select id="f-food" class="input" data-model="foodPick">' +
        foods.map(function (p) { return '<option value="' + p.id + '"' + (pick === p.id ? ' selected' : '') + '>' + esc([p.name, p.format].filter(Boolean).join(' · ')) + '</option>'; }).join('') +
        '<option value=""' + (pick === '' ? ' selected' : '') + '>' + esc(f.pickNone) + '</option></select></div>' : '';
      return '<div class="card">' + title + '<span class="muted small">' + esc(f.intro) + '</span>' + select +
        '<button class="btn primary" data-act="food-open"' + (S.busy ? ' disabled' : '') + '>' + esc(f.start) + '</button></div>';
    }
    var p = ft.product, left = ft.days_left, open = ft.days_open;
    var name = !p ? f.other : p.bag_kg ? tx(f.prod, { name: p.name, kg: num(p.bag_kg) }) : p.name;
    var weeksAgo = Math.round(open / 7);
    var ago = open === 1 ? f.agoDay : open < 7 ? tx(f.agoDays, { n: open }) : weeksAgo === 1 ? f.agoWeek : tx(f.agoWeeks, { n: weeksAgo });
    var sub = open <= 0 ? f.subNew : left <= 0 ? f.over : (left === 1 ? tx(f.sub1, { ago: ago }) : tx(f.sub, { ago: ago, d: left })) + (left <= 7 ? ' ' + f.soon : '');
    var frac = Math.max(0, Math.min(1, left / Math.max(1, ft.days_total)));
    var w = Number(ft.weeks);
    var inShop = p && foods.some(function (x) { return x.id === p.id; });
    var inCart = inShop && S.cart[p.id] > 0;
    return '<div class="card" style="gap:6px">' + title + '<span class="muted small">' + esc(name) + '</span>' +
      '<div class="row"><span class="bold">' + esc(f.lasts) + '</span><div class="qty" style="gap:8px">' +
      '<button class="step-btn less" data-weeks="' + Math.max(1, Math.ceil(w) - 1) + '" aria-label="' + esc(S.t.shop.lessAria) + '"' + (w <= 1 ? ' disabled' : '') + '>−</button>' +
      '<span class="heavy" style="min-width:92px;text-align:center">' + esc(w === 1 ? f.week : tx(f.weeks, { n: num(w) })) + '</span>' +
      '<button class="step-btn more" data-weeks="' + Math.min(30, Math.floor(w) + 1) + '" aria-label="' + esc(S.t.shop.moreAria) + '"' + (w >= 30 ? ' disabled' : '') + '>+</button></div></div>' +
      '<span class="bar"><span style="width:' + Math.round(frac * 100) + '%"></span></span>' +
      '<span class="muted small">' + esc(sub) + '</span>' +
      '<span class="muted tiny">' + esc(tx(f.openedOn, { date: dayMonth(ft.opened_on + 'T12:00:00', true) }) + ' · ' + tx(f.ends, { date: dayMonth(ft.ends_on + 'T12:00:00', true) })) + '</span>' +
      '<div class="grid2 tight">' + (inShop ? '<button class="btn primary small" data-act="food-reserve">' + esc(inCart ? f.reserved : f.reserve) + '</button>' : '') +
      '<button class="btn soft small" data-act="food-open"' + (S.busy ? ' disabled' : '') + '>' + esc(f.start) + '</button></div>' +
      '<button class="link grey small" style="align-self:flex-start" data-act="food-stop">' + esc(f.stop) + '</button></div>';
  }

  // ------------------------------------------------------------------ club: levels, challenge, offers, friends, messages
  function loc() { return S.lang === 'it' ? 'it-IT' : 'en-GB'; }
  function levelName(l) { return S.t.levels[l] || l; }
  function asDate(iso) { return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T12:00:00') : new Date(iso); }
  function dateLong(iso) { return asDate(iso).toLocaleDateString(loc(), { day: 'numeric', month: 'long', year: 'numeric' }); }
  function dateShort(iso) { return asDate(iso).toLocaleDateString(loc(), { day: 'numeric', month: 'long' }); }
  function li(x) { return '<li>' + esc(x) + '</li>'; }
  function waiting() { return S.error ? errorNote() : '<p class="loading">' + esc(S.t.loading) + '</p>'; }
  function backBar(to, title, sub) {
    return '<div><button class="link grey small back" data-go="' + to + '">‹ ' + esc(S.t.back) + '</button>' +
      '<h1 style="line-height:1.2">' + esc(title) + '</h1>' + (sub ? '<p class="sub">' + esc(sub) + '</p>' : '') + '</div>';
  }
  function bellBtn() {
    if (!S.data) return '';
    var n = Number(S.data.unread) || 0;
    return '<button class="top-btn bell" data-go="notes" aria-label="' + esc(S.t.bell + (n ? ' (' + n + ')' : '')) + '">' + ICON.bell +
      (n ? '<span class="badge">' + (n > 9 ? '9+' : n) + '</span>' : '') + '</button>';
  }
  function challengeRule(w, p) {
    var h = S.t.home, parts = [];
    if (w > 0) parts.push(w === 1 ? h.chWash1 : tx(h.chWashN, { n: w }));
    if (p > 0) parts.push(p === 1 ? h.chBuy1 : tx(h.chBuyN, { n: p }));
    return parts.join(' + ');
  }
  function halfNote() {
    var w = S.data.friends && S.data.friends.welcome;
    return w ? '<p class="note aqua small">' + esc(tx(S.t.home.welcomeHalf, { dog: S.data.dog.name, pct: num(w.discount_pct) })) + '</p>' : '';
  }
  function levelCard() {
    var h = S.t.home, lv = S.data.level;
    var line = lv.next ? tx(h.levelPct, { pct: lv.pct, next: levelName(lv.next) }) : h.levelTop;
    return '<button class="card tap" style="grid-column:span 3" data-go="levels"><span class="muted small" style="font-weight:600">' + esc(h.level) + '</span>' +
      '<span class="level-name">' + esc(levelName(lv.level)) + '</span>' +
      '<span class="bar"><span style="width:' + (lv.next ? lv.pct : 100) + '%"></span></span>' +
      '<span class="muted small">' + esc(line) + (lv.next && lv.pct >= 75 ? ' · <b>' + esc(h.levelNudge) + '</b>' : '') + '</span></button>';
  }
  function challengeCard() {
    var c = S.data.challenge, h = S.t.home, lv = S.data.level;
    if (!c) return '';
    var month = asDate(c.month).toLocaleDateString(loc(), { month: 'long' });
    var title = tx(h.chTitle, { month: month, rule: challengeRule(Number(c.need_washes), Number(c.need_purchases)) });
    var sub = c.done ? tx(h.chDone, { pct: num(c.reward_pct) })
      : tx(lv.next ? h.chProgress : h.chProgressTop, { done: c.steps_done, steps: c.steps, pct: num(c.reward_pct), next: lv.next ? levelName(lv.next) : '' });
    var dots = '';
    for (var i = 0; i < c.steps; i++) dots += '<span class="dot' + (i < c.steps_done ? ' on' : '') + '"></span>';
    return '<div class="card challenge"><div class="col" style="gap:2px;min-width:0"><span class="bold">' + esc(title) + '</span>' +
      '<span class="muted small">' + esc(sub) + '</span></div>' +
      '<div class="steps-dots" role="img" aria-label="' + esc(tx(h.chAria, { done: c.steps_done, steps: c.steps })) + '">' + dots + '</div></div>';
  }
  function offerCard() {
    var h = S.t.home, o = (S.offers || []).filter(function (x) { return !x.locked; })[0];
    if (!o) return '';
    return '<button class="card tap" data-go="offers"><span class="chip ' + (o.kind === 'news' ? 'aqua' : 'orange') + '" style="align-self:flex-start">' +
      esc(o.kind === 'news' ? h.offerNews : h.offerMembers) + '</span><span class="bold">' + esc(o.title) + '</span>' +
      (o.body ? '<span class="muted small">' + esc(o.body) + '</span>' : '') +
      '<span class="small" style="color:var(--blue);font-weight:700">' + esc(h.offersAll) + ' ›</span></button>';
  }

  function levels() {
    var d = S.data, t = S.t.lv, lv = d.level, r = S.info ? S.info.rules : null;
    function rate(k) {
      var v = r ? Number(r['points_per_euro_' + k]) : k === lv.level ? Number(lv.rate) : k === lv.next ? Number(lv.next_rate) : null;
      return v == null ? null : v === 1 ? t.rate1 : tx(t.rate, { r: num(v) });
    }
    var tiers = ['friend', 'club', 'ambassador'].map(function (k) {
      var mine = k === lv.level, next = k === lv.next;
      var perks = [rate(k)].concat(t[k].map(function (p) { return tx(p, { n: d.paws.needed, p: r ? num(r.head_start_pct) : 10 }); })).filter(Boolean);
      var tag = mine ? (lv.ends_on ? tx(t.yoursUntil, { date: dateLong(lv.ends_on) }) : t.yours) : next ? tx(t.next, { pct: lv.pct }) : k === 'friend' ? t.start : '';
      return '<div class="card tier' + (mine ? ' mine' : '') + '"><span class="level-name">' + esc(levelName(k)) + '</span>' +
        (tag ? '<span class="small" style="font-weight:800;color:' + (mine ? 'var(--blue)' : next ? 'var(--brown)' : 'var(--muted)') + '">' + esc(tag) + '</span>' : '') +
        (next ? '<span class="bar"><span style="width:' + lv.pct + '%"></span></span>' : '') +
        '<ul class="plain">' + perks.map(li).join('') + '</ul>' +
        (mine && lv.keep_pct != null && lv.ending_soon ? '<span class="muted small">' + esc(tx(t.keep, { pct: lv.keep_pct })) + '</span>' : '') + '</div>';
    }).join('');
    var ms = d.friends.milestones;
    return '<div class="screen">' + backBar('home', t.title, tx(t.sub, { m: r ? num(r.level_valid_months) : 12, k: r ? num(r.level_notice_months) : 2 })) + tiers +
      '<p class="note aqua small">' + esc(tx(t.short, { c: num(ms[1].friends), a: num(ms[2].friends) })) + '</p>' +
      '<button class="link" data-go="terms">' + esc(t.terms) + '</button></div>';
  }

  function offers() {
    var t = S.t.offers, list = S.offers, back = backBar('home', t.title);
    if (!list) return '<div class="screen">' + back + waiting() + '</div>';
    var f = S.ofFilter;
    var bar = '<div class="catbar">' + [['all', t.all], ['offer', t.members], ['news', t.news]].map(function (x) {
      return '<button data-offer-filter="' + x[0] + '" aria-pressed="' + (f === x[0]) + '">' + esc(x[1]) + '</button>';
    }).join('') + '</div>';
    var amb = S.data.level.level === 'ambassador';
    var shown = list.filter(function (o) { return f === 'all' || o.kind === f; });
    var body = shown.length ? shown.map(function (o) {
      var p = o.product, prod = '';
      if (p) {
        prod = '<div class="row" style="gap:10px;justify-content:flex-start">' + photo(p) + '<div class="col" style="gap:2px;min-width:0">' +
          '<span class="bold small">' + esc([p.name, p.format].filter(Boolean).join(' · ')) + '</span><span class="price">' + euro2(p.price) + '</span>' +
          (p.ambassador_price != null ? '<span class="small" style="white-space:normal">' + (amb ? '' : '<span class="lock">' + ICON.lock + '</span>') +
            esc(tx(amb ? t.ambYours : t.ambLocked, { p: euro2(p.ambassador_price) })) + '</span>' : '') + '</div></div>';
      }
      return '<div class="card' + (o.locked ? ' locked' : '') + '"><div class="row"><span class="chip ' + (o.kind === 'news' ? 'aqua' : 'orange') + '">' +
        esc(o.kind === 'news' ? t.kindNews : t.kindOffer) + '</span>' +
        (o.ends_on ? '<span class="muted tiny">' + esc(tx(t.until, { date: dateShort(o.ends_on) })) + '</span>' : '') + '</div>' +
        '<span class="bold">' + esc(o.title) + '</span>' + (o.body ? '<span class="muted small">' + esc(o.body) + '</span>' : '') + prod +
        (o.locked ? '<span class="small bold"><span class="lock">' + ICON.lock + '</span>' + esc(tx(t.lockedFor, { level: levelName(o.audience) })) + '</span>'
          : o.audience !== 'all' ? '<span class="muted tiny">' + esc(tx(t.forLevel, { level: levelName(o.audience) })) + '</span>' : '') + '</div>';
    }).join('') : '<p class="card">' + esc(t.empty) + '</p>';
    return '<div class="screen">' + back + bar + errorNote() + body + '<button class="btn soft" data-go="shop">' + esc(t.toShop) + '</button></div>';
  }

  function friends() {
    var t = S.t.friends, fr = S.data.friends, pct = Number(fr.discount_pct);
    var months = S.info ? num(S.info.rules.level_valid_months) : 12;
    function reward(m) { return tx(t.rw[m.key], { m: months }); }
    var next = fr.milestones.filter(function (m) { return !m.done && Number(m.friends) > fr.active; })[0];
    var miles = fr.milestones.map(function (m) {
      var on = m.done || fr.active >= Number(m.friends);
      return '<div class="mile' + (on ? ' on' : '') + '"><span class="heavy">' + esc(tx(t.mFriends, { n: num(m.friends) })) + '</span>' +
        '<span class="tiny">' + esc(reward(m)) + '</span></div>';
    }).join('');
    var list = fr.list.length ? '<div class="card list">' + fr.list.map(function (x) {
      return '<div class="item short"><span class="col"><span class="bold">' + esc(x.name + (x.dog ? ' · ' + x.dog : '')) + '</span>' +
        '<span class="muted tiny">' + esc(x.first_wash_at ? t.done : t.waiting) + '</span></span>' +
        (x.first_wash_at ? '<span class="chip aqua" aria-hidden="true">+1</span>' : '') + '</div>';
    }).join('') + '</div>' : '<p class="card muted">' + esc(t.none) + '</p>';
    var wa = 'https://wa.me/?text=' + encodeURIComponent(tx(t.waText, { code: fr.code, url: location.origin + '/?amico=' + encodeURIComponent(fr.code) }));
    var perks = [pct === 50 ? t.b1half : tx(t.b1, { pct: num(pct) }), t.b2, tx(t.b3, { e: num(fr.points_euro), m: num(fr.reward_months) })];
    return '<div class="screen">' + backBar('dog', t.title, t.sub) +
      '<div class="card"><ul class="plain" style="margin-top:0">' + perks.map(li).join('') + '</ul></div>' +
      '<div class="card"><span class="muted small" style="font-weight:600">' + esc(t.codeLabel) + '</span>' +
      '<div class="row"><span class="friend-code">' + esc(fr.code) + '</span>' +
      '<button class="btn soft small fixed" data-act="copy-code">' + esc(S.copied ? t.copied : t.copy) + '</button></div>' +
      '<a class="btn primary" href="' + esc(wa) + '" target="_blank" rel="noopener">' + esc(t.share) + '</a></div>' +
      '<div class="card"><div class="col" style="gap:2px"><span class="bold">' + esc(tx(t.active, { n: fr.active })) + '</span>' +
      '<span class="muted small">' + esc(next ? tx(t.next, { k: Number(next.friends) - fr.active, reward: reward(next) }) : t.allDone) + '</span></div>' +
      '<div class="miles">' + miles + '</div></div>' +
      '<span class="h2">' + esc(t.listTitle) + '</span>' + list + '<p class="muted small">' + esc(t.hint) + '</p></div>';
  }

  // ------------------------------------------------------------------ phone notifications (web push)
  // S.push: off (can be turned on), on, blocked (refused in the phone settings),
  // ios (iPhone: the app must be on the Home Screen first), none (this browser cannot show them).
  S.push = 'none'; S.pushSaved = false;
  function pushCan() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function b64ToBytes(b) {
    var p = b.replace(/-/g, '+').replace(/_/g, '/');
    while (p.length % 4) p += '=';
    var raw = atob(p), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  async function pushSave(sub) {
    var j = sub.toJSON();
    await rpc('club_push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent.slice(0, 200) });
    S.pushSaved = true;
    return j.endpoint;
  }
  async function pushCheck() {
    var before = S.push;
    try {
      if (!pushCan()) {
        var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        var onHome = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
        S.push = ios && !onHome ? 'ios' : 'none';
      } else if (Notification.permission === 'denied') S.push = 'blocked';
      else {
        var reg = await navigator.serviceWorker.register('/sw.js');
        var sub = await reg.pushManager.getSubscription();
        if (sub && Notification.permission === 'granted') {
          S.push = 'on';
          if (S.data && !S.pushSaved) pushSave(sub).catch(function () {});   // keeps this phone linked to this member
        } else S.push = 'off';
      }
    } catch (e) { S.push = 'none'; }
    if (before !== S.push && (S.screen === 'settings' || S.screen === 'notes') && !S.busy) render();
  }
  // Called straight from the tap on the button: the phone asks its own "allow?" question only then.
  async function pushOn() {
    var perm = await Notification.requestPermission();
    if (perm !== 'granted') { S.push = perm === 'denied' ? 'blocked' : 'off'; return; }
    var key = await rpc('club_push_key');
    if (!key) throw new Error('PUSH_FAILED');
    var reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
    var endpoint = await pushSave(sub);
    S.push = 'on';
    // A first notification, so the customer sees at once that it works.
    fetch(cfg.supabaseUrl + '/functions/v1/push-send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ test: endpoint })
    }).catch(function () {});
  }
  async function pushOff() {
    if (!pushCan()) return;
    var reg = await navigator.serviceWorker.getRegistration();
    var sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      try { await rpc('club_push_unsubscribe', { p_endpoint: sub.endpoint }); } catch (e) { /* the phone side is removed anyway */ }
      await sub.unsubscribe();
    }
    S.pushSaved = false;
    S.push = Notification.permission === 'denied' ? 'blocked' : 'off';
  }
  function pushCard(short) {
    var t = S.t.push, p = S.push, body;
    if (short && (p === 'on' || p === 'none')) return '';
    if (p === 'on') body = '<span class="muted small">' + esc(t.on) + '</span>' +
      '<button class="link grey small" style="align-self:flex-start" data-act="push-off"' + (S.busy ? ' disabled' : '') + '>' + esc(t.turnOff) + '</button>';
    else if (p === 'off') body = '<span class="muted small">' + esc(t.off) + '</span>' +
      '<button class="btn primary mid" data-act="push-on"' + (S.busy ? ' disabled' : '') + '>' + esc(t.turnOn) + '</button>';
    else if (p === 'ios') body = '<span class="muted small">' + esc(t.ios) + '</span>' +
      '<button class="btn soft small" data-go="install">' + esc(t.howInstall) + '</button>';
    else body = '<span class="muted small">' + esc(p === 'blocked' ? t.blocked : t.none) + '</span>';
    return '<div class="card"><span class="card-title">' + esc(t.title) + '</span>' + body + '</div>';
  }

  var EMAIL_MESSAGES = false;   // messages by email need the shop's email sender: the choice shows once it exists
  var NOTE_GO = { order_ready: 'basket', level_up: 'levels', level_ended: 'levels', level_ending: 'levels', friend_first_wash: 'friends',
    paws_expiring: 'card', points_expiring: 'card', free_wash_expiring: 'card', package_expiring: 'packs', food_low: 'dog',
    wash_reminder: 'book', offer: 'offers', challenge: 'home', challenge_done: 'levels', birthday: 'dog' };
  function noteText(n) {
    var tp = S.t.notes.types[n.type];
    if (!tp) return null;
    var v = Object.assign({}, n.data || {});
    if (v.level) v.levelName = levelName(v.level);
    v.ends = v.ends_on ? dateLong(v.ends_on) : '';
    v.date = v.at ? dateShort(v.at) : '';
    if (n.type === 'challenge') v.rule = challengeRule(Number(v.washes), Number(v.purchases));
    if (n.type === 'food_low' && !v.product) v.product = S.t.food.other;
    if (v.reward_pct != null) v.reward_pct = num(v.reward_pct);
    if (v.points != null) v.points = num(v.points);
    if (v.amount != null) v.amount = num(v.amount);
    if (v.pct != null) v.pct = num(v.pct);
    return [tx(tp[0], v), tx(tp[1], v)];
  }
  function notes() {
    var t = S.t.notes, list = S.notes, body;
    if (!list) body = waiting();
    else {
      var rows = list.map(function (n) {
        var x = noteText(n);
        if (!x) return '';
        return '<button class="item note-item' + (n.unread ? ' unread' : '') + '" data-go="' + (NOTE_GO[n.type] || 'home') + '"><span class="col" style="gap:1px">' +
          '<span class="bold">' + esc(x[0]) + '</span><span class="muted small">' + esc(x[1]) + '</span>' +
          '<span class="muted tiny">' + esc(dayMonth(n.at)) + '</span></span><span class="chev" aria-hidden="true">›</span></button>';
      }).join('');
      body = rows ? '<div class="card list">' + rows + '</div>' : '<p class="card">' + esc(t.empty) + '</p>';
    }
    return '<div class="screen"><div class="row" style="gap:8px"><h1>' + esc(t.title) + '</h1>' +
      '<button class="link" data-go="settings">' + esc(t.settings) + '</button></div>' + (list ? errorNote() : '') + pushCard(true) + body + '</div>';
  }

  function toggle(key, on, title, sub) {
    return '<div class="item"><div class="col"><span class="bold">' + esc(title) + '</span>' + (sub ? '<span class="muted small">' + esc(sub) + '</span>' : '') + '</div>' +
      '<button class="switch" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + esc(title) + '" data-pref="' + key +
      '" data-on="' + (on ? '0' : '1') + '"' + (S.busy ? ' disabled' : '') + '><span></span></button></div>';
  }
  function settings() {
    var t = S.t.settings, p = S.prefs, back = backBar('dog', t.title, t.sub);
    if (!p) return '<div class="screen">' + back + waiting() + '</div>';
    var days = S.info ? num(S.info.rules.expiry_notice_days) : 30;
    var rows = ['wash', 'food', 'offers', 'expiry', 'challenge'].map(function (k) {
      return toggle(k, p[k], t.r[k][0], tx(t.r[k][1], { dog: S.data.dog.name, d: days }));
    }).join('');
    return '<div class="screen">' + back + pushCard(false) + '<div class="card list">' + rows + '</div>' +
      (!EMAIL_MESSAGES ? '<p class="muted small">' + esc(t.hintApp) + '</p>' : '<div class="card"><span class="bold">' + esc(t.chLabel) + '</span>' +
      '<div class="seg" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">' +
      '<button data-pref="channel" data-on="app" aria-pressed="' + (p.channel === 'app') + '">' + esc(t.chApp) + '</button>' +
      '<button data-pref="channel" data-on="email" aria-pressed="' + (p.channel === 'email') + '">' + esc(t.chMail) + '</button></div>' +
      '<span class="muted small">' + esc(p.channel === 'email' ? tx(t.hintMail, { email: p.email || '' }) : t.hintApp) + '</span></div>') +
      passwordCard() + errorNote() + '<p class="note aqua small">' + esc(t.promise) + '</p>' +
      '<button class="btn soft" data-go="info">' + esc(S.t.dog.links.info) + '</button></div>';
  }

  // ------------------------------------------------------------------ club: dog profile and album
  function rhythmCard() {
    var d = S.data, td = S.t.dog, f = S.t.food, n = Number(d.dog.rhythm_weeks) || 0, sub, btn = '';
    if (!n) {
      sub = tx(td.rhNone, { dog: d.dog.name });
      btn = '<button class="btn soft small" data-act="dog-edit">' + esc(td.edit) + '</button>';
    } else if (!d.last_wash_at) sub = td.rhNoWash;
    else {
      var due = new Date(new Date(d.last_wash_at).getTime() + n * 7 * 86400000);
      if (due <= new Date()) {
        var days = Math.max(1, daysBetween(d.last_wash_at, new Date())), weeks = Math.round(days / 7);
        sub = tx(td.rhDue, { when: days === 1 ? f.agoDay : days < 7 ? tx(f.agoDays, { n: days }) : weeks === 1 ? f.agoWeek : tx(f.agoWeeks, { n: weeks }) });
        btn = '<button class="btn primary small" data-go="book">' + esc(td.rhBook) + '</button>';
      } else sub = tx(td.rhOk, { date: dayMonth(due, true) });
    }
    return '<div class="card" style="gap:6px"><div class="row"><span class="card-title">' + esc(td.rhTitle) + '</span>' +
      (n ? '<span class="chip blue">' + esc(n === 1 ? td.rhEvery1 : tx(td.rhEvery, { n: n })) + '</span>' : '') + '</div>' +
      '<span class="muted small">' + esc(sub) + '</span>' + btn + '</div>';
  }
  function albumCard() {
    var d = S.data, td = S.t.dog, ph = S.photos ? S.photos.photos : null;
    var sub = !ph || !ph.length ? td.albumSub0 : ph.length === 1 ? td.albumSub1 : tx(td.albumSubN, { n: ph.length });
    var thumbs = (ph || []).slice(0, 4).map(function (p) {
      return S.photoUrls[p.path] ? '<img class="ph" alt="" src="' + esc(S.photoUrls[p.path]) + '">' : '';
    }).join('');
    return '<button class="card tap" data-go="album"><span class="row"><span class="card-title">' + esc(tx(td.album, { dog: d.dog.name })) + '</span>' +
      '<span class="chev" aria-hidden="true">›</span></span><span class="muted small">' + esc(sub) + '</span>' +
      (thumbs ? '<span class="thumbs">' + thumbs + '</span>' : '') + '</button>';
  }
  function dogEdit() {
    var td = S.t.dog, e = S.dogEdit, d = S.data;
    var now = new Date(), today = now.getFullYear() + '-' + ('0' + (now.getMonth() + 1)).slice(-2) + '-' + ('0' + now.getDate()).slice(-2);
    var coats = ['', 'short', 'medium', 'long', 'curly'].map(function (c) {
      return '<option value="' + c + '"' + (e.coat === c ? ' selected' : '') + '>' + esc(c ? td.coat[c] : td.coatNone) + '</option>';
    }).join('');
    var rh = '<option value=""' + (e.rhythm === '' ? ' selected' : '') + '>' + esc(td.rhythmOff) + '</option>';
    for (var n = 1; n <= 12; n++) rh += '<option value="' + n + '"' + (e.rhythm === String(n) ? ' selected' : '') + '>' + esc(n === 1 ? td.week1 : tx(td.weeks, { n: n })) + '</option>';
    return '<div class="screen"><div><h1 style="line-height:1.2">' + esc(tx(td.editTitle, { dog: d.dog.name })) + '</h1></div>' +
      '<div class="field"><label for="d-breed">' + esc(td.breed) + '</label><input id="d-breed" type="text" maxlength="40" data-dog="breed" value="' + esc(e.breed) + '"></div>' +
      '<div class="grid2"><div class="field"><label for="d-coat">' + esc(td.coatLabel) + '</label><select id="d-coat" class="input" data-dog="coat">' + coats + '</select></div>' +
      '<div class="field"><label for="d-bday">' + esc(td.birthday) + '</label><input id="d-bday" type="date" max="' + today + '" data-dog="birthday" value="' + esc(e.birthday) + '"></div></div>' +
      '<div class="field"><label for="d-rh">' + esc(td.rhythm) + '</label><select id="d-rh" class="input" data-dog="rhythm">' + rh + '</select></div>' +
      '<p class="muted small">' + esc(td.sizeNote) + '</p>' + errorNote() +
      '<div class="grid2 tight"><button class="btn primary" data-act="dog-save"' + (S.busy ? ' disabled' : '') + '>' + esc(td.save) + '</button>' +
      '<button class="btn outline" data-act="dog-cancel">' + esc(td.cancel) + '</button></div></div>';
  }
  function album() {
    var t = S.t.album, d = S.data, ph = S.photos, back = backBar('dog', tx(S.t.dog.album, { dog: d.dog.name }), t.intro);
    if (!ph) return '<div class="screen">' + back + waiting() + '</div>';
    var add = ph.photos.length >= Number(ph.max) ? '<p class="note orange small">' + esc(S.t.err.ALBUM_FULL) + '</p>'
      : '<div class="card"><div class="field"><label for="a-cap">' + esc(t.caption) + '</label><input id="a-cap" type="text" maxlength="60" data-model="photoCaption" value="' +
        esc(S.photoCaption || '') + '"></div><label class="btn primary filebtn' + (S.busy ? ' off' : '') + '">' + esc(S.busy ? t.uploading : t.add) +
        '<input type="file" id="a-file" accept="image/*" hidden' + (S.busy ? ' disabled' : '') + '></label></div>';
    var grid = ph.photos.length ? '<div class="album">' + ph.photos.map(function (p) {
      var url = S.photoUrls[p.path], day = dateShort(p.taken_on);
      return '<figure>' + (url ? '<img src="' + esc(url) + '" alt="' + esc(p.caption || tx(t.photoOf, { date: day })) + '" loading="lazy">' : '<div class="ph"></div>') +
        '<figcaption><span class="small bold">' + esc(p.caption || day) + '</span>' + (p.caption ? '<span class="muted tiny">' + esc(day) + '</span>' : '') +
        '<button class="link grey tiny" data-act="photo-remove" data-id="' + p.id + '"' + (S.busy ? ' disabled' : '') + '>' + esc(t.remove) + '</button></figcaption></figure>';
    }).join('') + '</div>' : '<p class="card muted">' + esc(t.empty) + '</p>';
    return '<div class="screen">' + back + errorNote() + add + grid + '</div>';
  }

  // ------------------------------------------------------------------ club: info, terms, privacy
  function info() {
    var t = S.t.info, i = S.info, back = backBar(S.data ? 'dog' : 'welcome', t.title);
    if (!i) return '<div class="screen">' + back + waiting() + '</div>';
    var hours = t.days.map(function (name, k) {
      var hs = i.hours.filter(function (h) { return h.weekday === k + 1; }).map(function (h) { return h.opens + '–' + h.closes; });
      return '<div class="item short"><span class="bold">' + esc(name) + '</span><span class="small' + (hs.length ? '' : ' muted') + '" style="text-align:right">' +
        esc(hs.length ? hs.join(' ' + t.and + ' ') : t.closed) + '</span></div>';
    }).join('');
    var c = i.info || {}, btns = '';
    if (c.maps_url) btns += '<a class="btn soft small" href="' + esc(c.maps_url) + '" target="_blank" rel="noopener">' + esc(t.map) + '</a>';
    if (c.phone) btns += '<a class="btn soft small" href="tel:' + esc(c.phone.replace(/[^\d+]/g, '')) + '">' + esc(t.call + ' ' + c.phone) + '</a>';
    if (c.email) btns += '<a class="btn soft small" href="mailto:' + esc(c.email) + '">' + esc(t.write + ' · ' + c.email) + '</a>';
    var contacts = c.address || btns ? '<div class="card"><span class="card-title">' + esc(t.contacts) + '</span>' +
      (c.address ? '<span>' + esc(c.address) + '</span>' : '') + '<div class="col" style="gap:8px">' + btns + '</div></div>' : '';
    var steps = t.steps.map(function (x, n) { return '<div class="step"><span class="n">' + (n + 1) + '</span><span class="tx">' + esc(x) + '</span></div>'; }).join('');
    return '<div class="screen">' + back + '<span class="h2">' + esc(t.hours) + '</span><div class="card list">' + hours + '</div>' + contacts +
      '<span class="h2">' + esc(t.how) + '</span><div class="card steps">' + steps + '</div></div>';
  }
  function terms() {
    var t = S.t.terms, i = S.info, back = backBar(S.data ? 'dog' : 'welcome', t.title, t.sub);
    if (!i) return '<div class="screen">' + back + waiting() + '</div>';
    var r = i.rules;
    function n(k) { return num(r[k]); }
    function e(k) { return euro(r[k]); }
    var packs = i.packages.map(function (p) { return p.washes ? tx(t.packN, { name: p.name, n: p.washes }) : tx(t.packU, { name: p.name, m: p.valid_months }); }).join('. ');
    var v = { paws: n('paws_for_free_wash'), fw: n('free_wash_valid_months'), pawm: n('paw_expiry_months'),
      rf: n('points_per_euro_friend'), rc: n('points_per_euro_club'), ra: n('points_per_euro_ambassador'),
      vp: n('voucher_points'), va: e('voucher_amount'), vm: e('voucher_min_spend'), ptm: n('point_expiry_months'), wp: Number(r.counter_welcome_points) ? tx(t.welcomePts, { n: n('counter_welcome_points') }) : '',
      fd: n('friend_first_wash_discount_pct'), frm: n('friend_reward_months'), fe: n('friend_points_euro'),
      f1: n('friends_for_free_wash'), f2: n('friends_for_club'), f3: n('friends_for_ambassador'),
      cp: n('challenge_reward_pct'), packs: packs, gap: n('promo_gap_days'), nd: n('expiry_notice_days') };
    var lv = [['friend', t.l1], ['club', tx(t.l2, { a: e('level_club_threshold'), m: n('level_window_months') })],
      ['ambassador', tx(t.l2, { a: e('level_ambassador_threshold'), m: n('level_window_months') })]].map(function (x) {
      return '<div class="item short"><span class="bold">' + esc(levelName(x[0])) + '</span><span class="muted small" style="text-align:right">' + esc(x[1]) + '</span></div>';
    }).join('');
    var sections = t.sections.map(function (x) {
      return '<div class="card"><span class="card-title">' + esc(x[0]) + '</span><span class="muted small">' + esc(tx(x[1], v)) + '</span></div>';
    }).join('');
    return '<div class="screen">' + back + '<span class="h2">' + esc(t.levels) + '</span><div class="card list">' + lv + '</div>' +
      '<p class="muted small">' + esc(tx(t.lNote, { v: n('level_valid_months'), p: n('head_start_pct') })) + '</p>' + sections +
      (i.updated_on ? '<p class="muted tiny">' + esc(tx(t.updated, { date: dateLong(i.updated_on) })) + '</p>' : '') + '</div>';
  }
  function privacy() {
    var t = S.t.privacy, p = S.prefs, back = backBar('dog', t.title, t.sub);
    if (!p) return '<div class="screen">' + back + waiting() + '</div>';
    return '<div class="screen">' + back + '<div class="card list"><div class="item"><div class="col"><span class="bold">' + esc(t.notice) + '</span>' +
      '<span class="muted small">' + esc(tx(t.accepted, { date: dateLong(p.privacy_at) })) + '</span></div><span class="chip grey">' + esc(t.req) + '</span></div>' +
      toggle('marketing', p.marketing, t.pv1, t.pv1s) + toggle('profiling', p.profiling, t.pv2, tx(t.pv2s, { dog: S.data.dog.name })) + '</div>' + errorNote() +
      (S.exported ? '<p class="note aqua small">' + esc(t.exportOk) + '</p>' : '') +
      '<button class="btn soft" data-act="export"' + (S.busy ? ' disabled' : '') + '>' + esc(t.export) + '</button>' +
      (S.delAsk ? '<div class="card"><span class="bold">' + esc(t.ask) + '</span><div class="grid2 tight">' +
        '<button class="btn warm" data-act="delete-yes"' + (S.busy ? ' disabled' : '') + '>' + esc(t.yes) + '</button>' +
        '<button class="btn outline" data-act="delete-no">' + esc(t.no) + '</button></div></div>'
        : '<button class="link grey" data-act="delete-ask">' + esc(t.delete) + '</button>') +
      '<p class="muted small">' + esc(tx(t.owner, { email: p.owner_email || '' })) + '</p></div>';
  }

  function soon(title) {
    return '<div class="screen"><h1>' + esc(title) + '</h1><p class="card">' + esc(S.t.soon.text) + '</p></div>';
  }

  var SCREENS = {
    welcome: welcome, login: login, forgot: forgot, newpass: newpass, install: install, home: home, card: card, history: history, dog: dog,
    book: book, packs: packs, shop: shop, basket: basket, levels: levels, offers: offers, friends: friends, notes: notes,
    settings: settings, album: album, info: info, terms: terms, privacy: privacy
  };
  var WITH_TABS = ['home', 'card', 'history', 'dog', 'book', 'packs', 'shop', 'basket', 'levels', 'offers', 'friends', 'notes',
    'settings', 'album', 'info', 'terms', 'privacy'];
  var PUBLIC = ['terms', 'info'];   // readable before signing up

  function render() {
    if (!S.t) return;
    if (S.screen === 'loading') {
      root.innerHTML = header() + '<div class="page"><p class="loading">' + esc(S.t.loading) + '</p></div>';
      return;
    }
    var withTabs = (WITH_TABS.indexOf(S.screen) >= 0 && !!S.data) || (S.screen === 'install' && S.data && S.fromDog);
    root.innerHTML = header() + '<div class="page' + (withTabs ? ' with-tabs' : '') + '">' + SCREENS[S.screen]() + '</div>' + (withTabs ? tabs() : '');
  }

  function go(screen) {
    if (WITH_TABS.indexOf(screen) >= 0 && !S.data && PUBLIC.indexOf(screen) < 0) screen = 'welcome';
    if (screen !== 'dog') S.dogEdit = null;
    if (screen !== 'welcome' && PUBLIC.indexOf(screen) < 0) S.notice = '';
    if (PUBLIC.indexOf(screen) < 0) S.pw = '';
    S.pwSaved = false; S.resetSent = false;
    S.delAsk = false; S.exported = false; S.copied = false;
    S.fromDog = screen === 'install' && S.screen === 'dog';
    S.screen = screen;
    S.error = '';
    S.busy = false;
    render();
    window.scrollTo(0, 0);
    if (screen !== 'newpass') S.fromCounter = false;
    if (screen === 'install' && S.data) leavePass();
    if (screen === 'book') loadBook();
    if (screen === 'home' || screen === 'offers') loadOffers(screen === 'home');
    if (screen === 'notes') loadNotes();
    if (S.data && (screen === 'home' || screen === 'notes' || screen === 'settings')) pushCheck();
    if (screen === 'settings' || screen === 'privacy') loadPrefs();
    if (['levels', 'terms', 'info', 'friends', 'settings'].indexOf(screen) >= 0) loadInfo();
    if (screen === 'friends') refresh().then(function () { if (S.screen === 'friends' && !S.busy) render(); }).catch(function () {});
    if (screen === 'album' || screen === 'dog') loadPhotos();
    if (screen === 'shop' || screen === 'basket' || screen === 'dog') loadShop();
    if (screen !== 'basket') S.orderSent = false;
    if (screen === 'home' || screen === 'card') setTimeout(live, 0);
    if (screen === 'packs') refresh().then(function () { if (S.screen === 'packs') render(); }).catch(function () {});
    if (screen === 'history') {
      S.history = null;
      rpc('club_history').then(function (h) { S.history = h || []; if (S.screen === 'history') render(); })
        .catch(function (e) { S.error = errText(e); S.history = []; render(); });
    }
  }

  function loadShop(quiet) {
    return rpc('club_shop').then(function (sh) {
      var before = JSON.stringify(S.shop);
      S.shop = sh;
      // Products no longer on sale leave the basket.
      Object.keys(S.cart).forEach(function (id) { if (!sh.products.some(function (p) { return p.id === id; })) delete S.cart[id]; });
      saveCart();
      if (['shop', 'basket', 'dog'].indexOf(S.screen) >= 0 && !S.busy && (!quiet || before !== JSON.stringify(sh))) render();
    }).catch(function (e) { if (!quiet && (S.screen === 'shop' || S.screen === 'basket')) { S.error = errText(e); render(); } });
  }
  function loadOffers(quiet) {
    return rpc('club_offers').then(function (o) {
      var before = JSON.stringify(S.offers);
      S.offers = o || [];
      if ((S.screen === 'offers' || S.screen === 'home') && !S.busy && before !== JSON.stringify(S.offers)) render();
    }).catch(function (e) { if (!quiet && S.screen === 'offers') { S.error = errText(e); render(); } });
  }
  function loadInfo() {
    if (S.info) return Promise.resolve();
    return rpc('club_info').then(function (i) {
      S.info = i;
      if (['levels', 'terms', 'info', 'friends', 'settings'].indexOf(S.screen) >= 0 && !S.busy) render();
    }).catch(function (e) { if (S.screen === 'terms' || S.screen === 'info') { S.error = errText(e); render(); } });
  }
  function loadPrefs() {
    return rpc('club_settings').then(function (p) {
      S.prefs = p;
      if ((S.screen === 'settings' || S.screen === 'privacy') && !S.busy) render();
    }).catch(function (e) { if (S.screen === 'settings' || S.screen === 'privacy') { S.error = errText(e); render(); } });
  }
  // Opening the list marks the messages as read: the bell loses its number.
  function loadNotes() {
    return rpc('club_notifications').then(function (n) {
      S.notes = n || [];
      if (S.screen === 'notes') render();
      if (S.data && Number(S.data.unread) > 0) {
        return rpc('club_notifications_read').then(function (d) { S.data = d; if (S.screen === 'notes') render(); });
      }
    }).catch(function (e) { if (S.screen === 'notes') { S.notes = S.notes || []; S.error = errText(e); render(); } });
  }
  // Album photos are private: the app asks for a link that works for one hour.
  async function signPhotos() {
    if (Date.now() - S.photoUrlsAt > 50 * 60000) { S.photoUrls = {}; S.photoUrlsAt = Date.now(); }
    var need = S.photos.photos.map(function (p) { return p.path; }).filter(function (p) { return !S.photoUrls[p]; });
    if (!need.length) return;
    var r = await sb.storage.from('album').createSignedUrls(need, 3600);
    (r.data || []).forEach(function (x) { if (x.signedUrl && x.path) S.photoUrls[x.path] = x.signedUrl; });
  }
  function loadPhotos() {
    return rpc('club_photos').then(function (p) { S.photos = p; return signPhotos(); }).then(function () {
      if ((S.screen === 'album' || (S.screen === 'dog' && !S.dogEdit)) && !S.busy) render();
    }).catch(function (e) { if (S.screen === 'album') { S.error = errText(e); render(); } });
  }
  async function addPhoto(file) {
    var blob;
    try { blob = await window.CDFiles.shrink(file); } catch (e) { throw new Error('BAD_PHOTO'); }
    var id = window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2);
    var path = S.session.user.id + '/' + id + '.jpg';
    var up = await sb.storage.from('album').upload(path, blob, { contentType: 'image/jpeg' });
    if (up.error) throw up.error;
    try { S.photos = await rpc('club_photo_add', { p_path: path, p_caption: S.photoCaption || '' }); }
    catch (e) { sb.storage.from('album').remove([path]); throw e; }
    S.photoCaption = '';
    await signPhotos();
  }
  function loadBook() {
    return rpc('club_booking_days').then(function (b) {
      S.bookData = b;
      if (!S.bkDay || !b.days.some(function (d) { return d.date === S.bkDay; })) S.bkDay = b.days.length ? b.days[0].date : null;
      if (S.screen === 'book' && !S.busy) render();
    }).catch(function (e) { if (S.screen === 'book') { S.error = errText(e); render(); } });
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

  function goodEmail(v) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v); }
  async function logIn() {
    var r = await sb.auth.signInWithPassword({ email: S.email, password: S.pw });
    if (r.error) throw r.error;
    S.session = r.data.session;
    S.pw = '';
    await enter();
  }
  async function setPassword() {
    var r = await sb.auth.updateUser({ password: S.pw, data: { has_password: true } });
    if (r.error) throw r.error;
    if (S.session) S.session.user = r.data.user;
    S.pw = '';
  }

  function clearMember() {
    S.session = null; S.data = null; S.history = null; S.email = ''; S.shop = null; S.bookData = null; S.cart = {}; saveCart();
    S.offers = null; S.notes = null; S.prefs = null; S.photos = null; S.photoUrls = {}; S.dogEdit = null; S.delAsk = false; S.pw = ''; S.pwSaved = false; S.resetSent = false;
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
      if (!S.session && !goodEmail(f.email)) { S.error = w.needEmail; return render(); }
      if (!S.session && S.pw.length < 8) { S.error = S.t.err.BAD_PASSWORD; return render(); }
      if (!f.dog) { S.error = w.needDog; return render(); }
      if (!f.privacy) { S.error = w.needPrivacy; return render(); }
      run(async function () {
        if (S.session) { await enter(); return; }
        S.email = f.email;
        var res = await fetch(cfg.supabaseUrl + '/functions/v1/app-join', {
          method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseKey },
          body: JSON.stringify({ email: S.email, password: S.pw })
        });
        var out = await res.json().catch(function () { return {}; });
        if (out.error === 'EMAIL_TAKEN') { S.pw = ''; S.screen = 'login'; }
        if (!out.ok) throw new Error(out.error || 'generic');
        await logIn();
      });
    },
    'log-in': function () {
      S.email = (S.email || '').trim().toLowerCase();
      if (!goodEmail(S.email)) { S.error = S.t.welcome.needEmail; return render(); }
      if (!S.pw) { S.error = S.t.err.needPassword; return render(); }
      run(logIn);
    },
    'send-reset': function () {
      S.email = (S.email || '').trim().toLowerCase();
      S.resetSent = false;
      if (!goodEmail(S.email)) { S.error = S.t.welcome.needEmail; return render(); }
      run(async function () {
        var r = await sb.auth.resetPasswordForEmail(S.email, { redirectTo: location.origin + '/' });
        if (r.error) throw r.error;
        S.resetSent = true;
      });
    },
    'new-password': function () {
      if (S.pw.length < 8) { S.error = S.t.err.BAD_PASSWORD; return render(); }
      run(async function () {
        await setPassword();
        // Whoever else was logged in to this account has to use the new password.
        await sb.auth.signOut({ scope: 'others' }).catch(function () {});
        if (S.fromCounter && S.data) { go('install'); return; }
        await enter();
      });
    },
    'save-password': function () {
      S.pwSaved = false;
      if (S.pw.length < 8) { S.error = S.t.err.BAD_PASSWORD; return render(); }
      run(async function () { await setPassword(); S.pwSaved = true; });
    },
    'pick-day': function (el) { S.bkDay = el.dataset.day; S.bkSlot = null; S.error = ''; render(); },
    'pick-slot': function (el) { S.bkSlot = el.dataset.slot; S.error = ''; render(); },
    book: function () {
      if (!S.bkDay || !S.bkSlot) return;
      run(async function () {
        try { S.bookData = await rpc('club_book', { p_date: S.bkDay, p_time: S.bkSlot }); S.bkSlot = null; }
        catch (e) { S.bkSlot = null; loadBook(); throw e; }
      });
    },
    'cancel-book': function () {
      if (!S.bookData || !S.bookData.mine) return;
      run(async function () {
        try { S.bookData = await rpc('club_cancel_booking', { p_booking: S.bookData.mine.id }); }
        catch (e) { loadBook(); throw e; }
      });
    },
    pack: function (el) {
      var req = S.data.package && S.data.package.request;
      var same = req && req.type === el.dataset.type;
      run(async function () {
        S.data = same ? await rpc('club_package_cancel') : await rpc('club_package_request', { p_type: el.dataset.type });
      });
    },
    'send-order': function () {
      var items = Object.keys(S.cart).map(function (id) { return { id: id, qty: S.cart[id] }; });
      run(async function () {
        try {
          S.shop = await rpc('club_order_send', { p_items: items, p_pickup: S.pickup });
          S.cart = {}; saveCart(); S.orderSent = true;
          refresh().catch(function () {});
          window.scrollTo(0, 0);
        } catch (e) { loadShop(true); throw e; }
      });
    },
    'cancel-order': function (el) {
      run(async function () {
        try { S.shop = await rpc('club_order_cancel', { p_order: el.dataset.id }); refresh().catch(function () {}); }
        catch (e) { loadShop(true); throw e; }
      });
    },
    'food-open': function () {
      var first = S.shop && S.shop.products.filter(function (p) { return p.category === 'Cibo'; })[0];
      var pick = S.data.food ? null : (S.foodPick !== undefined ? S.foodPick : (first ? first.id : '')) || null;
      run(async function () { S.data = await rpc('club_food_open', { p_product: pick }); });
    },
    'food-stop': function () { run(async function () { S.data = await rpc('club_food_stop'); S.foodPick = undefined; }); },
    'food-reserve': function () {
      var id = S.data.food.product.id;
      if (S.cart[id]) delete S.cart[id]; else S.cart[id] = 1;
      saveCart(); render();
    },
    voucher: function () {
      run(async function () {
        S.data = await rpc(S.data.voucher.pending ? 'club_voucher_cancel' : 'club_voucher_request');
      });
    },
    'dog-edit': function () {
      var g = S.data.dog;
      S.dogEdit = { breed: g.breed || '', coat: g.coat || '', birthday: g.birthday || '', rhythm: g.rhythm_weeks ? String(g.rhythm_weeks) : '' };
      S.error = ''; render(); window.scrollTo(0, 0);
    },
    'dog-cancel': function () { S.dogEdit = null; S.error = ''; render(); },
    'dog-save': function () {
      var e = S.dogEdit;
      run(async function () {
        S.data = await rpc('club_dog_update', { p_breed: e.breed, p_coat: e.coat || null, p_birthday: e.birthday || null, p_rhythm: e.rhythm ? Number(e.rhythm) : null });
        S.dogEdit = null;
      });
    },
    'copy-code': function () {
      var code = S.data.friends.code;
      var done = function () { S.copied = true; render(); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, done); else done();
    },
    'photo-remove': function (el) {
      var id = el.dataset.id, p = S.photos.photos.filter(function (x) { return x.id === id; })[0];
      run(async function () {
        S.photos = await rpc('club_photo_remove', { p_id: id });
        if (p) sb.storage.from('album').remove([p.path]);
      });
    },
    export: function () {
      run(async function () {
        var data = await rpc('club_export');
        var url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        var a = document.createElement('a');
        a.href = url; a.download = 'clean-dog-club-dati.json';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
        S.exported = true;
      });
    },
    'delete-ask': function () { S.delAsk = true; S.exported = false; render(); },
    'delete-no': function () { S.delAsk = false; render(); },
    'delete-yes': function () {
      run(async function () {
        var ph = S.photos || await rpc('club_photos');
        var paths = ph.photos.map(function (p) { return p.path; });
        if (paths.length) await sb.storage.from('album').remove(paths);
        try { await pushOff(); } catch (e) { /* the account goes anyway */ }
        await rpc('club_delete_account');
        leaving = true; kept = null;
        var deleted = S.t.privacy.deleted;
        try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* the login is already gone */ }
        leaving = false;
        clearMember();
        S.form = {}; localStorage.removeItem('cd_signup');
        S.screen = 'welcome'; S.notice = deleted;
      });
    },
    'push-on': function () {
      run(async function () { try { await pushOn(); } catch (e) { throw new Error('PUSH_FAILED'); } });
    },
    'push-off': function () { run(pushOff); },
    logout: function () {
      run(async function () {
        try { await pushOff(); } catch (e) { /* signing out matters more */ }
        leaving = true; kept = null;
        try { await sb.auth.signOut(); } finally { leaving = false; }
        clearMember();
        S.screen = 'welcome';
      });
    }
  };

  root.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act],[data-go],[data-check],[data-os],[data-qty],[data-cat],[data-pickup],[data-weeks],[data-pref],[data-offer-filter]');
    if (!el || el.disabled) return;
    if (el.dataset.act) ACTIONS[el.dataset.act](el);
    else if (el.dataset.go) go(el.dataset.go);
    else if (el.dataset.check) { S.form[el.dataset.check] = !S.form[el.dataset.check]; saveForm(); S.error = ''; render(); }
    else if (el.dataset.os) { S.os = el.dataset.os; render(); }
    else if (el.dataset.qty) {
      var id = el.dataset.id, max = S.shop ? Number(S.shop.max_qty) : 20;
      var q = Math.max(0, Math.min(max, (S.cart[id] || 0) + Number(el.dataset.qty)));
      if (q) S.cart[id] = q; else delete S.cart[id];
      saveCart(); S.orderSent = false; S.error = ''; render();
    }
    else if (el.dataset.cat) { S.cat = el.dataset.cat; render(); }
    else if (el.dataset.offerFilter) { S.ofFilter = el.dataset.offerFilter; render(); }
    else if (el.dataset.pref) {
      var pk = el.dataset.pref, pv = el.dataset.on;
      run(async function () { S.prefs = await rpc('club_settings_set', { p_key: pk, p_value: pv === '1' ? 'true' : pv === '0' ? 'false' : pv }); });
    }
    else if (el.dataset.pickup) { S.pickup = el.dataset.pickup; S.error = ''; render(); }
    else if (el.dataset.weeks) {
      var wk = Number(el.dataset.weeks);
      run(async function () { S.data = await rpc('club_food_weeks', { p_weeks: wk }); });
    }
  });
  root.addEventListener('input', function (ev) {
    var el = ev.target;
    if (el.dataset.field) { S.form[el.dataset.field] = el.value; saveForm(); }
    else if (el.dataset.model) S[el.dataset.model] = el.value;
    else if (el.dataset.dog && S.dogEdit) S.dogEdit[el.dataset.dog] = el.value;
  });
  root.addEventListener('change', function (ev) {
    var el = ev.target;
    if (el.id !== 'a-file' || !el.files || !el.files[0]) return;
    var file = el.files[0];
    run(function () { return addPhoto(file); });
  });
  root.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT') return;
    var act = { login: 'log-in', welcome: 'join', forgot: 'send-reset', newpass: 'new-password', settings: 'save-password', install: 'save-password' }[S.screen];
    if (act) { ev.preventDefault(); ACTIONS[act](); }
  });

  // Keep the card up to date: what staff add at the till shows here within seconds.
  function live() {
    if (document.visibilityState !== 'visible' || !S.data || S.busy) return;
    if (S.screen === 'book') { loadBook(); return; }
    if (S.screen === 'shop' || S.screen === 'basket') { loadShop(true); return; }
    if (['home', 'card', 'packs'].indexOf(S.screen) < 0) return;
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
      // A friend's link carries the friend code: it fills the sign-up form.
      var invite = new URLSearchParams(location.search).get('amico');
      // The form starts empty for the new person: nothing typed earlier on this phone is shown, only the code.
      if (invite && /^[A-Za-z0-9]{3,12}$/.test(invite)) {
        S.form = { code: invite.toUpperCase() }; saveForm();
        S.email = ''; S.inviteLink = true;
        window.history.replaceState(null, '', location.pathname + location.hash);
      }
      render();
      sb.auth.onAuthStateChange(function (event, session) {
        if (session) { S.session = session; kept = session; return; }
        if (event !== 'SIGNED_OUT' || leaving) { if (event === 'SIGNED_OUT') S.session = null; return; }
        // The login went away without the member asking: try to put it back before showing the login screen.
        setTimeout(function () {
          recover().then(function (ok) { if (!ok && (S.data || S.session)) sessionLost(); });
        }, 0);
      });
      if (counterPass) {
        window.history.replaceState(null, '', location.pathname);
        try { await usePass(counterPass); await refresh(); }
        catch (e) {
          counterPass = '';
          // Reloaded or scanned twice by the member who is already in: just open the card.
          if ((await sb.auth.getSession()).data.session) { /* goes on below */ }
          else { go('forgot'); S.error = errText(e); render(); return; }
        }
      }
      var r = await sb.auth.getSession();
      if (!r.data.session) { await takePass(); r = await sb.auth.getSession(); }
      S.session = r.data.session;
      if (S.session) kept = S.session;
      if (S.session && counterPass) {
        localStorage.removeItem('cd_signup'); S.form = {};
        go('newpass'); S.fromCounter = true; render(); return;
      }
      if (S.session && fromReset) go('newpass');
      else if (S.session) await enter();
      else if (badLink) { window.history.replaceState(null, '', location.pathname); go('forgot'); S.error = S.t.err.badLink; render(); }
      else go('welcome');
      // A tap on a phone notification opens the list of messages.
      if (new URLSearchParams(location.search).get('apri') === 'notes') {
        window.history.replaceState(null, '', location.pathname);
        if (S.data) go('notes');
      }
    } catch (e) {
      if (!S.t) { root.innerHTML = '<div class="page"><p class="loading">Clean Dog Club: connessione assente. Riprova.</p></div>'; return; }
      S.screen = S.session ? 'welcome' : 'welcome';
      S.error = errText(e);
      render();
    }
  })();
})();
