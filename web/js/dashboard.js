/* Clean Dog · business dashboard of the staff app. Italian only.
   Reads the sales ledger with the shift token of the staff app, draws the charts in the browser,
   and lets staff add or change sales and customers. Every change goes to the database, which logs the staff name. */
(function () {
  'use strict';

  var cfg = window.CLEANDOG, MOCK = window.CD_LEDGER_MOCK || null;
  var sb = MOCK ? null : window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
  var token = localStorage.getItem('cd_staff_token') || '';
  var TYPES = ['Dog Wash', 'Food', 'Cosmesi', 'Accessorio', 'Online'];
  var MN = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  var MF = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  var WD = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'], WF = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
  var C = { dw: '#3D55D6', shop: '#EE8A14' };
  var LN = ['Totale', 'Dog Wash', 'Shop'], LC = ['#2B3350', '#3D55D6', '#EE8A14'];
  var ERR = {
    SESSION_EXPIRED: 'Turno scaduto: apri di nuovo il turno nell\'app staff.',
    BAD_SALE: 'Controlla la vendita: servono data, tipo e importi scritti come numeri.',
    SALE_NOT_FOUND: 'Questa vendita non c\'è più: aggiorno la lista.',
    BAD_CUSTOMER: 'Scrivi il nome del cliente.',
    OWNER_ONLY: 'Solo il titolare può caricare il file.',
    BAD_FILE: 'Non riesco a leggere il file.',
    BAD_COST: 'Scrivi l\'importo come numero.'
  };
  // a sale is [id, date, first name, last name, kind, product, qty, revenue, margin, phone, bag, note]
  var S = { view: 'dash', m: 0, p: 'all', t: 'Dog Wash', l: 0, pm: 0, pv: 'm', sales: [], details: {}, today: '', owner: false, staff: '',
            sq: '', sk: '', sm: '', sN: 100, cq: '', cs: 'rev', cN: 100, edit: null, auto: false, unit: null, custKey: null, imp: null, costs: {}, lastCost: {}, tax: 0.05, coeff: 0.4, by: null, cost: null };
  var D, M, CUR, DAY, years, CUST = [];

  // ------------------------------------------------------------------ helpers
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function nf(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function eur(n) { return '€' + nf(n); }
  function eur2(n) { return '€' + Number(n).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function pct(n) { return Math.round(n * 100) + '%'; }
  function lab(k) { return MN[+k.slice(5) - 1] + ' ' + k.slice(2, 4); }
  function labF(k) { return MF[+k.slice(5) - 1] + ' ' + k.slice(0, 4); }
  function dfmt(s) { return s ? +s.slice(8) + ' ' + MN[+s.slice(5, 7) - 1] + ' ' + s.slice(0, 4) : '–'; }
  function keyOf(a, b) { return ((a || '') + ' ' + (b || '')).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function fullName(a, b) { return ((a || '') + ' ' + (b || '')).replace(/\s+/g, ' ').trim(); }
  function toNum(v) { var s = String(v == null ? '' : v).trim().replace(/[€\s]/g, ''); if (!s) return null; if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.'); var n = Number(s); return isFinite(n) ? n : NaN; }
  function numIn(n) { return n == null ? '' : String(Math.round(n * 100) / 100).replace('.', ','); }
  function tot(m, i) { return m.v.reduce(function (s, a) { return s + a[i]; }, 0); }
  function dw(m, i) { return m.v[0][i]; }
  function shop(m, i) { return tot(m, i) - dw(m, i); }
  var LV = [tot, dw, shop];
  function dayV(a, i, L) { return L === 1 ? a[i] : L === 2 ? a[i + 2] : a[i] + a[i + 2]; }
  function cum(m, day, i, L) { var s = 0; for (var d in m.daily) if (+d <= day) s += dayV(m.daily[d], i, L || 0); return s; }
  function prevOf(m) { var k = (+m.k.slice(0, 4) - 1) + m.k.slice(4); return M.find(function (x) { return x.k === k; }); }
  function prevVal(m, i, L) { var p = prevOf(m); return p ? (m === CUR ? cum(p, DAY, i, L) : LV[L](p, i)) : null; }
  function others() { return M.filter(function (m) { return m !== CUR; }); }
  function bestMonth(f) { var o = others(); return o.length ? o.reduce(function (a, b) { return f(b) > f(a) ? b : a; }) : null; }
  function chip(d) { return '<span class="chip ' + (d >= 0 ? 'up' : 'down') + '">' + (d >= 0 ? '▲ +' : '▼ −') + Math.abs(Math.round(d * 100)) + '%</span>'; }
  function sel() { return S.p === 'all' ? M : S.p === '12m' ? M.slice(-12) : M.filter(function (m) { return m.k.indexOf(S.p) === 0; }); }
  function pName() { return S.p === 'all' ? 'dall\'apertura' : S.p === '12m' ? 'ultimi 12 mesi' : S.p; }
  function mName() { return S.m ? 'margine' : 'incasso'; }
  function niceMax(v) { if (v <= 0) return 1; var p = Math.pow(10, Math.floor(Math.log10(v))), ks = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]; for (var i = 0; i < ks.length; i++) if (v <= ks[i] * p) return ks[i] * p; return 10 * p; }
  function topR(x, y, w, h, r) { r = Math.max(0, Math.min(r, h, w / 2)); return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z'; }
  function kfmt(v) { return v >= 1000 ? (v / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + 'k' : Math.round(v); }
  function grid(W, l, r, t, H, b, max, fmt) {
    var s = ''; for (var i = 0; i <= 4; i++) { var v = max * i / 4, y = t + (H - t - b) * (1 - i / 4);
      s += '<line x1="' + l + '" x2="' + (W - r) + '" y1="' + y + '" y2="' + y + '" stroke="' + (i ? '#EEF0F5' : '#D5DAE5') + '"/><text x="' + (l - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + fmt(v) + '</text>'; }
    return s;
  }
  var tip = $('tip');
  function showTip(e, h) { tip.innerHTML = h; tip.style.display = 'block'; var w = tip.offsetWidth, hh = tip.offsetHeight, x = e.clientX + 14, y = e.clientY + 14;
    if (x + w > innerWidth - 8) x = e.clientX - w - 14; if (y + hh > innerHeight - 8) y = e.clientY - hh - 14; tip.style.left = Math.max(4, x) + 'px'; tip.style.top = Math.max(4, y) + 'px'; }
  function hideTip() { tip.style.display = 'none'; }
  function tl(c, n, v) { return '<span><em style="font-style:normal"><i style="background:' + c + '"></i>' + n + '</em><strong>' + v + '</strong></span>'; }
  function hits(el, fn) { el.querySelectorAll('.hit').forEach(function (h) { h.onmousemove = function (e) { showTip(e, fn(h)); }; h.onmouseleave = hideTip; }); }
  var toastTimer = null;
  function toast(text, undo) {
    $('toastT').textContent = text; $('toastU').hidden = !undo; $('toastU').onclick = undo ? function () { $('toast').style.display = 'none'; undo(); } : null;
    $('toast').style.display = 'flex'; clearTimeout(toastTimer); toastTimer = setTimeout(function () { $('toast').style.display = 'none'; }, undo ? 9000 : 3500);
  }
  function errText(e) { var m = (e && e.message) || ''; if (ERR[m]) return ERR[m]; if (/failed to fetch|network|load failed/i.test(m)) return 'Connessione assente. Riprova.'; return 'Qualcosa non ha funzionato. Riprova.'; }
  async function rpc(name, args) {
    try {
      if (MOCK) return await MOCK(name, args || {});
      var r = await sb.rpc(name, Object.assign({ p_token: token }, args || {}));
      if (r.error) throw r.error;
      return r.data;
    } catch (e) { if (e && e.message === 'SESSION_EXPIRED') gate(ERR.SESSION_EXPIRED); throw e; }
  }
  function gate(msg) { document.querySelectorAll('dialog[open]').forEach(function (d) { d.close(); }); $('app').hidden = true; $('gate').hidden = false; if (msg) $('gateMsg').textContent = msg; }

  // ------------------------------------------------------------------ numbers from the ledger
  function compute() {
    var today = S.today, months = {}, prods = {}, cust = {}, firstK = today.slice(0, 7), lastK = today.slice(0, 7);
    S.sales.forEach(function (r) { var k = r[1].slice(0, 7); if (k < firstK) firstK = k; if (k > lastK) lastK = k; });
    for (var y = +firstK.slice(0, 4), mo = +firstK.slice(5); ; mo++) {
      if (mo > 12) { mo = 1; y++; }
      var k = y + '-' + (mo < 10 ? '0' : '') + mo;
      months[k] = { k: k, v: TYPES.map(function () { return [0, 0, 0]; }), c: {}, daily: {}, wd: WD.map(function () { return [0, 0, {}]; }), dim: new Date(y, mo, 0).getDate() };
      if (k >= lastK) break;
    }
    S.sales.forEach(function (r) {
      var m = months[r[1].slice(0, 7)], ti = TYPES.indexOf(r[4]), rev = +r[7] || 0, mar = +r[8] || 0, d = +r[1].slice(8);
      if (ti < 0) ti = 1;
      m.v[ti][0] += rev; m.v[ti][1] += mar; m.v[ti][2]++;
      var dd = m.daily[d] || (m.daily[d] = [0, 0, 0, 0]), o = ti === 0 ? 0 : 2; dd[o] += rev; dd[o + 1] += mar;
      var w = m.wd[(new Date(+r[1].slice(0, 4), +r[1].slice(5, 7) - 1, d).getDay() + 6) % 7]; w[0] += rev; w[1] += mar; w[2][r[1]] = 1;
      var key = keyOf(r[2], r[3]);
      if (key) {
        m.c[key] = 1;
        var c = cust[key] || (cust[key] = { key: key, first: r[2], last: r[3], f: r[1], l: r[1], d: {}, rev: 0, mar: 0, dw: 0, shop: 0, n: 0, phone: '' });
        if (r[1] < c.f) c.f = r[1]; if (r[1] >= c.l) { c.l = r[1]; c.first = r[2]; c.last = r[3]; }
        c.d[r[1]] = 1; c.rev += rev; c.mar += mar; c.n++; if (ti === 0) c.dw++; else c.shop += rev; if (r[9]) c.phone = r[9];
      }
      var pk = (ti === 0 ? 'Dog Wash' : 'Shop') + '|' + (r[5] || '(senza nome)'), p = prods[pk] || (prods[pk] = [0, 0, 0]);
      p[0] += +r[6] || 1; p[1] += rev; p[2] += mar;
    });
    M = Object.keys(months).sort().map(function (k) { var m = months[k]; m.cust = Object.keys(m.c).length; m.wd = m.wd.map(function (a) { return [a[0], a[1], Object.keys(a[2]).length]; }); return m; });
    CUR = months[today.slice(0, 7)]; DAY = +today.slice(8);
    years = []; M.forEach(function (m) { var y = m.k.slice(0, 4); if (years.indexOf(y) < 0) years.push(y); });
    var cl = Object.keys(cust).map(function (k) { var c = cust[k]; c.visits = Object.keys(c.d).length; return c; });
    var cutD = new Date(+today.slice(0, 4), +today.slice(5, 7) - 1, DAY - 90), cut = cutD.getFullYear() + '-' + ('0' + (cutD.getMonth() + 1)).slice(-2) + '-' + ('0' + cutD.getDate()).slice(-2);
    var newBy = {}, vis = {}; cl.forEach(function (c) { var k = c.f.slice(0, 7); newBy[k] = (newBy[k] || 0) + 1; var n = Math.min(c.visits, 6); vis[n] = (vis[n] || 0) + 1; });
    var lapsedAll = cl.filter(function (c) { return c.visits >= 2 && c.l < cut; });
    var byRev = function (a, b) { return b.rev - a.rev; };
    function topP(t) { return Object.keys(prods).filter(function (k) { return k.indexOf(t + '|') === 0; }).map(function (k) { return [k.slice(t.length + 1)].concat(prods[k]); }).sort(function (a, b) { return b[2] - a[2]; }).slice(0, 12); }
    D = { prods: { 'Dog Wash': topP('Dog Wash'), 'Shop': topP('Shop') },
          cust: { n: cl.length, repeat: cl.filter(function (c) { return c.visits >= 2; }).length, loyal: cl.filter(function (c) { return c.visits >= 5; }).length,
                  dwOnly: cl.filter(function (c) { return c.dw > 0 && c.shop === 0; }).length, dwAny: cl.filter(function (c) { return c.dw > 0; }).length,
                  newBy: newBy, vis: vis, top: cl.slice().sort(byRev).slice(0, 15), lapsed: lapsedAll.filter(function (c) { return c.visits >= 3; }).sort(byRev).slice(0, 15),
                  lapsedN: lapsedAll.length, lapsedRev: lapsedAll.reduce(function (s, c) { return s + c.rev; }, 0) } };
    // the customer list: everyone on the sales, plus customers saved without sales
    Object.keys(S.details).forEach(function (k) { if (!cust[k]) { var d = S.details[k]; cust[k] = { key: k, first: d.first_name, last: d.last_name, f: '', l: '', rev: 0, mar: 0, n: 0, visits: 0, phone: '' }; } });
    CUST = Object.keys(cust).map(function (k) { var c = cust[k], d = S.details[k] || {};
      return { key: k, first: d.first_name || c.first, last: d.first_name ? d.last_name : c.last, name: d.first_name ? fullName(d.first_name, d.last_name) : fullName(c.first, c.last),
               phone: d.phone || c.phone || '', email: d.email || '', dog: d.dog_name || '', size: d.dog_size || '', note: d.note || '', f: c.f, l: c.l, visits: c.visits, rev: c.rev, n: c.n }; });
  }

  // ------------------------------------------------------------------ dashboard
  function hero() {
    var b = bestMonth(function (m) { return tot(m, 0); }) || CUR, bm = bestMonth(function (m) { return tot(m, 1); }) || CUR, ly = prevOf(CUR);
    var rev = tot(CUR, 0), mar = tot(CUR, 1), n = CUR.v.reduce(function (s, a) { return s + a[2]; }, 0), proj = rev / DAY * CUR.dim, share = tot(b, 0) ? rev / tot(b, 0) : 0;
    var lyChip = '<span class="chip">nessun dato</span>', lyTxt = 'l\'anno scorso non c\'erano vendite';
    if (ly) { var l = cum(ly, DAY, 0, 0); if (l > 0) { lyChip = chip(rev / l - 1); lyTxt = eur(l) + ' al giorno ' + DAY + ' di ' + labF(ly.k); } }
    $('hero').innerHTML = '<div><div class="eyebrow">' + labF(CUR.k) + ' finora · giorno ' + DAY + ' di ' + CUR.dim + '</div>' +
      '<div class="big num">' + eur(rev) + '</div><div class="sub">incasso del mese · al ritmo di oggi <b>' + eur(proj) + '</b> a fine mese</div>' +
      '<div class="track"><i style="width:' + Math.min(100, share * 100) + '%"></i></div>' +
      '<div class="sub"><b>' + pct(share) + '</b> del mese migliore di sempre (' + eur(tot(b, 0)) + ' a ' + labF(b.k) + ')' + (b !== CUR && proj > tot(b, 0) ? ' · <b>record a portata di mano</b>' : '') + '</div></div>' +
      '<div class="minis">' +
      '<div class="mini"><div class="l">Margine del mese</div><div class="v num">' + eur(mar) + '</div><div class="d">' + pct(rev ? mar / rev : 0) + ' dell\'incasso · ' + pct(tot(bm, 1) ? mar / tot(bm, 1) : 0) + ' del migliore (' + lab(bm.k) + ')</div></div>' +
      '<div class="mini"><div class="l">Rispetto allo stesso giorno di un anno fa</div><div class="v num">' + lyChip + '</div><div class="d">' + lyTxt + '</div></div>' +
      '<div class="mini"><div class="l">Dog Wash · Shop</div><div class="v num">' + eur(dw(CUR, 0)) + ' · ' + eur(shop(CUR, 0)) + '</div><div class="d">lo shop è il ' + pct(rev ? shop(CUR, 0) / rev : 0) + ' del mese</div></div>' +
      '<div class="mini"><div class="l">Vendite · clienti</div><div class="v num">' + n + ' · ' + CUR.cust + '</div><div class="d">scontrino medio ' + (n ? eur2(rev / n) : '–') + '</div></div></div>';
  }
  function kpis() {
    var ms = sel(), sum = function (f, i) { return ms.reduce(function (s, m) { return s + f(m, i); }, 0); };
    var rev = sum(tot, 0), mar = sum(tot, 1), n = ms.reduce(function (s, m) { return s + m.v.reduce(function (a, b) { return a + b[2]; }, 0); }, 0);
    var full = ms.filter(function (m) { return m !== CUR; }), avg = full.length ? full.reduce(function (s, m) { return s + tot(m, S.m); }, 0) / full.length : 0;
    function k(l, v, d) { return '<div class="card c3 kpi"><div class="l">' + l + '</div><div class="v num">' + v + '</div><div class="d">' + d + '</div></div>'; }
    $('kpis').innerHTML = k('Incasso · ' + pName(), eur(rev), ms.length + ' mesi') + k('Margine · ' + pName(), eur(mar), pct(rev ? mar / rev : 0) + ' dell\'incasso') +
      k('Media di un mese intero', eur(avg), mName() + ', mese in corso escluso') + k('Vendite registrate', nf(n), 'scontrino medio ' + (n ? eur2(rev / n) : '–') + ' · Dog Wash ' + pct(rev ? sum(dw, 0) / rev : 0));
  }
  function monthly() {
    var ms = sel(), i = S.m, W = 1160, H = 190, l = 48, r = 6, t = 16, b = 26, n = ms.length, band = (W - l - r) / Math.max(1, n), bw = Math.max(5, Math.min(40, band * .66)), step = n <= 16 ? 1 : n <= 28 ? 2 : 3;
    var out = '', tips = [];
    [1, 2, 0].forEach(function (L) {
      var f = LV[L], v = ms.map(function (m) { return Math.max(0, f(m, i)); }), pv = ms.map(function (m) { return prevVal(m, i, L); });
      var max = niceMax(Math.max.apply(null, v.concat(pv.map(function (q) { return q || 0; }), [0]))), y = function (q) { return t + (H - t - b) * (1 - q / max); };
      var a = 0, c = 0; ms.forEach(function (m, j) { if (pv[j] != null) { a += v[j]; c += pv[j]; } });
      var s = grid(W, l, r, t, H, b, max, kfmt);
      ms.forEach(function (m, j) {
        var x = l + j * band + (band - bw) / 2;
        if (v[j] > 0) s += '<path d="' + topR(x, y(v[j]), bw, y(0) - y(v[j]), 4) + '" fill="' + LC[L] + '"/>';
        if (pv[j] != null) { var yy = y(pv[j]); s += '<line x1="' + (x - 3) + '" x2="' + (x + bw + 3) + '" y1="' + yy + '" y2="' + yy + '" stroke="#fff" stroke-width="5"/><line x1="' + (x - 3) + '" x2="' + (x + bw + 3) + '" y1="' + yy + '" y2="' + yy + '" stroke="#0B1533" stroke-width="2.5" stroke-linecap="round"/>'; }
        if ((n - 1 - j) % step === 0) s += '<text x="' + (x + bw / 2) + '" y="' + (H - 7) + '" text-anchor="middle">' + lab(m.k) + '</text>';
        s += '<rect class="hit" data-t="' + tips.length + '" x="' + (l + j * band) + '" y="' + t + '" width="' + band + '" height="' + (H - t - b) + '"/>';
        tips.push('<b>' + LN[L] + ' · ' + labF(m.k) + (m === CUR ? ' (fino al giorno ' + DAY + ')' : '') + '</b>' + tl(LC[L], 'Quest\'anno', eur(v[j])) +
          (pv[j] != null ? tl('#fff', 'Un anno prima' + (m === CUR ? ' (stesso giorno)' : ''), eur(pv[j])) + tl('transparent', 'Differenza', pv[j] ? (v[j] >= pv[j] ? '+' : '−') + Math.abs(Math.round((v[j] / pv[j] - 1) * 100)) + '%' : '–') : tl('transparent', 'Un anno prima', 'nessun dato')));
      });
      out += '<div class="ph"><b><i style="background:' + LC[L] + '"></i>' + LN[L] + '</b><span class="num">' + eur(v.reduce(function (q, w) { return q + w; }, 0)) + '</span>' +
        (c ? chip(a / c - 1) + '<small>rispetto agli stessi mesi di un anno prima (' + eur(c) + ')</small>' : '<small>nessun anno precedente da confrontare</small>') + '</div>' +
        '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + LN[L] + ' per mese rispetto all\'anno prima">' + s + '</svg>';
    });
    $('chMonthly').innerHTML = out; $('mTitle').textContent = (S.m ? 'Margine' : 'Incasso') + ' per mese rispetto all\'anno prima · ' + pName();
    hits($('chMonthly'), function (h) { return tips[+h.dataset.t]; });
  }
  function yearPts(yr, i, L, stop) {
    var pts = [], a = 0;
    for (var mo = 1; mo <= 12; mo++) {
      var k = yr + '-' + (mo < 10 ? '0' : '') + mo, m = M.find(function (x) { return x.k === k; }), dim = new Date(+yr, mo, 0).getDate();
      for (var d = 1; d <= dim; d++) { if (m && m.daily[d]) a += dayV(m.daily[d], i, L); if (mo === 2 && d === 29) continue; pts.push(a); if (stop && k === CUR.k && d === DAY) return pts; }
    }
    return pts;
  }
  function pace() {
    var i = S.pm, L = S.l, yv = S.pv === 'y', Y = CUR.k.slice(0, 4), N = yv ? 365 : 31, cur, ly = null, b = null;
    if (yv) {
      cur = { n: Y + ' (finora)', pts: yearPts(Y, i, L, true) };
      var sum = function (y) { return M.filter(function (m) { return m.k.indexOf(y) === 0; }).reduce(function (q, m) { return q + LV[L](m, i); }, 0); }, oth = years.filter(function (y) { return y !== Y; });
      if (years.indexOf(String(+Y - 1)) >= 0) ly = { id: String(+Y - 1), n: String(+Y - 1), pts: yearPts(String(+Y - 1), i, L) };
      if (oth.length) { var by = oth.reduce(function (q, y) { return sum(y) > sum(q) ? y : q; }); b = { id: by, n: by, pts: yearPts(by, i, L) }; }
    } else {
      var mp = function (m) { var p = []; for (var d = 1; d <= (m === CUR ? DAY : m.dim); d++) p.push(cum(m, d, i, L)); return p; };
      cur = { n: lab(CUR.k) + ' (finora)', pts: mp(CUR) }; var lm = prevOf(CUR), bm = bestMonth(function (m) { return LV[L](m, i); });
      if (lm) ly = { id: lm.k, n: lab(lm.k), pts: mp(lm) }; if (bm) b = { id: bm.k, n: lab(bm.k), pts: mp(bm) };
    }
    var ser = [{ n: cur.n, pts: cur.pts, c: LC[L], w: 3, d: '' }];
    if (ly && b && ly.id === b.id) ser.push({ n: 'Anno scorso e record: ' + ly.n, pts: ly.pts, c: '#6B7385', w: 2, d: '' });
    else { if (ly) ser.push({ n: 'Anno scorso: ' + ly.n, pts: ly.pts, c: '#6B7385', w: 2, d: '' }); if (b) ser.push({ n: 'Record: ' + b.n, pts: b.pts, c: '#8A93A8', w: 2, d: '5 5' }); }
    var W = 640, H = 320, l = 46, r = 64, t = 14, b2 = 30, max = niceMax(Math.max.apply(null, ser.map(function (q) { return Math.max.apply(null, q.pts.concat([0])); })));
    var x = function (d) { return l + (W - l - r) * (d - 1) / (N - 1); }, y = function (v) { return t + (H - t - b2) * (1 - v / max); };
    var MS = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335], dl = function (d) { if (!yv) return 'Giorno ' + d; var k = 11; while (MS[k] > d) k--; return (d - MS[k] + 1) + ' ' + MN[k]; };
    var s = grid(W, l, r, t, H, b2, max, kfmt);
    if (yv) MS.forEach(function (d, k) { s += '<text x="' + x(d + 15) + '" y="' + (H - 8) + '" text-anchor="middle">' + MN[k] + '</text>' + (k ? '<line x1="' + x(d) + '" x2="' + x(d) + '" y1="' + (H - b2) + '" y2="' + (H - b2 + 5) + '" stroke="#D5DAE5"/>' : ''); });
    else [1, 5, 10, 15, 20, 25, 31].forEach(function (d) { s += '<text x="' + x(d) + '" y="' + (H - 8) + '" text-anchor="middle">' + d + '</text>'; });
    var ends = [];
    ser.slice().reverse().forEach(function (q) {
      s += '<path d="' + q.pts.map(function (v, k) { return (k ? 'L' : 'M') + x(k + 1).toFixed(1) + ',' + y(v).toFixed(1); }).join('') + '" fill="none" stroke="' + q.c + '" stroke-width="' + q.w + '" stroke-dasharray="' + q.d + '" stroke-linejoin="round" stroke-linecap="round"/>';
      var e = q.pts.length; s += '<circle cx="' + x(e) + '" cy="' + y(q.pts[e - 1]) + '" r="4.5" fill="' + q.c + '" stroke="#fff" stroke-width="2"/>'; ends.push({ x: x(e), y: y(q.pts[e - 1]), v: q.pts[e - 1] });
    });
    ends.sort(function (a, c) { return a.y - c.y; }); for (var k = 1; k < ends.length; k++) if (Math.abs(ends[k].x - ends[k - 1].x) < 40 && ends[k].y - ends[k - 1].y < 15) ends[k].y = ends[k - 1].y + 15;
    ends.forEach(function (e) { s += '<text x="' + (e.x + 9) + '" y="' + (e.y + 4) + '" style="fill:#0B1533;font-weight:800">' + eur(e.v) + '</text>'; });
    s += '<line id="pcx" y1="' + t + '" y2="' + (H - b2) + '" stroke="#0B1533" stroke-opacity=".35" style="display:none"/><rect id="pov" x="' + l + '" y="' + t + '" width="' + (W - l - r) + '" height="' + (H - t - b2) + '" fill="transparent"/>';
    $('chPace').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Andamento rispetto all\'anno scorso e al record">' + s + '</svg>';
    $('pLegend').innerHTML = ser.map(function (q) { return '<span><i class="ln" style="background:' + (q.d ? 'repeating-linear-gradient(90deg,' + q.c + ' 0 4px,transparent 4px 7px)' : q.c) + '"></i>' + q.n + '</span>'; }).join('');
    var e = cur.pts.length, now = cur.pts[e - 1], lyv = ly ? ly.pts[Math.min(e, ly.pts.length) - 1] : 0;
    $('pTitle').innerHTML = (yv ? 'Il ritmo dell\'anno' : 'Il ritmo del mese') + ' · ' + LN[L] + ', ' + (i ? 'margine' : 'incasso') + (lyv > 0 ? ' ' + chip(now / lyv - 1) : '');
    $('pHint').textContent = (yv ? 'Somma progressiva dal 1° gennaio al 31 dicembre. Il ' + Y + ' finora è a ' + eur(now) : 'Somma progressiva giorno per giorno. ' + labF(CUR.k) + ' finora è a ' + eur(now)) +
      (lyv > 0 ? ', contro ' + eur(lyv) + (yv ? ' alla stessa data dell\'anno scorso.' : ' allo stesso giorno dell\'anno scorso.') : '.');
    var ov = $('pov'), cx = $('pcx');
    ov.onmousemove = function (ev) { var bb = ov.getBoundingClientRect(), d = Math.max(1, Math.min(N, Math.round((ev.clientX - bb.left) / bb.width * (N - 1)) + 1));
      cx.setAttribute('x1', x(d)); cx.setAttribute('x2', x(d)); cx.style.display = '';
      showTip(ev, '<b>' + dl(d) + '</b>' + ser.map(function (q) { return tl(q.c, q.n, d <= q.pts.length ? eur(q.pts[d - 1]) : '–'); }).join('')); };
    ov.onmouseleave = function () { cx.style.display = 'none'; hideTip(); };
  }
  function mix() {
    var ms = sel(), i = S.m, col = function (k, j) { return ms.reduce(function (s, m) { return s + m.v[k][j]; }, 0); };
    var v = TYPES.map(function (_, k) { return col(k, i); }), r = TYPES.map(function (_, k) { return col(k, 0); }), g = TYPES.map(function (_, k) { return col(k, 1); });
    var T = v.reduce(function (a, b) { return a + b; }, 0) || 1, mx = Math.max.apply(null, v) || 1;
    $('mix').innerHTML = TYPES.map(function (n, k) { return '<div class="row"><div class="n">' + n + '</div><div class="t"><i style="width:' + Math.max(0, v[k]) / mx * 100 + '%;background:' + (k ? C.shop : C.dw) + '"></i></div><div class="x">' + eur(v[k]) + ' <small>' + pct(v[k] / T) + '</small></div></div>'; }).join('') +
      '<p class="hint" style="margin:12px 0 0">Margine su ogni euro venduto: ' + TYPES.map(function (n, k) { return r[k] > 0 ? n + ' <b style="color:var(--ink)">' + pct(g[k] / r[k]) + '</b>' : ''; }).filter(Boolean).join(' · ') + '</p>';
    $('mixHint').textContent = 'Quota di ' + mName() + ' per linea di prodotto · ' + pName() + '. Blu è il Dog Wash, arancione lo shop.';
  }
  function wdAgg(ms, i) { return WD.map(function (_, k) { var s = ms.reduce(function (a, m) { return a + m.wd[k][i]; }, 0), d = ms.reduce(function (a, m) { return a + m.wd[k][2]; }, 0); return { avg: d ? s / d : 0, days: d, sum: s }; }); }
  function weekday() {
    var a = wdAgg(sel(), S.m), W = 560, H = 300, l = 44, r = 6, t = 24, b = 30, band = (W - l - r) / 7, bw = band * .6, max = niceMax(Math.max.apply(null, a.map(function (q) { return q.avg; }))), y = function (v) { return t + (H - t - b) * (1 - v / max); };
    var s = grid(W, l, r, t, H, b, max, kfmt);
    a.forEach(function (q, k) { var x = l + k * band + (band - bw) / 2;
      if (q.days && q.avg > 0) s += '<path d="' + topR(x, y(q.avg), bw, y(0) - y(q.avg), 4) + '" fill="' + C.dw + '"/><text x="' + (x + bw / 2) + '" y="' + (y(q.avg) - 7) + '" text-anchor="middle" style="fill:#0B1533;font-weight:800">' + eur(q.avg) + '</text>';
      s += '<text x="' + (x + bw / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + WD[k] + '</text><rect class="hit" data-k="' + k + '" x="' + (l + k * band) + '" y="' + t + '" width="' + band + '" height="' + (H - t - b) + '"/>'; });
    $('chWd').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Media per giorno della settimana">' + s + '</svg>';
    $('wdHint').textContent = 'Media di ' + mName() + ' per giorno con almeno una vendita · ' + pName() + '.';
    hits($('chWd'), function (h) { var q = a[+h.dataset.k]; return '<b>' + WF[+h.dataset.k] + '</b>' + tl(C.dw, 'Media al giorno', eur(q.avg)) + tl('transparent', 'Giorni con vendite', q.days) + tl('transparent', 'Totale', eur(q.sum)); });
  }
  function prods() {
    var p = D.prods[S.t] || [], i = S.m ? 3 : 2, mx = Math.max.apply(null, p.map(function (q) { return q[i]; }).concat([1])), c = S.t === 'Shop' ? C.shop : C.dw;
    $('prods').innerHTML = p.length ? p.map(function (q) { return '<div class="row p"><div class="n" title="' + esc(q[0]) + '">' + esc(q[0]) + '</div><div class="t"><i style="width:' + Math.max(0, q[i]) / mx * 100 + '%;background:' + c + '"></i></div><div class="x">' + eur(q[i]) + ' <small>× ' + nf(q[1]) + '</small></div></div>'; }).join('') : '<p class="hint">Ancora nessuna vendita.</p>';
  }
  function customersCards() {
    var c = D.cust, n = Math.max(1, c.n);
    function k(l, v, d) { return '<div class="card c3 kpi"><div class="l">' + l + '</div><div class="v num">' + v + '</div><div class="d">' + d + '</div></div>'; }
    $('custK').innerHTML = k('Clienti nel registro', nf(c.n), 'nomi diversi sulle vendite') + k('Tornati almeno una volta', pct(c.repeat / n), c.repeat + ' clienti') +
      k('Fedeli (5 o più visite)', c.loyal, pct(c.loyal / n) + ' di tutti i clienti') + k('Spariti da 90 giorni o più', c.lapsedN, 'da te hanno speso ' + eur(c.lapsedRev));
    var v = M.map(function (m) { return c.newBy[m.k] || 0; }), W = 760, H = 240, l = 40, r = 6, t = 16, b = 30, band = (W - l - r) / M.length, bw = Math.min(34, band * .7), max = niceMax(Math.max.apply(null, v.concat([1]))), y = function (q) { return t + (H - t - b) * (1 - q / max); };
    var s = grid(W, l, r, t, H, b, max, function (q) { return Math.round(q); });
    M.forEach(function (m, j) { var x = l + j * band + (band - bw) / 2; if (v[j]) s += '<path d="' + topR(x, y(v[j]), bw, y(0) - y(v[j]), 4) + '" fill="' + C.dw + '"/>';
      if ((M.length - 1 - j) % 3 === 0) s += '<text x="' + (x + bw / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + lab(m.k) + '</text>';
      s += '<rect class="hit" data-j="' + j + '" x="' + (l + j * band) + '" y="' + t + '" width="' + band + '" height="' + (H - t - b) + '"/>'; });
    $('chNew').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Nuovi clienti per mese">' + s + '</svg>';
    hits($('chNew'), function (h) { var j = +h.dataset.j; return '<b>' + labF(M[j].k) + '</b>' + tl(C.dw, 'Nuovi clienti', v[j]) + tl('transparent', 'Clienti serviti', M[j].cust); });
    var vv = [1, 2, 3, 4, 5, 6].map(function (q) { return c.vis[q] || 0; }), mx = Math.max.apply(null, vv.concat([1]));
    $('vis').innerHTML = vv.map(function (q, j) { return '<div class="row"><div class="n">' + (j === 0 ? 'Una volta sola' : j === 5 ? '6 o più visite' : (j + 1) + ' visite') + '</div><div class="t"><i style="width:' + q / mx * 100 + '%;background:' + C.dw + '"></i></div><div class="x">' + q + ' <small>' + pct(q / n) + '</small></div></div>'; }).join('');
    function tb(rows) { return rows.length ? '<table><thead><tr><th>Cliente</th><th>Ultima visita</th><th class="r">Visite</th><th class="r">Speso</th></tr></thead><tbody class="click">' +
      rows.map(function (q) { return '<tr data-cust="' + esc(q.key) + '"><td class="nm w"><b>' + esc(fullName(q.first, q.last)) + '</b></td><td>' + dfmt(q.l) + '</td><td class="r">' + q.visits + '</td><td class="r">' + eur(q.rev) + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="hint">Nessuno, per ora.</p>'; }
    $('lapsed').innerHTML = tb(c.lapsed); $('vip').innerHTML = tb(c.top);
  }
  function actions() {
    var c = D.cust, A = [], w = wdAgg(M.slice(-12), 0).map(function (q, k) { q.k = k; return q; }).filter(function (q) { return q.days >= 8; });
    A.push({ k: 'Riconquista', h: c.lapsedN + ' clienti che tornavano non si vedono più', p: 'Sono venuti almeno due volte, poi più niente da 90 giorni o più. In tutto da te hanno speso ' + eur(c.lapsedRev) + '.', d: 'Manda un WhatsApp “ci manchi” con un\'offerta lavaggio. Parti dalla lista qui sotto.' });
    if (w.length > 1) { var lo = w.reduce(function (a, b) { return b.avg < a.avg ? b : a; }), hi = w.reduce(function (a, b) { return b.avg > a.avg ? b : a; });
      A.push({ k: 'Giorno fiacco', h: 'Il ' + WF[lo.k] + ' è il giorno più tranquillo', p: 'Negli ultimi 12 mesi un ' + WF[lo.k] + ' porta in media ' + eur(lo.avg) + ', contro ' + eur(hi.avg) + ' di un ' + WF[hi.k] + '.', d: 'Prova un\'offerta valida solo il ' + WF[lo.k] + ' (lavaggio + snack) per spostare gente dal ' + WF[hi.k] + '.' }); }
    A.push({ k: 'Vendita incrociata', h: c.dwOnly + ' clienti del lavaggio non hanno mai comprato nello shop', p: 'Sono il ' + pct(c.dwOnly / Math.max(1, c.dwAny)) + ' di chi ha usato il lavaggio. Passano già davanti agli scaffali.', d: 'Dai un buono shop al lavaggio, valido lo stesso giorno.' });
    var one = c.vis[1] || 0; A.push({ k: 'Seconda visita', h: 'Il ' + pct(one / Math.max(1, c.n)) + ' dei clienti è venuto una volta sola', p: one + ' persone hanno comprato in un solo giorno e poi basta. La seconda visita è il passo che li fa diventare abituali.', d: 'Dai a ogni nuovo cliente un biglietto “torna entro 30 giorni”.' });
    var full = others();
    if (full.length) {
      var all = full.reduce(function (s, m) { return s + tot(m, 0); }, 0) / full.length, nx = (+CUR.k.slice(5)) % 12, q = full.filter(function (m) { return +m.k.slice(5) - 1 === nx; });
      if (q.length && all > 0) { var av = q.reduce(function (s, m) { return s + tot(m, 0); }, 0) / q.length, d = av / all - 1;
        A.push({ k: 'Gioca d\'anticipo', h: MF[nx].charAt(0).toUpperCase() + MF[nx].slice(1) + ' di solito è ' + (Math.abs(d) < .05 ? 'un mese nella media' : d < 0 ? 'un mese più lento' : 'un mese forte'), p: 'In passato ' + MF[nx] + ' ha fatto in media ' + eur(av) + ', il ' + Math.abs(Math.round(d * 100)) + '% ' + (d < 0 ? 'sotto' : 'sopra') + ' un mese tipico (' + eur(all) + ').', d: d < 0 ? 'Prepara adesso una promozione per alzarlo.' : 'Fai scorta e organizza i turni per tempo.' }); }
    }
    var r = TYPES.map(function (n, k) { return { n: n, rev: M.reduce(function (s, m) { return s + m.v[k][0]; }, 0), mar: M.reduce(function (s, m) { return s + m.v[k][1]; }, 0) }; }).slice(1).filter(function (x) { return x.rev > 300; });
    r.forEach(function (x) { x.pc = x.mar / x.rev; });
    if (r.length > 1) { var h2 = r.reduce(function (a, b) { return b.pc > a.pc ? b : a; }), l2 = r.reduce(function (a, b) { return b.pc < a.pc ? b : a; });
      A.push({ k: 'Margine', h: h2.n + ' è quello che rende di più nello shop', p: h2.n + ' tiene il ' + pct(h2.pc) + ' di ogni vendita come margine, ' + l2.n + ' il ' + pct(l2.pc) + '.', d: 'Dai a ' + h2.n + ' lo scaffale migliore e nominalo alla cassa.' }); }
    $('acts').innerHTML = A.map(function (a) { return '<div class="act"><div class="k">' + a.k + '</div><h4>' + a.h + '</h4><p>' + a.p + '</p><div class="do">' + a.d + '</div></div>'; }).join('');
  }
  function renderDash() {
    var empty = !S.sales.length; $('dashEmpty').hidden = !empty; $('dashBody').hidden = empty; if (empty) return;
    if (S.p !== 'all' && S.p !== '12m' && years.indexOf(S.p) < 0) S.p = 'all';
    $('segP').innerHTML = [['all', 'Sempre'], ['12m', 'Ultimi 12 mesi']].concat(years.slice().reverse().map(function (y) { return [y, y]; })).map(function (p) { return '<button data-v="' + p[0] + '" class="' + (p[0] === S.p ? 'on' : '') + '">' + p[1] + '</button>'; }).join('');
    hero(); kpis(); monthly(); pace(); mix(); weekday(); prods(); customersCards(); actions();
  }

  // ------------------------------------------------------------------ sales list
  function filteredSales() {
    var q = S.sq.trim().toLowerCase();
    return S.sales.filter(function (r) {
      if (S.sk && (S.sk === 'Shop' ? r[4] === 'Dog Wash' : r[4] !== S.sk)) return false;
      if (S.sm && r[1].slice(0, 7) !== S.sm) return false;
      return !q || (r[2] + ' ' + r[3] + ' ' + r[5] + ' ' + r[11] + ' ' + r[9]).toLowerCase().indexOf(q) >= 0;
    }).sort(function (a, b) { return a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : b[0] - a[0]; });
  }
  function renderSales() {
    var rows = filteredSales(), rev = 0, mar = 0; rows.forEach(function (r) { rev += +r[7]; mar += +r[8]; });
    $('sInfo').textContent = nf(rows.length) + (rows.length === 1 ? ' vendita' : ' vendite') + ' · incasso ' + eur2(rev) + ' · margine ' + eur2(mar) + '. Tocca una riga per correggerla.';
    $('sBody').innerHTML = rows.slice(0, S.sN).map(function (r) {
      return '<tr data-sale="' + r[0] + '"><td>' + dfmt(r[1]) + '</td><td class="w"><b>' + esc(fullName(r[2], r[3]) || '–') + '</b></td><td><span class="tag' + (r[4] === 'Dog Wash' ? ' dw' : '') + '">' + esc(r[4]) + '</span></td><td class="w">' + esc(r[5]) + '</td><td class="r">' + numIn(+r[6]) + '</td><td class="r">' + eur2(r[7]) + '</td><td class="r">' + eur2(r[8]) + '</td><td>' + (r[10] === true ? 'sì' : r[10] === false ? 'no' : '') + '</td><td class="w">' + esc(r[11]) + '</td></tr>';
    }).join('') || '<tr><td colspan="9" class="empty">Nessuna vendita con questi filtri.</td></tr>';
    $('sMore').hidden = rows.length <= S.sN;
  }

  // ------------------------------------------------------------------ customers list
  function renderCust() {
    var q = S.cq.trim().toLowerCase(), rows = CUST.filter(function (c) { return !q || (c.name + ' ' + c.dog + ' ' + c.phone + ' ' + c.note).toLowerCase().indexOf(q) >= 0; });
    rows.sort(S.cs === 'name' ? function (a, b) { return a.name.localeCompare(b.name, 'it'); } : S.cs === 'last' ? function (a, b) { return a.l < b.l ? 1 : a.l > b.l ? -1 : 0; } : S.cs === 'visits' ? function (a, b) { return b.visits - a.visits; } : function (a, b) { return b.rev - a.rev; });
    $('cInfo').textContent = nf(rows.length) + (rows.length === 1 ? ' cliente' : ' clienti') + '. Tocca una riga per vedere e correggere la scheda.';
    $('cBody').innerHTML = rows.slice(0, S.cN).map(function (c) {
      return '<tr data-cust="' + esc(c.key) + '"><td class="w"><b>' + esc(c.name) + '</b></td><td>' + esc(c.dog) + (c.size ? ' <small style="color:var(--muted)">' + esc(c.size) + '</small>' : '') + '</td><td>' + esc(c.phone) + '</td><td>' + dfmt(c.f) + '</td><td>' + dfmt(c.l) + '</td><td class="r">' + c.visits + '</td><td class="r">' + eur(c.rev) + '</td></tr>';
    }).join('') || '<tr><td colspan="7" class="empty">Nessun cliente trovato.</td></tr>';
    $('cMore').hidden = rows.length <= S.cN;
  }

  // ------------------------------------------------------------------ income statement
  // Revenues and cost of goods come from the sales. The other lines are one amount per month, kept in S.costs as 'month|line' -> [amount, estimate].
  // Business years run November to October; year 1 also holds October 2023 and what was spent before opening ('pre').
  var LINES = [['inps', 'INPS'], ['opex', 'Costi fissi (affitto, allarme, assicurazione)'], ['utilities', 'Utenze'], ['marketing', 'Marketing'], ['capex', 'Investimenti'], ['unit', 'Macchina Dog Wash'], ['debt', 'Rimborso prestito']];
  var CARRY = { inps: 1, opex: 1, utilities: 1 };
  function setCosts(r) {
    S.costs = {}; S.lastCost = {}; (r.costs || []).forEach(function (c) { S.costs[c[0] + '|' + c[1]] = [+c[2] || 0, !!c[3]]; });
    if (r.tax_rate != null) S.tax = +r.tax_rate; if (r.coeff != null) S.coeff = +r.coeff; lastCosts();
  }
  function lastCosts() { S.lastCost = {}; Object.keys(S.costs).forEach(function (key) { var k = key.split('|'); if (k[0] !== 'pre' && (!S.lastCost[k[1]] || k[0] > S.lastCost[k[1]][0])) S.lastCost[k[1]] = [k[0], S.costs[key][0]]; }); }
  function byOf(k) { if (k === 'pre') return 1; var y = +k.slice(0, 4); return Math.max(1, (+k.slice(5) >= 11 ? y : y - 1) - 2022); }
  // a month with nothing written yet repeats the last amount of the recurring lines, as an estimate
  function costOf(k, line) {
    var c = S.costs[k + '|' + line]; if (c) return { a: c[0], est: c[1] ? 1 : 0 };
    var l = S.lastCost[line]; if (CARRY[line] && l && k !== 'pre' && k > l[0]) return { a: l[1], est: 2 };
    return { a: 0, est: 0 };
  }
  function isFin(o) {
    o.rev = o.dw + o.shop; o.gm = o.rev + o.cdw + o.cshop + o.c.inps;
    o.ebitda = o.gm + o.c.opex + o.c.utilities + o.c.marketing + o.c.capex + o.c.unit;
    o.ebt = o.ebitda + o.c.debt; o.tax = -o.rev * S.coeff * S.tax; o.net = o.ebt + o.tax; return o;
  }
  function isCol(k, m) {
    var o = { k: k, dw: m ? dw(m, 0) : 0, shop: m ? shop(m, 0) : 0, cdw: m ? dw(m, 1) - dw(m, 0) : 0, cshop: m ? shop(m, 1) - shop(m, 0) : 0, c: {}, est: {} };
    LINES.forEach(function (l) { var c = costOf(k, l[0]); o.c[l[0]] = -c.a; o.est[l[0]] = c.est; });
    return isFin(o);
  }
  function isSum(cols, label) {
    var o = { k: label, sum: true, dw: 0, shop: 0, cdw: 0, cshop: 0, c: {}, est: {} }; LINES.forEach(function (l) { o.c[l[0]] = 0; });
    cols.forEach(function (x) { o.dw += x.dw; o.shop += x.shop; o.cdw += x.cdw; o.cshop += x.cshop; LINES.forEach(function (l) { o.c[l[0]] += x.c[l[0]]; if (x.est[l[0]]) o.est[l[0]] = 1; }); });
    return isFin(o);
  }
  function n0(v) { return Math.abs(v) < 0.5 ? '–' : (v < 0 ? '−' : '') + nf(Math.abs(v)); }
  function byName(i, last) { return 'Anno ' + i + ' · ' + (i === 1 ? 'fino a ott 24' : i === last ? 'da nov ' + (22 + i) : 'nov ' + (22 + i) + ' – ott ' + (23 + i)); }
  function renderIS() {
    var all = [isCol('pre', null)].concat(M.map(function (m) { return isCol(m.k, m); })), last = byOf(M[M.length - 1].k), run = 0, i;
    all.forEach(function (o) { run += o.net; o.cum = run; });
    if (S.by == null || (S.by !== 'all' && S.by > last)) S.by = last;
    var seg = ''; for (i = last; i >= 1; i--) seg += '<button data-v="' + i + '" class="' + (S.by === i ? 'on' : '') + '">' + byName(i, last) + '</button>';
    $('segBY').innerHTML = seg + '<button data-v="all" class="' + (S.by === 'all' ? 'on' : '') + '">Tutti gli anni</button>';
    var cols = [], months = S.by !== 'all';
    if (months) cols = all.filter(function (o) { return byOf(o.k) === S.by; });
    else for (i = 1; i <= last; i++) { var part = all.filter(function (o) { return byOf(o.k) === i; }), y = isSum(part, 'Anno ' + i); y.cum = part[part.length - 1].cum; cols.push(y); }
    var T = isSum(cols, 'Totale'); T.cum = cols[cols.length - 1].cum; T.tot = true;
    var view = cols.concat([T]), pc = function (f) { return function (o) { return o.rev ? pct(f(o) / o.rev) : '–'; }; };
    function k(l, v, d) { return '<div class="card c3 kpi"><div class="l">' + l + '</div><div class="v num"' + (v < 0 ? ' style="color:var(--bad)"' : '') + '>' + (v < 0 ? '−' : '') + eur(Math.abs(v)) + '</div><div class="d">' + d + '</div></div>'; }
    var name = months ? 'anno ' + S.by : 'dall\'apertura';
    $('isK').innerHTML = k('Ricavi · ' + name, T.rev, 'Dog Wash ' + pct(T.rev ? T.dw / T.rev : 0)) + k('Margine lordo', T.gm, pc(function (o) { return o.gm; })(T) + ' dei ricavi') +
      k('EBITDA', T.ebitda, pc(function (o) { return o.ebitda; })(T) + ' dei ricavi') + k('Utile netto', T.net, 'dall\'apertura ' + (T.cum < 0 ? '−' : '') + eur(Math.abs(T.cum)));
    var rows = [['Ricavi', function (o) { return o.rev; }, 'b'], ['Dog Wash', function (o) { return o.dw; }, 'sub'], ['Shop', function (o) { return o.shop; }, 'sub'],
      ['Costo del venduto Dog Wash', function (o) { return o.cdw; }], ['Costo del venduto Shop', function (o) { return o.cshop; }], 'inps',
      ['Margine lordo', function (o) { return o.gm; }, 'b'], ['% dei ricavi', pc(function (o) { return o.gm; }), 'p'], 'opex', 'utilities', 'marketing', 'capex', 'unit',
      ['EBITDA', function (o) { return o.ebitda; }, 'b'], ['% dei ricavi', pc(function (o) { return o.ebitda; }), 'p'], 'debt',
      ['Utile prima delle tasse', function (o) { return o.ebt; }, 'b'], ['Tasse (' + pct(S.tax) + ' sul ' + pct(S.coeff) + ' dei ricavi)', function (o) { return o.tax; }],
      ['Utile netto', function (o) { return o.net; }, 'b'], ['% dei ricavi', pc(function (o) { return o.net; }), 'p'], ['Utile netto dall\'apertura', function (o) { return o.cum; }, 'sub']];
    var head = '<tr><th></th>' + view.map(function (o) { return '<th class="r' + (o.tot ? ' tot' : '') + '">' + (o.k === 'pre' ? 'Prima di aprire' : o.sum ? o.k : lab(o.k)) + '</th>'; }).join('') + '</tr>';
    $('isT').innerHTML = '<thead>' + head + '</thead><tbody>' + rows.map(function (r) {
      if (typeof r === 'string') { var L = LINES.find(function (l) { return l[0] === r; });
        return '<tr><td>' + L[1] + '</td>' + view.map(function (o) { var v = o.c[r], ed = months && !o.tot;
          return '<td class="r' + (ed ? ' ed' : '') + (o.est[r] && !o.tot ? ' est' : '') + (o.tot ? ' tot' : '') + '"' + (ed ? ' data-cost="' + o.k + '|' + r + '" tabindex="0"' : '') + '>' + n0(v) + '</td>'; }).join('') + '</tr>'; }
      return '<tr class="' + (r[2] || '') + '"><td>' + r[0] + '</td>' + view.map(function (o) { var v = r[1](o); return '<td class="r' + (o.tot ? ' tot' : '') + (typeof v === 'number' && v < -0.5 ? ' neg' : '') + '">' + (typeof v === 'number' ? n0(v) : v) + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody>';
    $('isHint').innerHTML = 'Importi in euro. <b>Ricavi e costo del venduto</b> si calcolano da soli dalle vendite. ' + (months ? '<b>Le altre righe le scrivi tu: tocca una cifra per cambiarla.</b> ' : 'Per cambiare un costo scegli un anno. ') + 'Le caselle gialle sono stime ancora da confermare.';
  }
  var fK = null;
  function openCost(key) {
    var k = key.split('|'), c = costOf(k[0], k[1]), L = LINES.find(function (l) { return l[0] === k[1]; }); S.cost = k; fK = $('fCost');
    $('dCostT').textContent = L[1].replace(/ \(.*/, '') + ' · ' + (k[0] === 'pre' ? 'prima di aprire' : labF(k[0]));
    fK.amount.value = c.a ? numIn(c.a) : ''; fK.estimate.checked = c.est === 1; $('costErr').textContent = '';
    $('costHint').textContent = c.est === 2 ? 'Per ora il cruscotto ripete l\'ultimo importo scritto (' + eur2(c.a) + ') come stima. Scrivi quello vero quando lo sai.' : 'Scrivi quanto è costato in tutto il mese. Zero se non c\'è stata spesa.';
    $('dCost').showModal(); fK.amount.focus(); fK.amount.select();
  }
  async function saveCost() {
    var a = toNum(fK.amount.value); if (a == null) a = 0; if (isNaN(a) || a < 0) { $('costErr').textContent = ERR.BAD_COST; return; }
    $('costSave').disabled = true;
    try {
      await rpc('staff_ledger_cost_save', { p_month: S.cost[0], p_line: S.cost[1], p_amount: a, p_estimate: fK.estimate.checked });
      S.costs[S.cost.join('|')] = [a, fK.estimate.checked]; lastCosts(); $('dCost').close(); renderIS(); toast('Costo salvato.');
    } catch (e) { $('costErr').textContent = errText(e); }
    $('costSave').disabled = false;
  }

  function renderAll() {
    compute();
    $('asof').textContent = 'Cruscotto · ' + S.staff + ' · oggi ' + dfmt(S.today);
    $('foot').textContent = nf(S.sales.length) + ' vendite nel registro. Shop vuol dire tutto quello che non è Dog Wash.';
    $('importBtn').hidden = !S.owner; $('fileOwner').hidden = S.owner;
    document.querySelectorAll('#dashEmpty [data-act="import"]').forEach(function (b) { b.hidden = !S.owner; });
    $('dlCust').innerHTML = CUST.slice().sort(function (a, b) { return b.n - a.n; }).slice(0, 1500).map(function (c) { return '<option value="' + esc(c.name) + '">'; }).join('');
    show(S.view);
  }
  function show(v) {
    S.view = v; ['dash', 'sales', 'cust', 'is'].forEach(function (x) { $('v-' + x).hidden = x !== v; });
    $('nav').querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === v); });
    if (v === 'dash') renderDash(); else if (v === 'sales') renderSales(); else if (v === 'is') renderIS(); else renderCust();
  }

  // ------------------------------------------------------------------ sale form
  var fS = $('fSale');
  function lastOf(product) { var p = product.trim().toLowerCase(); if (!p) return null; for (var i = S.sales.length - 1; i >= 0; i--) if (S.sales[i][5].toLowerCase() === p && +S.sales[i][6] > 0) return S.sales[i]; return null; }
  function fillProducts() {
    var kind = fS.kind.value, seen = {}, out = [];
    for (var i = S.sales.length - 1; i >= 0 && out.length < 400; i--) { var r = S.sales[i]; if (r[4] === kind && r[5] && !seen[r[5].toLowerCase()]) { seen[r[5].toLowerCase()] = 1; out.push(r[5]); } }
    $('dlProd').innerHTML = out.map(function (p) { return '<option value="' + esc(p) + '">'; }).join('');
  }
  function autoPrice() {
    var r = lastOf(fS.product.value); S.unit = r ? { rev: r[7] / r[6], mar: r[8] / r[6], kind: r[4], date: r[1] } : null;
    if (!S.unit) { $('saleHint').textContent = ''; return; }
    if (S.auto || (!fS.revenue.value && !fS.margin.value)) {
      var q = toNum(fS.qty.value) || 1; S.auto = true;
      if (TYPES.indexOf(S.unit.kind) >= 0 && fS.kind.value !== S.unit.kind) { fS.kind.value = S.unit.kind; fillProducts(); }
      fS.revenue.value = numIn(S.unit.rev * q); fS.margin.value = numIn(S.unit.mar * q);
      $('saleHint').textContent = 'Prezzo e margine presi dall\'ultima vendita di questo prodotto (' + dfmt(S.unit.date) + '). Puoi cambiarli.';
    }
  }
  function openSale(row, preset) {
    S.edit = row || null; S.auto = false; S.unit = null; $('saleErr').textContent = ''; $('saleHint').textContent = '';
    $('dSaleT').textContent = row ? 'Correggi la vendita' : 'Nuova vendita'; $('saleDel').hidden = !row; $('saleDel').classList.remove('sure'); $('saleDel').textContent = 'Elimina'; $('saleAgain').hidden = !!row;
    fS.kind.innerHTML = TYPES.map(function (t) { return '<option>' + t + '</option>'; }).join('');
    fS.date.value = row ? row[1] : (preset && preset.date) || S.today; fS.kind.value = row ? row[4] : (preset && preset.kind) || 'Dog Wash';
    fS.customer.value = row ? fullName(row[2], row[3]) : (preset && preset.customer) || ''; fS.product.value = row ? row[5] : '';
    fS.qty.value = row ? numIn(+row[6]) : '1'; fS.revenue.value = row ? numIn(+row[7]) : ''; fS.margin.value = row ? numIn(+row[8]) : '';
    fS.phone.value = row ? row[9] : ''; fS.bag.value = row ? (row[10] === true ? 'true' : row[10] === false ? 'false' : '') : ''; fS.note.value = row ? row[11] : '';
    fillProducts(); if (!$('dSale').open) $('dSale').showModal(); (row ? fS.revenue : fS.customer.value ? fS.product : fS.customer).focus();
  }
  function splitName(text) {
    var name = text.replace(/\s+/g, ' ').trim(), k = name.toLowerCase(), c = CUST.find(function (x) { return x.key === k; });
    if (c) return [c.first, c.last];
    var i = name.indexOf(' '); return i < 0 ? [name, ''] : [name.slice(0, i), name.slice(i + 1)];
  }
  async function saveSale(again) {
    var rev = toNum(fS.revenue.value), mar = toNum(fS.margin.value), qty = toNum(fS.qty.value), nm = splitName(fS.customer.value);
    if (!fS.date.value) { $('saleErr').textContent = 'Scegli la data.'; return; }
    if (rev == null || isNaN(rev)) { $('saleErr').textContent = 'Scrivi l\'incasso come numero, per esempio 15 oppure 12,50.'; return; }
    if (isNaN(mar) || isNaN(qty) || (qty != null && qty < 0)) { $('saleErr').textContent = 'Controlla quantità e margine: devono essere numeri.'; return; }
    if (mar != null && rev >= 0 && mar > rev + 0.005) { $('saleErr').textContent = 'Il margine è più alto dell\'incasso: controlla i due importi.'; return; }
    var sale = { id: S.edit ? S.edit[0] : null, date: fS.date.value, kind: fS.kind.value, first_name: nm[0], last_name: nm[1], product: fS.product.value, qty: qty == null ? 1 : qty, revenue: rev, margin: mar == null ? 0 : mar, phone: fS.phone.value, bag: fS.bag.value || null, note: fS.note.value };
    $('saleSave').disabled = $('saleAgain').disabled = true; $('saleErr').textContent = '';
    try {
      var saved = await rpc('staff_ledger_sale_save', { p_sale: sale }), i = S.sales.findIndex(function (r) { return r[0] === saved[0]; });
      if (i >= 0) S.sales[i] = saved; else S.sales.push(saved);
      S.sales.sort(function (a, b) { return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] - b[0]; });
      renderAll(); toast(S.edit ? 'Vendita corretta.' : 'Vendita salvata: ' + eur2(saved[7]) + '.');
      if (again) openSale(null, { date: sale.date, customer: fS.customer.value, kind: sale.kind }); else $('dSale').close();
    } catch (e) { $('saleErr').textContent = errText(e); if (e && e.message === 'SALE_NOT_FOUND') reload(); }
    $('saleSave').disabled = $('saleAgain').disabled = false;
  }
  async function deleteSale() {
    var b = $('saleDel'); if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Tocca ancora per eliminare'; return; }
    var id = S.edit[0];
    try {
      await rpc('staff_ledger_sale_delete', { p_id: id }); S.sales = S.sales.filter(function (r) { return r[0] !== id; }); $('dSale').close(); renderAll();
      toast('Vendita eliminata.', async function () { try { var back = await rpc('staff_ledger_sale_delete', { p_id: id, p_undo: true }); S.sales.push(back); S.sales.sort(function (a, b) { return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] - b[0]; }); renderAll(); toast('Vendita rimessa al suo posto.'); } catch (e) { toast(errText(e)); } });
    } catch (e) { $('saleErr').textContent = errText(e); }
  }

  // ------------------------------------------------------------------ customer form
  var fC = $('fCust');
  function openCust(key) {
    var c = key ? CUST.find(function (x) { return x.key === key; }) : null; S.custKey = c ? c.key : null; $('custErr').textContent = '';
    $('dCustT').textContent = c ? c.name : 'Nuovo cliente'; $('custSale').hidden = !c;
    fC.first_name.value = c ? c.first : ''; fC.last_name.value = c ? c.last : ''; fC.phone.value = c ? c.phone : ''; fC.email.value = c ? c.email : '';
    fC.dog_name.value = c ? c.dog : ''; fC.note.value = c ? c.note : '';
    var sz = c ? c.size : ''; if (sz && !Array.prototype.some.call(fC.dog_size.options, function (o) { return o.value === sz; })) fC.dog_size.add(new Option(sz, sz)); fC.dog_size.value = sz;
    var mine = c ? S.sales.filter(function (r) { return keyOf(r[2], r[3]) === c.key; }).reverse() : [];
    $('custHint').textContent = c ? (c.visits ? c.visits + (c.visits === 1 ? ' visita' : ' visite') + ' · ' + eur2(c.rev) + ' spesi · dal ' + dfmt(c.f) + '. Se scrivi il nome di un altro cliente, le vendite vengono unite alle sue.' : 'Nessuna vendita ancora.') : 'Il cliente compare nella lista anche prima della prima vendita.';
    $('custSales').hidden = !mine.length;
    $('custSales').innerHTML = mine.slice(0, 60).map(function (r) { return '<div><span>' + dfmt(r[1]) + ' · ' + esc(r[5] || r[4]) + '</span><b>' + eur2(r[7]) + '</b></div>'; }).join('');
    $('dCust').showModal(); if (!c) fC.first_name.focus();
  }
  async function saveCust() {
    var p = { key: S.custKey, first_name: fC.first_name.value, last_name: fC.last_name.value, phone: fC.phone.value, email: fC.email.value, dog_name: fC.dog_name.value, dog_size: fC.dog_size.value, note: fC.note.value };
    $('custSave').disabled = true; $('custErr').textContent = '';
    try { var r = await rpc('staff_ledger_customer_save', { p_customer: p }); $('dCust').close(); await reload(); toast(S.custKey && r.key !== S.custKey ? 'Cliente rinominato: ' + r.sales_moved + ' vendite spostate.' : 'Scheda salvata.'); }
    catch (e) { $('custErr').textContent = errText(e); }
    $('custSave').disabled = false;
  }

  // ------------------------------------------------------------------ import from the Excel file
  function sheetRows(xml, shared) {
    var rows = {}, re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, m, dec = function (s) { var t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
    while ((m = re.exec(xml))) {
      if (!m[2]) continue; var ref = /\br="([A-Z]+)(\d+)"/.exec(m[1]); if (!ref) continue;
      var t = (/\bt="(\w+)"/.exec(m[1]) || [])[1], v = /<v>([\s\S]*?)<\/v>/.exec(m[2]), val;
      if (t === 'inlineStr') val = dec((m[2].match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(function (x) { return x.replace(/<[^>]+>/g, ''); }).join(''));
      else if (!v) continue; else if (t === 's') val = shared[+v[1]]; else if (t === 'str' || t === 'e') val = dec(v[1]); else { val = Number(v[1]); if (isNaN(val)) val = v[1]; }
      (rows[ref[2]] || (rows[ref[2]] = {}))[ref[1]] = val;
    }
    return rows;
  }
  function xlDate(v) {
    if (typeof v === 'number' && v > 40000 && v < 60000) { var d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5); return d.toISOString().slice(0, 10); }
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v || '').trim()); return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : null;
  }
  function cellText(v) { return v == null ? '' : typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v).trim(); }
  async function readWorkbook(file) {
    var files = window.CDFiles.unzip(await file.arrayBuffer()), by = {}, dec = new TextDecoder('utf-8'); files.forEach(function (f) { by[f.name] = f; });
    async function text(n) { return by[n] ? dec.decode(await by[n].data()) : ''; }
    var wb = await text('xl/workbook.xml'), rels = await text('xl/_rels/workbook.xml.rels'), shared = [], tmp = document.createElement('textarea');
    ((await text('xl/sharedStrings.xml')).match(/<si>[\s\S]*?<\/si>/g) || []).forEach(function (si) { tmp.innerHTML = (si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(function (x) { return x.replace(/<[^>]+>/g, ''); }).join(''); shared.push(tmp.value); });
    async function sheet(name) {
      var tag = (wb.match(/<sheet\b[^>]*>/g) || []).find(function (t) { return t.indexOf('name="' + name + '"') >= 0; }); if (!tag) return null;
      var rid = /r:id="([^"]+)"/.exec(tag)[1], rel = (rels.match(/<Relationship\b[^>]*>/g) || []).find(function (t) { return t.indexOf('Id="' + rid + '"') >= 0; });
      var target = /Target="([^"]+)"/.exec(rel)[1].replace(/^\//, ''); if (target.indexOf('xl/') !== 0) target = 'xl/' + target;
      return sheetRows(await text(target), shared);
    }
    var co = await sheet('Consuntivo'); if (!co) throw new Error('NO_SHEET');
    var nums = Object.keys(co).map(Number).sort(function (a, b) { return a - b; }), head = nums.find(function (n) { return String(co[n].D || '').trim() === 'Tipo'; }); if (!head) throw new Error('NO_SHEET');
    var sales = [], skipped = 0, rev = 0, mar = 0;
    nums.forEach(function (n) {
      if (n <= head) return; var x = co[n], date = xlDate(x.J), kind = String(x.D || '').trim();
      if (/^online/i.test(kind)) kind = 'Online'; if (kind === 'Mix') kind = 'Food';
      if (!date || TYPES.indexOf(kind) < 0) { if (date || Number(x.H)) skipped++; return; }
      var bag = String(x.L || '').trim().toLowerCase(), r = Number(x.H) || 0, g = Number(x.I) || 0; rev += r; mar += g;
      sales.push({ date: date, first_name: cellText(x.B), last_name: cellText(x.C), kind: kind, product: cellText(x.E), qty: Number(x.F) || 1, revenue: Math.round(r * 100) / 100, margin: Math.round(g * 100) / 100,
                   phone: cellText(x.G).replace(/\.0+$/, ''), bag: bag === 'si' || bag === 'sì' ? 'true' : bag === 'no' ? 'false' : null, note: [x.M, x.N, x.O].map(cellText).filter(Boolean).join(' · ') });
    });
    var customers = [], rc = await sheet('Registo Clienti');
    if (rc) { var rn = Object.keys(rc).map(Number).sort(function (a, b) { return a - b; }), h2 = rn.find(function (n) { return /^name/i.test(String(rc[n].C || '').trim()); });
      if (h2) rn.forEach(function (n) { if (n <= h2) return; var x = rc[n]; if (!cellText(x.C)) return;
        customers.push({ first_name: cellText(x.C), last_name: cellText(x.D), dog_size: cellText(x.E), dog_name: cellText(x.F), email: cellText(x.G), phone: cellText(x.H).replace(/\.0+$/, ''), note: x.I ? 'Club: ' + cellText(x.I) : '' }); }); }
    var costs = null, tax = null, coeff = null, im = await sheet('IS Monthly');
    if (im) { var inn = Object.keys(im).map(Number).sort(function (a, b) { return a - b; }), find = function (re) { return inn.find(function (n) { return re.test(String(im[n].B || '').trim()); }); }, rm = find(/^Month$/i), rb = find(/^Cost basis/i);
      if (rm) { costs = []; var CL = [[/^\(-\) INPS/i, 'inps'], [/^\(-\) OPEX/i, 'opex'], [/^\(-\) Utilities/i, 'utilities'], [/^\(-\) Marketing/i, 'marketing'], [/^\(-\) Capex/i, 'capex'], [/^\(-\) Dog Wash Unit/i, 'unit'], [/^\(-\) Debt/i, 'debt']].map(function (x) { return [find(x[0]), x[1]]; });
        Object.keys(im[rm]).forEach(function (col) { if (col === 'B') return; var v = im[rm][col], d = xlDate(v), k = d ? d.slice(0, 7) : /^pre/i.test(String(v)) ? 'pre' : null; if (!k) return;
          var est = rb ? /^est/i.test(String(im[rb][col] || '')) : false;
          CL.forEach(function (x) { var a = x[0] ? Number(im[x[0]][col]) : 0; if (a && Math.abs(a) > 0.004) costs.push([k, x[1], Math.round(-a * 100) / 100, est]); }); });
        var rt = find(/^Tax rate/i), rk = find(/^Coefficiente/i); if (rt) tax = Number(im[rt].C); if (rk) coeff = Number(im[rk].C); } }
    return { sales: sales, customers: customers, skipped: skipped, rev: rev, mar: mar, costs: costs, tax: tax, coeff: coeff };
  }
  // a copy of the register saved with "Scarica una copia"
  function readCopy(text) {
    var j = JSON.parse(text), rev = 0, mar = 0, sales = (j.sales || []).filter(function (x) { return x && x.date && TYPES.indexOf(x.kind) >= 0; });
    sales.forEach(function (x) { rev += +x.revenue || 0; mar += +x.margin || 0; });
    return { sales: sales, customers: j.customers || [], skipped: (j.sales || []).length - sales.length, rev: rev, mar: mar, costs: Array.isArray(j.costs) ? j.costs : null, tax: j.tax_rate, coeff: j.coeff };
  }
  function exportCopy() {
    var sales = S.sales.map(function (r) { return { date: r[1], first_name: r[2], last_name: r[3], kind: r[4], product: r[5], qty: +r[6], revenue: +r[7], margin: +r[8], phone: r[9], bag: r[10] === true ? 'true' : r[10] === false ? 'false' : null, note: r[11] }; });
    var customers = Object.keys(S.details).map(function (k) { var c = S.details[k]; return { first_name: c.first_name, last_name: c.last_name, phone: c.phone, email: c.email, dog_name: c.dog_name, dog_size: c.dog_size, note: c.note }; });
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ cleandog_register: 1, saved: S.today, sales: sales, customers: customers, costs: Object.keys(S.costs).map(function (k) { var x = k.split('|'); return [x[0], x[1], S.costs[k][0], S.costs[k][1]]; }), tax_rate: S.tax, coeff: S.coeff })], { type: 'application/json' }));
    a.download = 'registro-clean-dog-' + S.today + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast('Registro scaricato: ' + nf(sales.length) + ' vendite.');
  }
  function openImport() { S.imp = null; $('impFile').value = ''; $('impNote').hidden = true; $('impErr').textContent = ''; $('impProg').textContent = ''; $('impGo').disabled = true; $('impGo').textContent = 'Sostituisci il registro'; $('dImp').showModal(); }
  async function pickImport(file) {
    $('impErr').textContent = ''; $('impNote').hidden = true; $('impGo').disabled = true; S.imp = null;
    try {
      var d = /\.json$/i.test(file.name) ? readCopy(await file.text()) : await readWorkbook(file); if (!d.sales.length) throw new Error('NO_SHEET'); S.imp = d;
      $('impNote').hidden = false;
      $('impNote').innerHTML = 'Nel file ho letto <b>' + nf(d.sales.length) + ' vendite</b> (incasso ' + eur(d.rev) + ', margine ' + eur(d.mar) + ') e <b>' + d.customers.length + ' schede cliente</b>' + (d.skipped ? ', ' + d.skipped + ' righe saltate perché senza data o tipo' : '') + '.' +
        (d.costs ? ' Per il conto economico ho letto <b>' + d.costs.length + ' costi mensili</b>, che sostituiscono quelli di adesso.' : ' Nel file non c\'è il foglio IS Monthly: i costi del conto economico restano come sono.') +
        (S.sales.length ? '<br><b>Attenzione:</b> le ' + nf(S.sales.length) + ' vendite che ci sono ora nel registro vengono cancellate e sostituite con quelle del file.' : '');
      $('impGo').disabled = false;
    } catch (e) { $('impErr').textContent = e && e.message === 'NO_UNZIP' ? 'Questo browser non riesce ad aprire i file .xlsx: prova con Chrome o Safari aggiornati.' : 'Non riesco a leggere il file: controlla che sia il file Excel con il foglio Consuntivo, oppure una copia scaricata da qui.'; }
  }
  async function runImport() {
    var d = S.imp; if (!d) return; $('impGo').disabled = true; $('impErr').textContent = '';
    try {
      var done = 0, bad = 0;
      for (var i = 0; i < d.sales.length; i += 800) {
        var r = await rpc('staff_ledger_import', { p_rows: d.sales.slice(i, i + 800), p_customers: i === 0 ? d.customers : null, p_replace: i === 0 });
        done += r.sales; bad += r.skipped; $('impProg').textContent = nf(done) + ' di ' + nf(d.sales.length) + ' vendite caricate…';
      }
      if (d.costs) { $('impProg').textContent = 'Carico i costi del conto economico…'; await rpc('staff_ledger_costs_import', { p_costs: d.costs, p_tax: d.tax == null || isNaN(d.tax) ? null : d.tax, p_coeff: d.coeff == null || isNaN(d.coeff) ? null : d.coeff }); }
      $('dImp').close(); await reload(); toast('Registro caricato: ' + nf(done) + ' vendite' + (bad ? ', ' + bad + ' saltate' : '') + '.');
    } catch (e) { $('impErr').textContent = errText(e) + ' Il caricamento si è fermato a metà: riprova da capo.'; $('impGo').disabled = false; }
  }

  // ------------------------------------------------------------------ events
  async function reload() {
    var both = await Promise.all([rpc('staff_ledger'), rpc('staff_ledger_costs')]), r = both[0]; setCosts(both[1] || {});
    S.sales = r.sales || []; S.today = r.today; S.owner = !!r.owner; S.staff = r.staff || ''; S.details = {};
    (r.customers || []).forEach(function (c) { S.details[c.key] = c; });
    renderAll();
  }
  function pick(id, v) { $(id).querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x.dataset.v === String(v)); }); }
  function segOn(id, fn) { $(id).onclick = function (e) { var b = e.target.closest('button'); if (!b) return; pick(id, b.dataset.v); fn(b.dataset.v); }; }
  segOn('nav', show);
  segOn('segM', function (v) { S.m = +v; S.pm = S.m; pick('segPM', S.pm); renderDash(); });
  segOn('segP', function (v) { S.p = v; renderDash(); });
  segOn('segT', function (v) { S.t = v; prods(); });
  segOn('segBY', function (v) { S.by = v === 'all' ? 'all' : +v; renderIS(); });
  segOn('segL', function (v) { S.l = +v; pace(); });
  segOn('segPM', function (v) { S.pm = +v; pace(); });
  segOn('segV', function (v) { S.pv = v; pace(); });
  $('hideBtn').onclick = function () { var h = $('lists').classList.toggle('hide'); $('hideBtn').textContent = h ? 'Mostra i nomi' : 'Nascondi i nomi'; };
  $('newSale').onclick = function () { openSale(null); };
  $('newCust').onclick = function () { openCust(null); };
  $('sk').innerHTML = '<option value="">Tutti i tipi</option><option value="Shop">Tutto lo shop</option>' + TYPES.map(function (t) { return '<option>' + t + '</option>'; }).join('');
  $('sq').oninput = function () { S.sq = this.value; S.sN = 100; renderSales(); };
  $('sk').onchange = function () { S.sk = this.value; S.sN = 100; renderSales(); };
  $('sm').onchange = function () { S.sm = this.value; S.sN = 100; renderSales(); };
  $('sClear').onclick = function () { S.sq = S.sk = S.sm = ''; $('sq').value = $('sk').value = $('sm').value = ''; S.sN = 100; renderSales(); };
  $('sMore').onclick = function () { S.sN += 100; renderSales(); };
  $('cq').oninput = function () { S.cq = this.value; S.cN = 100; renderCust(); };
  $('cs').onchange = function () { S.cs = this.value; renderCust(); };
  $('cMore').onclick = function () { S.cN += 100; renderCust(); };
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-sale],[data-cust],[data-close],[data-act],[data-cost]'); if (!t) return;
    if (t.dataset.close != null) t.closest('dialog').close();
    else if (t.dataset.act === 'import') openImport();
    else if (t.dataset.act === 'export') exportCopy();
    else if (t.dataset.cost) openCost(t.dataset.cost);
    else if (t.dataset.sale) { var id = +t.dataset.sale; openSale(S.sales.find(function (r) { return r[0] === id; })); }
    else if (t.dataset.cust) openCust(t.dataset.cust);
  });
  fS.onsubmit = function (e) { e.preventDefault(); saveSale(false); };
  $('saleAgain').onclick = function () { saveSale(true); };
  $('saleDel').onclick = deleteSale;
  fS.kind.onchange = fillProducts;
  fS.product.oninput = autoPrice;
  fS.qty.oninput = function () { if (S.auto && S.unit) { var q = toNum(fS.qty.value) || 1; fS.revenue.value = numIn(S.unit.rev * q); fS.margin.value = numIn(S.unit.mar * q); } };
  fS.revenue.oninput = function () { var was = S.auto; S.auto = false; if (was && S.unit && S.unit.rev) { var r = toNum(fS.revenue.value); if (r != null && !isNaN(r)) { fS.margin.value = numIn(r * S.unit.mar / S.unit.rev); S.auto = false; } } };
  fS.margin.oninput = function () { S.auto = false; };
  fC.onsubmit = function (e) { e.preventDefault(); saveCust(); };
  $('custSale').onclick = function () { var n = fullName(fC.first_name.value, fC.last_name.value); $('dCust').close(); openSale(null, { customer: n }); };
  $('impFile').onchange = function () { if (this.files && this.files[0]) pickImport(this.files[0]); };
  $('impGo').onclick = runImport;
  $('fCost').onsubmit = function (e) { e.preventDefault(); saveCost(); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.cost) openCost(e.target.dataset.cost); });

  // ------------------------------------------------------------------ start
  if (!token && !MOCK) gate();
  else { $('app').hidden = false; reload().catch(function (e) { if (!(e && e.message === 'SESSION_EXPIRED')) gate(errText(e)); }); }
})();
