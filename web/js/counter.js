/* Clean Dog Club · sign-up on the tablet at the counter.
   The customer types a few details, the tablet shows a QR code, and the customer's phone opens the card already logged in.
   The tablet is shared: it never logs in, saves nothing, and empties itself for the next customer. */
(function () {
  'use strict';

  var cfg = window.CLEANDOG;
  var root = document.getElementById('app');
  var LOGO = '../img/logo-176.png';
  var IDLE_MS = 120000;       // a form left half-way is emptied
  var DONE_MS = 8000;         // "done" stays this long after the scan
  var POLL_MS = 3000;

  var S;
  var gift = 0;               // welcome points, from the Club rules
  var lang = 'it', T = null, epoch = 0, idle = null, poll = null;
  function fresh() { return { screen: 'form', form: {}, code: false, busy: false, error: '', pass: '', until: 0 }; }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function tx(str, vars) { return String(str).replace(/\{(\w+)\}/g, function (_, k) { return vars[k] != null ? vars[k] : ''; }); }
  function qrSvg(text) {
    var q = window.qrcode(0, 'M');
    q.addData(text);
    q.make();
    var n = q.getModuleCount(), path = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) path += 'M' + c + ' ' + r + 'h1v1h-1z';
    return '<svg viewBox="-4 -4 ' + (n + 8) + ' ' + (n + 8) + '" shape-rendering="crispEdges"><rect x="-4" y="-4" width="' + (n + 8) + '" height="' + (n + 8) +
      '" fill="#FFFFFF"></rect><path d="' + path + '" fill="#0B1533"></path></svg>';
  }
  async function loadStrings() {
    var res = await fetch('../i18n/' + lang + '.json');
    T = await res.json();
    document.documentElement.lang = lang;
  }
  async function call(body) {
    var res = await fetch(cfg.supabaseUrl + '/functions/v1/app-pass', {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseKey }, body: JSON.stringify(body)
    });
    return res.json();
  }

  // How many points the gift is worth today: the owner can change it or turn it off.
  async function loadGift() {
    try {
      var res = await fetch(cfg.supabaseUrl + '/rest/v1/rpc/club_info', {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseKey }, body: '{}'
      });
      gift = Number((await res.json()).rules.counter_welcome_points) || 0;
    } catch (e) { /* the page works without it */ }
  }

  // ------------------------------------------------------------------ screens
  function field(id, label, key, type, extra) {
    return '<div class="field"><label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" class="tall" type="' + type + '" data-field="' + key +
      '" value="' + esc(S.form[key] || '') + '" autocomplete="off" autocorrect="off" spellcheck="false" ' + (extra || '') + '></div>';
  }
  function checkbox(key, label) {
    return '<button class="check" role="checkbox" data-check="' + key + '" aria-checked="' + (S.form[key] ? 'true' : 'false') + '">' +
      '<span class="box"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg></span><span>' + esc(label) + '</span></button>';
  }
  function form() {
    var c = T.counter, w = T.welcome;
    return '<div class="screen loose"><div><h1>' + esc(c.title) + '</h1><p class="sub big">' + esc(c.sub) + '</p></div>' +
      (gift ? '<p class="note orange counter-gift">' + esc(tx(c.gift, { n: gift })) + '</p>' : '') +
      '<div class="grid2">' + field('f-name', w.name, 'name', 'text', 'maxlength="80" autocapitalize="words"') +
      field('f-dog', w.dog, 'dog', 'text', 'maxlength="40" autocapitalize="words"') + '</div>' +
      '<div class="grid2">' + field('f-mail', w.email, 'email', 'email', 'inputmode="email" autocapitalize="off" maxlength="200"') +
      field('f-phone', w.phone + ' (' + T.optional + ')', 'phone', 'tel', 'maxlength="20"') + '</div>' +
      (S.code ? field('f-code', w.code, 'code', 'text', 'autocapitalize="characters" maxlength="12"')
        : '<button class="link" style="align-self:flex-start" data-act="code">' + esc(c.haveCode) + '</button>') +
      '<div class="col" style="gap:4px">' + checkbox('privacy', w.privacy) + checkbox('marketing', w.marketing) + '</div>' +
      (S.error ? '<p class="note orange" role="alert">' + esc(S.error) + '</p>' : '') +
      '<button class="btn cta big" data-act="join"' + (S.busy ? ' disabled' : '') + '>' + esc(S.busy ? T.loading : c.join) + '</button></div>';
  }
  function code() {
    var c = T.counter, taken = S.screen === 'taken';
    return '<div class="screen loose center"><div><h1>' + esc(taken ? c.takenTitle : tx(c.scanTitle, { dog: S.form.dog })) + '</h1>' +
      '<p class="sub big">' + esc(taken ? c.takenSub : c.scanSub) + '</p></div>' +
      (!taken && S.points ? '<p class="note orange counter-gift">' + esc(tx(c.gifted, { n: S.points })) + '</p>' : '') +
      '<div class="card counter-qr" role="img" aria-label="' + esc(c.qrAria) + '">' + qrSvg(location.origin + '/' + (taken ? '' : '#banco=' + S.pass)) + '</div>' +
      (taken ? '' : '<p class="muted">' + esc(c.later) + '</p>') +
      '<button class="btn soft big" data-act="next">' + esc(c.next) + '</button></div>';
  }
  function done() {
    var c = T.counter;
    return '<div class="screen loose center"><h1>' + esc(c.doneTitle) + '</h1><p class="sub big">' + esc(c.doneSub) + '</p>' +
      '<button class="btn soft big" data-act="next">' + esc(c.next) + '</button></div>';
  }
  function render() {
    root.innerHTML = '<div class="top"><div class="brand"><img src="' + LOGO + '" alt=""><span class="brand-name">CLEAN DOG</span><span class="brand-tag">Club</span></div>' +
      '<div class="top-actions"><button class="top-btn" data-act="lang" aria-label="' + esc(T.langAria) + '">' + esc(T.langBtn) + '</button></div></div>' +
      '<div class="page">' + (S.screen === 'form' ? form() : S.screen === 'done' ? done() : code()) + '</div>';
  }

  // ------------------------------------------------------------------ flow
  // Everything typed is dropped, and answers still on their way for the previous customer are ignored.
  function reset() {
    epoch++;
    clearTimeout(idle); clearTimeout(poll);
    S = fresh();
    if (lang !== 'it') { lang = 'it'; loadStrings().then(render, render); } else render();
    loadGift();
    window.scrollTo(0, 0);
  }
  function touch(ms) { clearTimeout(idle); idle = setTimeout(reset, ms || IDLE_MS); }
  function watch() {
    var mine = epoch;
    clearTimeout(poll);
    poll = setTimeout(async function () {
      var r = null;
      try { r = await call({ action: 'status', pass: S.pass }); } catch (e) { /* connection lost: asked again */ }
      if (mine !== epoch) return;
      if (r && r.state === 'used') { S.screen = 'done'; render(); touch(DONE_MS); return; }
      if ((r && r.state === 'expired') || Date.now() > S.until) { reset(); return; }
      watch();
    }, POLL_MS);
  }
  async function join() {
    if (S.busy) return;
    var f = S.form, w = T.welcome, mine = epoch;
    f.name = (f.name || '').trim(); f.dog = (f.dog || '').trim(); f.email = (f.email || '').trim().toLowerCase();
    S.error = f.name.length < 2 ? w.needName : !f.dog ? w.needDog : !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email) ? w.needEmail : !f.privacy ? w.needPrivacy : '';
    if (S.error) return render();
    S.busy = true;
    clearTimeout(idle);
    render();
    var r;
    try {
      r = await call({ action: 'join', name: f.name, dog: f.dog, email: f.email, phone: f.phone || '', code: f.code || '', language: lang, privacy: true, marketing: !!f.marketing });
    } catch (e) { r = { error: 'offline' }; }
    if (mine !== epoch) return;
    S.busy = false;
    touch();
    if (r.ok) {
      S.points = r.points; S.pass = r.pass; S.until = Date.now() + r.minutes * 60000; S.screen = 'code';
      clearTimeout(idle);
      watch();
    } else if (r.error === 'EMAIL_TAKEN') S.screen = 'taken';
    else S.error = T.err[r.error] || T.err.generic;
    render();
    window.scrollTo(0, 0);
  }

  root.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act],[data-check]');
    if (!el || el.disabled) return;
    if (S.screen === 'form' && !S.busy) touch();
    if (el.dataset.check) { S.form[el.dataset.check] = !S.form[el.dataset.check]; S.error = ''; render(); return; }
    var act = el.dataset.act;
    if (act === 'join') join();
    else if (act === 'next') reset();
    else if (act === 'code') { S.code = true; render(); document.getElementById('f-code').focus(); }
    else if (act === 'lang') { lang = lang === 'it' ? 'en' : 'it'; S.error = ''; loadStrings().then(render, function () {}); }
  });
  root.addEventListener('input', function (ev) {
    if (!ev.target.dataset.field) return;
    S.form[ev.target.dataset.field] = ev.target.value;
    if (!S.busy) touch();
  });
  root.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') { ev.preventDefault(); join(); }
  });

  S = fresh();
  Promise.all([loadStrings(), loadGift()]).then(render, function () {
    root.innerHTML = '<div class="page"><p class="loading">Clean Dog Club: connessione assente. Ricarica la pagina.</p></div>';
  });
})();
