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

  if (!token) { gate(); return; }
  loadList().then(function () { $('main').hidden = false; }).catch(function (e) { if (!$('gate').hidden) return; gate('Non riesco a caricare i messaggi. Controlla la connessione e riprova.'); });
  setInterval(refresh, 10000);
  document.addEventListener('visibilitychange', refresh);
})();
