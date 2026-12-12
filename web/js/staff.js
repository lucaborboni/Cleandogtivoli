/* Clean Dog Club · staff app (stage 1: PIN, scan, member and purchase, done, undo). Italian only.
   Every action goes to the database with the shift token; the database applies the club rules and logs the staff name. */
(function () {
  'use strict';

  var cfg = window.CLEANDOG;
  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
  var root = document.getElementById('app');
  var LOGO = '../img/logo-176.png';
  var LEVELS = { friend: 'Friend', club: 'Club', ambassador: 'Ambassador' };
  var SIZES = { small: 'Piccola', medium: 'Media', large: 'Grande' };

  var S = {
    device: localStorage.getItem('cd_staff_device') || '',
    token: localStorage.getItem('cd_staff_token') || '',
    staffName: localStorage.getItem('cd_staff_name') || '',
    step: 'pin',
    pin: '',
    deviceInput: '',
    phone: '',
    member: null,      // member state from the database
    coins: 0, spend: '', apply: null, useFree: false,
    result: null,      // last confirmed operation
    recent: null,
    undone: false,
    scanning: false,
    busy: false,
    error: ''
  };
  S.step = !S.device ? 'device' : S.token ? 'scan' : 'pin';

  var ERR = {
    SESSION_EXPIRED: 'Turno scaduto: inserisci di nuovo il PIN.',
    BAD_PIN: 'PIN non corretto.',
    LOCKED: 'Troppi tentativi: riprova tra 10 minuti.',
    BAD_DEVICE: 'Questo dispositivo non è più attivo: inserisci di nuovo il codice.',
    DOG_SIZE_REQUIRED: 'Scegli prima la taglia del cane.',
    VOUCHER_MIN_SPEND: 'Per il buono serve una spesa più alta.',
    VOUCHER_NO_POINTS: 'Il socio non ha abbastanza punti per il buono.',
    NO_FREE_WASH: 'Il socio non ha un lavaggio gratis da usare.',
    NOTHING_TO_SAVE: 'Aggiungi un gettone o la spesa in boutique.',
    BAD_COINS: 'Troppi gettoni in una sola visita.',
    BAD_TOTAL: 'Controlla l\'importo della spesa.',
    NOT_LATEST: 'Si può annullare solo l\'ultima operazione di questo socio.',
    ALREADY_UNDONE: 'Operazione già annullata.',
    MEMBER_NOT_FOUND: 'Socio non trovato.'
  };

  // ------------------------------------------------------------------ helpers
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(n) { return Number(n).toLocaleString('it-IT', { maximumFractionDigits: 2 }); }
  function euro(n) { return '€' + num(n); }
  function euro2(n) { return '€' + Number(n).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function dateLong(iso) { return new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }); }
  function timeOrDate(iso) {
    var d = new Date(iso), now = new Date();
    var time = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === now.toDateString() ? time : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) + ' ' + time;
  }
  function paws(n) { return n === 1 ? '1 zampa' : n + ' zampe'; }
  function spendValue() {
    var n = parseFloat(String(S.spend).replace(',', '.'));
    return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  }
  function errText(e) {
    var m = (e && e.message) || '';
    if (ERR[m]) return ERR[m];
    if (/failed to fetch|network|load failed/i.test(m)) return 'Connessione assente. Riprova.';
    return 'Qualcosa non ha funzionato. Riprova.';
  }
  async function rpc(name, args) {
    var r = await sb.rpc(name, args || {});
    if (r.error) throw r.error;
    return r.data;
  }
  function staffRpc(name, args) {
    return rpc(name, Object.assign({ p_token: S.token }, args || {}));
  }
  function endShift(message) {
    stopScan();
    S.token = ''; S.staffName = ''; S.member = null; S.result = null; S.recent = null; S.pin = '';
    localStorage.removeItem('cd_staff_token'); localStorage.removeItem('cd_staff_name');
    S.step = 'pin'; S.error = message || '';
  }
  async function run(fn) {
    if (S.busy) return;
    S.busy = true; S.error = '';
    render();
    try { await fn(); } catch (e) {
      if (e && e.message === 'SESSION_EXPIRED') endShift(ERR.SESSION_EXPIRED); else S.error = errText(e);
    }
    S.busy = false;
    render();
  }

  // What the voucher row can do with the amounts typed so far.
  function voucherInfo() {
    var m = S.member, total = spendValue();
    var hasPoints = m.points.balance >= m.voucher.points_cost;
    var enough = total >= Number(m.voucher.min_spend);
    var can = hasPoints && enough;
    var wanted = S.apply == null ? !!m.voucher.pending : S.apply;
    return { can: can, hasPoints: hasPoints, enough: enough, applied: can && wanted };
  }

  // ------------------------------------------------------------------ screens
  function header() {
    return '<div class="top staff"><img src="' + LOGO + '" alt="" style="flex:none;width:40px;height:40px;border-radius:50%;background:#fff">' +
      '<span class="brand-name">CLEAN DOG</span><span class="brand-tag">Staff</span><span class="grow"></span>' +
      (S.token ? '<button class="top-btn underline" data-act="logout">' + esc(S.staffName) + ' · Esci</button>' : '') + '</div>';
  }
  function errorNote() { return S.error ? '<p class="note orange small" role="alert">' + esc(S.error) + '</p>' : ''; }

  function device() {
    return '<div class="screen loose"><div><h1>Attiva questo dispositivo</h1>' +
      '<p class="sub">Solo la prima volta: inserisci il codice dispositivo del negozio. Poi basta il PIN.</p></div>' +
      '<div class="field"><label for="d-code">Codice dispositivo</label><input id="d-code" class="tall" type="text" data-model="deviceInput" value="' + esc(S.deviceInput) +
      '" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false"></div>' + errorNote() +
      '<button class="btn primary big" data-act="activate"' + (S.busy ? ' disabled' : '') + '>Attiva</button></div>';
  }

  function pin() {
    var dots = '', keys = '';
    for (var i = 0; i < 4; i++) dots += '<span' + (i < S.pin.length ? ' class="on"' : '') + '></span>';
    for (var k = 1; k <= 9; k++) keys += '<button data-key="' + k + '">' + k + '</button>';
    return '<div class="screen pin"><div class="center"><h1>Accesso staff</h1><p class="sub">Inserisci il tuo PIN per iniziare il turno.</p></div>' +
      '<div class="dots" role="img" aria-label="' + S.pin.length + ' cifre su 4 inserite">' + dots + '</div>' +
      (S.error ? '<p class="note orange small" role="alert">' + esc(S.error) + '</p>' : '') +
      '<div class="keys">' + keys + '<span></span><button data-key="0">0</button><button class="del" data-key="del" aria-label="Cancella">⌫</button></div>' +
      '<p class="muted small center">Ogni operazione resta registrata con il nome di chi l\'ha fatta.</p></div>';
  }

  function opText(o) {
    var parts = [];
    if (o.coins) parts.push('+' + paws(o.coins));
    if (o.free_wash) parts.push('lavaggio gratis');
    if (Number(o.points)) parts.push('+' + num(o.points) + ' punti');
    if (o.voucher) parts.push('buono');
    return timeOrDate(o.at) + ' · ' + (parts.join(', ') || 'nessun movimento');
  }

  function scan() {
    var recent;
    if (!S.recent) recent = '<p class="muted small" style="padding:10px 0">Carico…</p>';
    else if (!S.recent.length) recent = '<p class="muted small" style="padding:10px 0">Ancora nessuna operazione.</p>';
    else recent = S.recent.map(function (o) {
      var btn = o.undone ? '<button class="btn done" disabled>Annullata</button>'
        : o.can_undo ? '<button class="btn" data-undo="' + o.id + '"' + (S.busy ? ' disabled' : '') + '>Annulla</button>' : '';
      return '<div class="op"><span class="col"><span class="bold">' + esc(o.member_name + (o.dog_name ? ' e ' + o.dog_name : '')) + '</span>' +
        '<span class="muted tiny">' + esc(opText(o)) + '</span></span>' + btn + '</div>';
    }).join('');
    return '<div class="screen loose"><div><h1>Scansiona la tessera</h1><p class="sub">Chiedi al socio di aprire la tessera nell\'app.</p></div>' +
      '<div class="scanner"><video id="cam" playsinline muted' + (S.scanning ? '' : ' hidden') + '></video>' +
      '<span class="corner c1"></span><span class="corner c2"></span><span class="corner c3"></span><span class="corner c4"></span>' +
      (S.scanning ? '' : '<div class="over"><span>Inquadra il codice QR del socio</span>' +
        '<button class="btn cta" data-act="start-scan">Apri la fotocamera</button></div>') + '</div>' +
      errorNote() +
      '<div class="card" style="gap:8px"><label for="s-phone" class="heavy">Senza telefono? Cerca per cellulare</label>' +
      '<div style="display:flex;gap:8px"><input id="s-phone" class="input" type="tel" data-model="phone" value="' + esc(S.phone) + '" placeholder="333 000 0000" style="flex:1;min-width:0">' +
      '<button class="btn primary" style="flex:none;padding:0 18px" data-act="search"' + (S.busy ? ' disabled' : '') + '>Cerca</button></div></div>' +
      '<div class="card" style="padding:12px 14px 4px;gap:0"><span class="heavy">Ultime operazioni</span>' + recent + '</div></div>';
  }

  function customer() {
    var m = S.member, v = voucherInfo();
    var need = m.paws.needed, count = Math.min(m.paws.count, need);
    var free = m.free_washes[0];
    var sizeText = m.dog.size ? m.dog.name + ': taglia ' + SIZES[m.dog.size].toLowerCase() + ', ' + euro(m.dog.wash_price) : 'Scegli la taglia di ' + m.dog.name;
    var pawText = (S.coins ? '+' + paws(S.coins) : 'Nessun gettone') + ' · ' + sizeText;
    var amount = euro(m.voucher.amount);
    var sizes = Object.keys(SIZES).map(function (k) {
      return '<button data-size="' + k + '" aria-pressed="' + (m.dog.size === k) + '">' + SIZES[k] + '</button>';
    }).join('');
    return '<div class="screen" style="gap:10px"><button class="link plain" style="align-self:flex-start" data-act="new-scan">‹ Nuova scansione</button>' +
      (S.undone ? '<p class="note aqua small">Operazione annullata: zampe e punti sono tornati come prima. Correggi e conferma di nuovo.</p>' : '') +
      '<div class="blue-card" style="padding:14px 16px;gap:10px"><div class="row" style="align-items:flex-start;gap:8px">' +
      '<div class="col"><span class="fredoka" style="font-weight:600;font-size:20px;line-height:1.2">' + esc(m.member.name + ' e ' + m.dog.name) + '</span>' +
      '<span class="soft">Socio n. ' + esc(m.member.member_no) + '</span></div><span class="chip orange">' + LEVELS[m.member.level] + '</span></div>' +
      '<span class="heavy" style="font-size:16px">' + count + ' di ' + need + ' zampe · ' + num(m.points.balance) + ' punti</span></div>' +
      (free ? '<p class="note orange small">Da dire al socio: ha un lavaggio gratis da usare entro il ' + esc(dateLong(free.expires_at)) + '.</p>' : '') +
      '<div class="card" style="padding:12px 14px;gap:8px"><span class="heavy">Taglia di ' + esc(m.dog.name) + '</span>' +
      '<div class="seg" style="grid-template-columns:repeat(3,minmax(0,1fr))">' + sizes + '</div></div>' +
      '<div class="card" style="padding:12px 14px"><div class="row"><div class="col"><span class="heavy">Gettoni lavaggio</span><span class="muted small">' + esc(pawText) + '</span></div>' +
      '<div class="row" style="flex:none;gap:10px"><button class="step-btn less" data-coins="-1" aria-label="Un gettone in meno">−</button>' +
      '<span class="count">' + S.coins + '</span><button class="step-btn more" data-coins="1" aria-label="Un gettone in più">+</button></div></div></div>' +
      (free ? '<div class="card" style="padding:12px 14px"><div class="row"><div class="col"><span class="heavy">Lavaggio gratis</span><span class="muted small">' +
        (S.useFree ? 'Usato oggi: non carica zampe' : 'Disponibile fino al ' + esc(dateLong(free.expires_at))) + '</span></div>' +
        '<button class="btn fixed ' + (S.useFree ? 'soft' : 'primary') + '" data-act="toggle-free">' + (S.useFree ? 'Togli' : 'Usa') + '</button></div></div>' : '') +
      '<div class="card" style="padding:12px 14px"><div class="row"><div class="col"><label for="s-spend" class="heavy">Spesa in boutique (€)</label>' +
      '<span class="muted small" id="pts-text"></span></div>' +
      '<input id="s-spend" class="spend" type="text" inputmode="decimal" data-model="spend" value="' + esc(S.spend) + '" placeholder="0"></div></div>' +
      '<div class="card" style="padding:12px 14px"><div class="row"><div class="col"><span class="heavy">Buono da ' + amount + (m.voucher.pending ? ' richiesto dal socio' : '') + '</span>' +
      '<span class="muted small" id="v-text"></span></div>' +
      '<button class="btn fixed" id="v-btn" data-act="toggle-voucher"></button></div></div>' +
      errorNote() +
      '<button class="btn cta big" id="confirm-btn" data-act="confirm">Conferma</button></div>';
  }

  // Points, voucher and the Confirm button follow the amount while it is typed (no full redraw: the field keeps focus).
  function syncPurchase() {
    var m = S.member, pts = document.getElementById('pts-text');
    if (!m || !pts) return;
    var v = voucherInfo(), total = spendValue();
    var vb = document.getElementById('v-btn');
    var rateText = (Number(m.points.rate) === 1 ? '1 punto' : num(m.points.rate) + ' punti') + ' per €1';
    pts.textContent = '+' + num(Math.floor(total * Number(m.points.rate))) + ' punti · livello ' + LEVELS[m.member.level] + ': ' + rateText;
    document.getElementById('v-text').textContent = v.applied ? 'Applicato: scala ' + euro2(m.voucher.amount) + ' in cassa'
      : !v.hasPoints ? 'Servono ' + m.voucher.points_cost + ' punti: ne ha ' + num(m.points.balance)
      : !v.enough ? 'Serve una spesa di almeno ' + euro(m.voucher.min_spend) : 'Non applicato';
    vb.className = 'btn fixed ' + (!v.can ? 'off' : v.applied ? 'soft' : 'primary');
    vb.disabled = !v.can;
    vb.textContent = v.applied ? 'Togli' : 'Applica';
    document.getElementById('confirm-btn').disabled = S.busy || (!S.coins && !total && !S.useFree);
  }

  function done() {
    var r = S.result, m = r.state;
    var rows = [];
    if (r.coins) rows.push(['Zampe', '+' + r.coins + ' · ora ' + Math.min(m.paws.count, m.paws.needed) + ' di ' + m.paws.needed]);
    if (Number(r.boutique_total)) rows.push(['Punti', '+' + num(r.points_added) + ' · ora ' + num(m.points.balance)]);
    if (r.voucher_applied) rows.push(['Buono da ' + euro(r.voucher_amount), 'Applicato · −' + r.voucher_points + ' punti']);
    if (r.free_wash_used) rows.push(['Lavaggio gratis', 'Usato']);
    if (r.free_washes_unlocked) rows.push(['Lavaggio gratis', 'Sbloccato · vale ' + num(m.rules.free_wash_valid_months) + ' mesi']);
    return '<div class="screen loose"><div class="done-head"><div class="done-mark"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg></div>' +
      '<h1>Fatto</h1><span class="muted">' + esc(m.member.name + ' e ' + m.dog.name) + ' · ' + LEVELS[m.member.level] + '</span></div>' +
      '<div class="card list">' + rows.map(function (x) {
        return '<div class="item short"><span class="bold">' + esc(x[0]) + '</span><span class="value">' + esc(x[1]) + '</span></div>';
      }).join('') + '</div>' +
      (r.voucher_applied ? '<p class="note orange heavy">Ricorda di scalare ' + euro2(r.voucher_amount) + ' in cassa.</p>' : '') +
      '<p class="muted center">Il socio vede subito l\'aggiornamento nella sua app.</p>' + errorNote() +
      '<button class="btn primary big" data-act="new-scan">Nuova scansione</button>' +
      '<button class="btn outline mid" data-act="undo-last"' + (S.busy ? ' disabled' : '') + '>Ho sbagliato: annulla questa operazione</button></div>';
  }

  var SCREENS = { device: device, pin: pin, scan: scan, customer: customer, done: done };

  function render() {
    var keepCam = S.step === 'scan' && S.scanning && document.getElementById('cam');
    var stream = keepCam ? keepCam.srcObject : null;
    root.innerHTML = header() + '<div class="page">' + SCREENS[S.step]() + '</div>';
    if (stream) { var v = document.getElementById('cam'); v.srcObject = stream; v.play().catch(function () {}); }
    if (S.step === 'customer') syncPurchase();
  }

  // ------------------------------------------------------------------ scanning
  var camStream = null, scanTimer = null;
  function stopScan() {
    if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
    if (camStream) { camStream.getTracks().forEach(function (t) { t.stop(); }); camStream = null; }
    S.scanning = false;
  }
  async function startScan() {
    S.error = '';
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch (e) {
      S.error = 'Non riesco ad aprire la fotocamera: consenti l\'accesso oppure cerca il socio per cellulare.';
      return render();
    }
    S.scanning = true;
    render();
    var video = document.getElementById('cam');
    video.srcObject = camStream;
    video.play().catch(function () {});
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    scanTimer = setInterval(function () {
      var v = document.getElementById('cam');
      if (!v || S.busy || v.readyState < 2 || !v.videoWidth) return;
      var scale = Math.min(1, 640 / v.videoWidth);
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      var hit = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      if (hit && hit.data) { stopScan(); openMember({ p_qr: hit.data, p_phone: '' }, 'Questo QR non è una tessera del Club.'); }
    }, 180);
  }

  // ------------------------------------------------------------------ actions
  function resetVisit() { S.coins = 0; S.spend = ''; S.apply = null; S.useFree = false; S.undone = false; S.result = null; }
  function loadRecent() {
    staffRpc('staff_recent').then(function (r) { S.recent = r || []; if (S.step === 'scan') render(); })
      .catch(function (e) { if (e.message === 'SESSION_EXPIRED') { endShift(ERR.SESSION_EXPIRED); render(); } });
  }
  function goScan() { stopScan(); resetVisit(); S.member = null; S.step = 'scan'; S.error = ''; S.recent = null; render(); loadRecent(); window.scrollTo(0, 0); }
  function openMember(args, notFound) {
    run(async function () {
      var m = await staffRpc('staff_find_member', args);
      if (!m) { S.error = notFound; return; }
      resetVisit(); S.member = m; S.phone = ''; S.step = 'customer';
      window.scrollTo(0, 0);
    });
  }

  var ACTIONS = {
    activate: function () {
      var code = S.deviceInput.trim().toUpperCase();
      if (!code) return;
      run(async function () {
        var ok = await rpc('staff_check_device', { p_device_code: code });
        if (!ok) { S.error = 'Codice dispositivo non corretto.'; return; }
        S.device = code; localStorage.setItem('cd_staff_device', code); S.deviceInput = ''; S.step = 'pin';
      });
    },
    logout: function () {
      var token = S.token;
      endShift('');
      render();
      rpc('staff_logout', { p_token: token }).catch(function () {});
    },
    'start-scan': startScan,
    search: function () {
      if (S.phone.replace(/\D/g, '').length < 5) { S.error = 'Scrivi il numero di cellulare del socio.'; return render(); }
      openMember({ p_qr: '', p_phone: S.phone }, 'Nessun socio con questo numero.');
    },
    'new-scan': goScan,
    'toggle-free': function () { S.useFree = !S.useFree; render(); },
    'toggle-voucher': function () { var v = voucherInfo(); if (v.can) { S.apply = !v.applied; render(); } },
    confirm: function () {
      var v = voucherInfo();
      run(async function () {
        S.result = await staffRpc('staff_confirm', {
          p_member: S.member.member.id, p_coins: S.coins, p_total: spendValue(), p_apply_voucher: v.applied, p_use_free_wash: S.useFree
        });
        S.member = S.result.state; S.undone = false; S.step = 'done';
        window.scrollTo(0, 0);
      });
    },
    'undo-last': function () {
      run(async function () {
        S.member = await staffRpc('staff_undo', { p_operation: S.result.operation_id });
        S.result = null; S.undone = true; S.step = 'customer';
        if (!S.member.free_washes.length) S.useFree = false;
        window.scrollTo(0, 0);
      });
    }
  };

  function pressKey(k) {
    if (S.busy) return;
    S.error = '';
    if (k === 'del') { S.pin = S.pin.slice(0, -1); return render(); }
    S.pin = (S.pin + k).slice(0, 4);
    if (S.pin.length < 4) return render();
    var entered = S.pin;
    run(async function () {
      var r = await rpc('staff_login', { p_device_code: S.device, p_pin: entered });
      S.pin = '';
      if (!r.ok) {
        if (r.error === 'BAD_DEVICE') { S.device = ''; localStorage.removeItem('cd_staff_device'); S.step = 'device'; }
        S.error = ERR[r.error] || errText({});
        return;
      }
      S.token = r.token; S.staffName = r.staff_name;
      localStorage.setItem('cd_staff_token', r.token); localStorage.setItem('cd_staff_name', r.staff_name);
      S.step = 'scan'; S.recent = null;
      loadRecent();
    });
  }

  root.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act],[data-key],[data-coins],[data-size],[data-undo]');
    if (!el || el.disabled) return;
    var d = el.dataset;
    if (d.act) ACTIONS[d.act]();
    else if (d.key) pressKey(d.key);
    else if (d.coins) {
      S.coins = Math.max(0, Math.min(Number(S.member.rules.max_coins), S.coins + Number(d.coins)));
      S.error = '';
      render();
    } else if (d.size) {
      run(async function () { S.member = await staffRpc('staff_set_dog_size', { p_member: S.member.member.id, p_size: d.size }); });
    } else if (d.undo) {
      run(async function () {
        await staffRpc('staff_undo', { p_operation: d.undo });
        S.recent = await staffRpc('staff_recent');
      });
    }
  });
  root.addEventListener('input', function (ev) {
    var el = ev.target;
    if (el.dataset.model) S[el.dataset.model] = el.value;
    if (el.id === 's-spend') syncPurchase();
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.target.tagName === 'INPUT' && ev.key === 'Enter') {
      ev.preventDefault();
      if (S.step === 'device') ACTIONS.activate();
      else if (S.step === 'scan') ACTIONS.search();
      else ev.target.blur();
      return;
    }
    if (S.step === 'pin' && ev.target.tagName !== 'INPUT') {
      if (/^\d$/.test(ev.key)) pressKey(ev.key);
      else if (ev.key === 'Backspace') pressKey('del');
    }
  });
  window.addEventListener('pagehide', stopScan);

  render();
  if (S.step === 'scan') loadRecent();
})();
