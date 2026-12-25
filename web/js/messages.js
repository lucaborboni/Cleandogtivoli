/* Clean Dog · messages from the website chat, in the staff app. Italian only.
   Reads and answers with the shift token of the staff app. A reply shows up in the visitor's chat on the site
   while they still have it open; otherwise staff call or write on WhatsApp with the buttons on top. */
(function () {
  'use strict';
  var cfg = window.CLEANDOG;
  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
  var token = localStorage.getItem('cd_staff_token') || '';
  var S = { chats: [], done: false, id: null, cur: null, busy: false };
  var MN = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  var LANG = { it: 'italiano', en: 'inglese', fr: 'francese', es: 'spagnolo', de: 'tedesco' };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function when(iso) {
    var d = new Date(iso), n = new Date(), hm = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    return d.toDateString() === n.toDateString() ? hm : d.getDate() + ' ' + MN[d.getMonth()] + ' ' + hm;
  }
  // Italian mobile numbers written without the country code get +39, for the WhatsApp link.
  function waNumber(p) { var d = String(p).replace(/\D/g, ''); if (String(p).trim().charAt(0) === '+') return d; if (d.indexOf('00') === 0) return d.slice(2); return d.length <= 10 ? '39' + d : d; }
  function gate(msg) { $('main').hidden = true; $('gate').hidden = false; if (msg) $('gateMsg').textContent = msg; }
  async function rpc(name, args) {
    var r = await sb.rpc(name, Object.assign({ p_token: token }, args || {}));
    if (r.error) { if (r.error.message === 'SESSION_EXPIRED') gate('Turno scaduto: apri di nuovo il turno nell\'app staff.'); throw r.error; }
    return r.data;
  }

  function renderList() {
    var rows = S.chats.filter(function (c) { return c.closed === S.done; });
    $('tOpen').className = S.done ? '' : 'on'; $('tDone').className = S.done ? 'on' : '';
    var n = S.chats.filter(function (c) { return !c.closed && c.unread; }).length;
    $('tOpen').textContent = 'Da gestire' + (n ? ' (' + n + ')' : '');
    document.title = (n ? '(' + n + ') ' : '') + 'Clean Dog · Messaggi dal sito';
    $('rows').innerHTML = rows.length ? rows.map(function (c) {
      return '<button class="row' + (c.id === S.id ? ' on' : '') + (c.unread ? ' unread' : '') + '" data-id="' + esc(c.id) + '"><span class="top"><span class="nm">' + esc(c.name || 'Visitatore') + '</span>' +
        (c.unread ? '<span class="n">' + c.unread + '</span>' : '') + '<span class="tm">' + when(c.last_at) + '</span></span>' +
        '<span class="tx">' + (c.last && c.last.staff ? 'Tu: ' : '') + esc(c.last ? c.last.body : '') + '</span></button>';
    }).join('') : '<div class="empty">' + (S.done ? 'Nessuna conversazione chiusa.' : 'Nessun messaggio da gestire.') + '</div>';
  }
  function bubble(m) {
    return '<p class="' + (m.staff ? 's' : 'v') + '">' + esc(m.body) + '<small>' + (m.staff ? esc(m.who || 'Staff') + ' · ' : '') + when(m.at) + '</small></p>';
  }
  function renderConv(keepText) {
    var c = S.cur, old = keepText && $('txt') ? $('txt').value : '';
    if (!c) { $('conv').innerHTML = '<div class="empty">Scegli un messaggio dalla lista.</div>'; $('main').classList.remove('open'); return; }
    var first = c.name.split(' ')[0], contact = c.phone ? ' · <a href="tel:' + esc(c.phone.replace(/[^\d+]/g, '')) + '">' + esc(c.phone) + '</a>' : '';
    $('conv').innerHTML = '<div class="head"><button class="btn backl" data-act="back">‹ Lista</button>' +
      '<div class="who"><b>' + esc(c.name || 'Visitatore') + '</b>' + contact +
      '<small>' + esc(LANG[c.lang] || c.lang) + ' · dalla pagina ' + esc(c.page || '/') + (c.source ? ' · arriva da ' + esc(c.source) : '') + '</small></div>' +
      (!c.phone ? '' : '<a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/' + waNumber(c.phone) + '?text=' + encodeURIComponent('Ciao ' + first + ', sono di Clean Dog Tivoli: ') + '">WhatsApp</a>') +
      '<button class="btn" data-act="close">' + (c.closed ? 'Riapri' : 'Segna come chiuso') + '</button>' +
      '<button class="btn danger" data-act="delete">Elimina</button></div>' +
      '<div class="msgs" id="msgs">' + c.messages.map(bubble).join('') + '</div>' +
      '<p class="err" id="err" role="alert" hidden></p>' +
      '<p class="hint">La risposta compare nella chat del sito: il cliente la vede subito se ha la pagina aperta, oppure quando torna sul sito dallo stesso telefono o computer. Se lascia un numero nel messaggio, puoi chiamarlo.</p>' +
      '<form class="reply" id="reply"><textarea id="txt" maxlength="800" placeholder="Scrivi la risposta…" aria-label="Risposta"></textarea><button class="btn primary">Invia</button></form>';
    $('txt').value = old; $('msgs').scrollTop = $('msgs').scrollHeight; $('main').classList.add('open');
  }
  function fail(e) { var el = $('err'); if (!el) return; el.hidden = false; el.textContent = /fetch|network|load failed/i.test((e && e.message) || '') ? 'Connessione assente. Riprova.' : 'Qualcosa non ha funzionato. Riprova.'; }

  async function loadList() { var r = await rpc('staff_site_chats'); S.chats = r.chats; renderList(); }
  async function open(id, keepText) {
    S.id = id;
    try { S.cur = await rpc('staff_site_chat', { p_id: id }); }
    catch (e) { if (e.message === 'CHAT_NOT_FOUND') { S.id = null; S.cur = null; } else throw e; }
    var row = S.chats.find(function (c) { return c.id === id; }); if (row) row.unread = 0;
    renderList(); renderConv(keepText);
  }
  async function refresh() {
    if (S.busy || document.hidden || $('main').hidden) return;
    try {
      await loadList();
      if (S.id) { var row = S.chats.find(function (c) { return c.id === S.id; }); if (!row) { S.id = null; S.cur = null; renderConv(); } else if (row.unread) await open(S.id, true); }
    } catch (e) { /* tried again at the next round */ }
  }

  $('tOpen').onclick = function () { S.done = false; renderList(); };
  $('tDone').onclick = function () { S.done = true; renderList(); };
  $('rows').onclick = function (e) { var b = e.target.closest('.row'); if (b) open(b.dataset.id).catch(function () {}); };
  $('conv').addEventListener('submit', async function (e) {
    e.preventDefault(); var v = $('txt').value.trim(); if (!v || S.busy) return;
    S.busy = true;
    try { var m = await rpc('staff_site_chat_reply', { p_id: S.id, p_body: v }); S.cur.messages.push(m); $('txt').value = ''; renderConv(); await loadList(); }
    catch (err) { fail(err); }
    S.busy = false;
  });
  $('conv').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'txt') { e.preventDefault(); $('reply').requestSubmit(); } });
  $('conv').addEventListener('click', async function (e) {
    var b = e.target.closest('[data-act]'); if (!b) return; var act = b.dataset.act;
    if (act === 'back') { S.id = null; S.cur = null; renderConv(); renderList(); return; }
    try {
      if (act === 'close') { await rpc('staff_site_chat_close', { p_id: S.id, p_closed: !S.cur.closed }); S.id = null; S.cur = null; }
      if (act === 'delete') { if (!confirm('Eliminare questa conversazione con tutti i messaggi? Non si può annullare.')) return; await rpc('staff_site_chat_delete', { p_id: S.id }); S.id = null; S.cur = null; }
      renderConv(); await loadList();
    } catch (err) { fail(err); }
  });

  // ------------------------------------------------------------------ notifications on this device
  // The same switch as in the Clienti tab of the staff app, shown here because this is where a missed alert hurts.
  var P = 'off';
  function pushCan() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function b64ToBytes(b) { var p = b.replace(/-/g, '+').replace(/_/g, '/'); while (p.length % 4) p += '='; var raw = atob(p), out = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; }
  function pushShow(note) {
    var el = $('push'), T = {
      on: 'Notifiche attive su questo dispositivo: suona a ogni messaggio dal sito. <button class="btn" data-p="test">Invia una prova</button>',
      off: 'Su questo dispositivo le notifiche sono spente: i messaggi dal sito non suonano. <button class="btn primary" data-p="on">Attiva le notifiche</button>',
      blocked: 'Le notifiche sono bloccate per questo sito. Tocca il lucchetto accanto all\'indirizzo, apri Autorizzazioni e consenti le Notifiche; poi ricarica la pagina.',
      ios: 'Su iPhone e iPad: apri l\'app staff in Safari, tocca Condividi e «Aggiungi alla schermata Home». Apri Clean Dog Staff dalla nuova icona e torna qui.',
      none: 'Questo browser non può mostrare notifiche: usa Chrome sul telefono.'
    };
    el.className = 'push' + (P === 'on' ? '' : ' warn'); el.innerHTML = (note ? esc(note) + ' ' : '') + T[P]; el.hidden = false;
  }
  async function pushCheck() {
    try {
      if (!pushCan()) {
        var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        P = ios && !(navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches) ? 'ios' : 'none';
      } else if (Notification.permission === 'denied') P = 'blocked';
      else {
        var reg = await navigator.serviceWorker.register('/sw.js'), sub = await reg.pushManager.getSubscription();
        P = sub && Notification.permission === 'granted' && await rpc('staff_push_state', { p_endpoint: sub.endpoint }) ? 'on' : 'off';
      }
    } catch (e) { P = pushCan() ? 'off' : 'none'; }
    pushShow();
  }
  function pushTest(endpoint) { return fetch(cfg.supabaseUrl + '/functions/v1/push-send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_test: endpoint }) }).then(function (r) { return r.json(); }); }
  $('push').onclick = async function (e) {
    var b = e.target.closest('[data-p]'); if (!b) return; b.disabled = true;
    try {
      if (b.dataset.p === 'on') {
        var perm = await Notification.requestPermission();
        if (perm !== 'granted') { P = perm === 'denied' ? 'blocked' : 'off'; return pushShow(); }
        var key = await rpc('staff_push_key'), reg = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        var sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
        var j = sub.toJSON();
        await rpc('staff_push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent.slice(0, 200) });
        P = 'on'; pushTest(j.endpoint).catch(function () {}); pushShow('Fatto: ti arriva ora una notifica di prova.');
      } else {
        var r2 = await navigator.serviceWorker.getRegistration(), s2 = r2 && await r2.pushManager.getSubscription();
        if (!s2) { P = 'off'; return pushShow(); }
        var out = await pushTest(s2.endpoint);
        pushShow(out && out.sent ? 'Prova inviata: se non compare entro qualche secondo, controlla nelle impostazioni del telefono che le notifiche di Chrome siano consentite e non silenziose.' : 'Prova già inviata da poco: riprova tra un minuto.');
      }
    } catch (err) { pushShow('Non riuscito: riprova.'); }
  };

  if (!token) { gate(); return; }
  loadList().then(function () { $('main').hidden = false; pushCheck(); }).catch(function (e) { if (!$('gate').hidden) return; gate('Non riesco a caricare i messaggi. Controlla la connessione e riprova.'); });
  setInterval(refresh, 10000);
  document.addEventListener('visibilitychange', refresh);
})();
