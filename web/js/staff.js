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
    isOwner: localStorage.getItem('cd_staff_owner') === '1',
    rules: null, rulesEdit: {}, infoEdit: null, rulesSaved: false,   // owner only
    offers: null, offerForm: null, offerSaved: false,
    step: 'pin',
    pin: '',
    deviceInput: '',
    phone: '',
    member: null,      // member state from the database
    coins: 0, spend: '', apply: null, useFree: false,
    pkgSel: null, pkgOn: false, pkgWash: 0,   // wash package: type picked, activate now, washes used now
    agView: 'day', week: null, weekFrom: null,   // bookings: one day or the whole week
    agenda: null, agDate: null, half: new Date().getHours() < 14 ? 'am' : 'pm', blockAt: '',
    orders: null, ordersOpen: 0,
    cat: { info: null, rows: null, preview: null, fileName: '', fileError: '', working: '', photoMsg: '', photoBusy: false, published: null, list: null, listOpen: false, listCat: 'all' },
    installEvt: null, installOpen: false, installed: false,   // Home screen: Android prompt, steps shown, already an app
    push: 'none',   // phone notifications on this device: off, on, blocked, ios (needs the Home Screen first), none
    members: null, membersSeen: localStorage.getItem('cd_staff_members_seen') || null, membersNew: 0, memberLast: '', memQuery: '', memNewSince: null,
    pulseSince: null, alert: null,            // newest booking made from the customer app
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
    MEMBER_NOT_FOUND: 'Socio non trovato.',
    BAD_PACKAGE: 'Questo pacchetto non è disponibile.',
    PACKAGE_ACTIVE: 'Il socio ha già un pacchetto attivo.',
    NO_PACKAGE: 'Il socio non ha un pacchetto attivo.',
    PACKAGE_NOT_ENOUGH: 'Nel pacchetto non restano abbastanza lavaggi.',
    SLOT_TAKEN: 'Questo orario è già occupato.',
    SLOT_CLOSED: 'In questo orario il negozio è chiuso.',
    BOOKING_NOT_FOUND: 'Orario non trovato: aggiorno la lista.',
    BAD_REASON: 'Scegli il motivo del blocco.',
    ORDER_NOT_FOUND: 'Ordine non trovato: aggiorno la lista.',
    ORDER_NOT_OPEN: 'Questo ordine è già chiuso: aggiorno la lista.',
    NO_PRODUCTS: 'Nel file non c\'è nessuna riga valida: correggi gli errori e ricarica il file.',
    FILE_TOO_LONG: 'Il file ha troppe righe: al massimo 5000 prodotti.',
    BAD_FILE: 'Non riesco a leggere il file.',
    OFFER_TITLE: 'Scrivi un titolo per l\'offerta (da 3 a 80 lettere).',
    OFFER_DATES: 'Controlla le date: la fine non può venire prima dell\'inizio.',
    OWNER_ONLY: 'Solo il titolare può aprire le regole.',
    PUSH_FAILED: 'Non riesco ad attivare le notifiche su questo dispositivo. Riprova tra poco.',
    BAD_RULE: 'Un valore non va bene: controlla i numeri (Ambassador deve restare sopra Club).'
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
  function dateFull(iso) { return new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }); }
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
    localStorage.removeItem('cd_staff_token'); localStorage.removeItem('cd_staff_name'); localStorage.removeItem('cd_staff_owner');
    S.isOwner = false; S.rules = null; S.rulesEdit = {}; S.infoEdit = null;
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

  // Open boutique orders of the member on screen: staff hand them over and type the spend as usual.
  function orderNotes() {
    return (S.member.orders || []).filter(function (o) { return o.status === 'sent' || o.status === 'ready'; }).map(function (o) {
      var items = o.items.map(function (i) { return i.qty + ' × ' + i.name; }).join(', ');
      return '<div class="note aqua small" style="display:flex;flex-direction:column;gap:8px"><span>' +
        esc('Ordine n. ' + o.no + (o.status === 'ready' ? ' pronto da ritirare' : ' ancora da preparare') + ': ' + items + ' · totale ' + euro2(o.total)) + '</span>' +
        '<button class="btn primary" data-act="order-collected" data-id="' + o.id + '" data-total="' + o.total + '"' + (S.busy ? ' disabled' : '') + '>Ritirato: metti ' + euro2(o.total) + ' nella spesa</button></div>';
    }).join('');
  }

  // What the package card can do: use a wash from the active package, or activate a new one.
  function pkgInfo() {
    var m = S.member, pk = m.package || { types: [] };
    var active = pk.active, req = pk.request;
    var sel = pk.types.filter(function (t) { return t.type === (S.pkgSel || (req && req.type)); })[0] || pk.types[0] || null;
    return { active: active, req: req, types: pk.types, sel: sel, activating: !active && S.pkgOn && !!sel && sel.price != null };
  }
  function leftText(a) {
    if (!a) return 'pacchetto finito';
    if (a.washes_total == null) return 'illimitato fino al ' + dateFull(a.expires_at);
    return a.washes_left === 1 ? 'resta 1 lavaggio' : 'restano ' + a.washes_left + ' lavaggi';
  }
  function packageCard() {
    var m = S.member, p = pkgInfo();
    if (!p.types.length && !p.active) return '';
    var body;
    if (p.active) {
      var none = p.active.washes_total != null && p.active.washes_left < 1;
      body = '<div class="row"><span class="muted small">' + esc(p.active.name + ' attivo · ' + leftText(p.active)) +
        (S.pkgWash ? ' · 1 usato oggi, non carica zampe' : '') + '</span>' +
        '<button class="btn fixed ' + (S.pkgWash ? 'soft' : 'primary') + '" data-act="toggle-pkg-wash"' + (none ? ' disabled' : '') + '>' +
        (S.pkgWash ? 'Togli' : 'Usa 1 lavaggio') + '</button></div>';
    } else {
      var types = p.types.map(function (t) {
        return '<button data-pkg="' + esc(t.type) + '" aria-pressed="' + (p.sel && p.sel.type === t.type) + '">' + esc(t.name) + '</button>';
      }).join('');
      var noSize = !p.sel || p.sel.price == null;
      var text = noSize ? 'Scegli prima la taglia di ' + m.dog.name
        : p.activating ? p.sel.name + ' si attiva con questa operazione: incassa ' + euro(p.sel.price)
        : p.req && p.req.type === p.sel.type ? p.sel.name + ' richiesto dal socio: incassa ' + euro(p.sel.price) + ' e attiva'
        : 'Incassa ' + euro(p.sel.price) + ' e attiva ' + p.sel.name;
      body = '<div class="seg" style="grid-template-columns:repeat(' + Math.max(1, p.types.length) + ',minmax(0,1fr))">' + types + '</div>' +
        '<div class="row"><span class="muted small">' + esc(text) + '</span>' +
        '<button class="btn fixed ' + (p.activating ? 'soft' : 'primary') + '" data-act="toggle-pkg"' + (noSize ? ' disabled' : '') + '>' +
        (p.activating ? 'Togli' : 'Attiva') + '</button></div>' +
        (p.activating ? '<div class="row"><span class="muted small">' + (S.pkgWash ? '1 lavaggio usato oggi dal pacchetto' : 'Lava già oggi? Usa il primo lavaggio') + '</span>' +
          '<button class="btn fixed ' + (S.pkgWash ? 'soft' : 'primary') + '" data-act="toggle-pkg-wash">' + (S.pkgWash ? 'Togli' : 'Usa 1 lavaggio') + '</button></div>' : '');
    }
    return '<div class="card" style="padding:12px 14px;gap:8px"><span class="heavy">Pacchetto lavaggi</span>' + body + '</div>';
  }

  // ------------------------------------------------------------------ screens
  function header() {
    return '<div class="top staff' + (S.token ? ' in' : '') + '"><img src="' + LOGO + '" alt="" style="flex:none;width:40px;height:40px;border-radius:50%;background:#fff">' +
      '<span class="brand-name">CLEAN DOG</span><span class="brand-tag">Staff</span><span class="grow"></span>' +
      (S.token ? '<a class="top-btn underline" href="messaggi.html" style="display:inline-flex;align-items:center;white-space:nowrap">Messaggi</a><a class="top-btn underline" href="dashboard.html" style="display:inline-flex;align-items:center;white-space:nowrap">Cruscotto</a><button class="top-btn underline" data-act="logout">' + esc(S.staffName) + ' · Esci</button>' : '') + '</div>';
  }
  function errorNote() { return S.error ? '<p class="note orange small" role="alert">' + esc(S.error) + '</p>' : ''; }

  // ------------------------------------------------------------------ the staff app on the phone's Home screen
  function isStandalone() {
    return S.installed || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  }
  function isIos() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function installCard() {
    if (isStandalone()) return '';
    var ios = isIos(), body;
    var steps = (ios ? ['Apri questa pagina in Safari', 'Tocca il pulsante Condividi', 'Scegli «Aggiungi alla schermata Home»', 'Apri Clean Dog Staff dalla nuova icona']
      : ['Tocca il menu ⋮ del browser (Chrome)', 'Scegli «Installa app» o «Aggiungi a schermata Home»', 'Apri Clean Dog Staff dalla nuova icona']).map(function (t, n) {
      return '<div class="step"><span class="n">' + (n + 1) + '</span><span class="tx">' + esc(t) + '</span></div>';
    }).join('');
    if (S.installEvt) body = '<button class="btn primary mid" data-act="install-now">Installa l\'app</button>';
    else if (S.installOpen) body = '<div class="steps col">' + steps + '</div>';
    else body = '<button class="btn soft mid" data-act="install-how">Come si fa</button>';
    return '<div class="card" style="padding:12px 14px;gap:8px"><div class="row" style="gap:12px"><img src="../img/staff-icon-192.png" alt="" style="flex:none;width:44px;height:44px;border-radius:11px">' +
      '<div class="col" style="gap:2px;min-width:0"><span class="heavy">Metti l\'app sul telefono</span>' +
      '<span class="muted small">Clean Dog Staff sulla schermata Home: si apre in un tocco, come un\'app.</span></div></div>' + body + '</div>';
  }

  function device() {
    return '<div class="screen loose"><div><h1>Attiva questo dispositivo</h1>' +
      '<p class="sub">Solo la prima volta: inserisci il codice dispositivo del negozio. Poi basta il PIN.</p></div>' +
      '<div class="field"><label for="d-code">Codice dispositivo</label><input id="d-code" class="tall" type="text" data-model="deviceInput" value="' + esc(S.deviceInput) +
      '" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false"></div>' + errorNote() +
      '<button class="btn primary big" data-act="activate"' + (S.busy ? ' disabled' : '') + '>Attiva</button>' + installCard() + '</div>';
  }

  function pin() {
    var dots = '', keys = '';
    for (var i = 0; i < 4; i++) dots += '<span' + (i < S.pin.length ? ' class="on"' : '') + '></span>';
    for (var k = 1; k <= 9; k++) keys += '<button data-key="' + k + '">' + k + '</button>';
    return '<div class="screen pin"><div class="center"><h1>Accesso staff</h1><p class="sub">Inserisci il tuo PIN per iniziare il turno.</p></div>' +
      '<div class="dots" role="img" aria-label="' + S.pin.length + ' cifre su 4 inserite">' + dots + '</div>' +
      (S.error ? '<p class="note orange small" role="alert">' + esc(S.error) + '</p>' : '') +
      '<div class="keys">' + keys + '<span></span><button data-key="0">0</button><button class="del" data-key="del" aria-label="Cancella">⌫</button></div>' +
      '<p class="muted small center">Ogni operazione resta registrata con il nome di chi l\'ha fatta.</p>' + installCard() + '</div>';
  }

  function opText(o) {
    var parts = [];
    if (o.coins) parts.push('+' + paws(o.coins));
    if (o.free_wash) parts.push('lavaggio gratis');
    if (Number(o.points)) parts.push('+' + num(o.points) + ' punti');
    if (o.voucher) parts.push('buono');
    if (o.package_activated) parts.push('pacchetto attivato');
    if (o.package_washes) parts.push(o.package_washes === 1 ? '1 lavaggio dal pacchetto' : o.package_washes + ' lavaggi dal pacchetto');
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
    return '<div class="screen loose">' + alertNote() + memberNote() + '<div><h1>Scansiona la tessera</h1><p class="sub">Chiedi al socio di aprire la tessera nell\'app.</p></div>' +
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

  // Level: staff see the percentage towards the next level and get a line to say when the member is close.
  function dateYear(iso) { return new Date(iso + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }); }
  function levelSoft() {
    var lv = S.member.level;
    if (!lv) return '';
    return '<span class="soft">' + (lv.next ? lv.pct + '% verso ' + LEVELS[lv.next] : 'Livello più alto') +
      (lv.ends_on ? ' · ' + LEVELS[lv.level] + ' fino al ' + esc(dateYear(lv.ends_on)) : '') + '</span>';
  }
  function levelLine() {
    var lv = S.member.level;
    if (!lv) return '';
    if (lv.next && lv.pct >= 75) {
      var r = Number(lv.next_rate);
      return '<p class="note orange small">Da dire al socio: è al ' + lv.pct + '% verso ' + LEVELS[lv.next] + ', ancora poco e sale di livello' +
        (r ? ' (' + num(r) + (r === 1 ? ' punto' : ' punti') + ' per €1 in boutique)' : '') + '.</p>';
    }
    if (lv.ending_soon && lv.ends_on) {
      return '<p class="note orange small">Da dire al socio: il livello ' + LEVELS[lv.level] + ' vale fino al ' + esc(dateYear(lv.ends_on)) +
        (lv.keep_pct != null ? '; per confermarlo è al ' + lv.keep_pct + '%' : '') + '.</p>';
    }
    return '';
  }
  function friendLine() {
    var m = S.member, w = m.friends && m.friends.welcome;
    if (!w) return '';
    return '<p class="note aqua small">Invitato da un amico: il primo gettone è scontato del ' + num(w.discount_pct) + '%' +
      (w.price != null ? ' (incassa ' + euro2(w.price) + ' invece di ' + euro2(m.dog.wash_price) + ')' : '') + '.</p>';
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
    return '<div class="screen" style="gap:10px"><button class="link plain" style="align-self:flex-start" data-act="' + (S.fromMembers ? 'tab-members' : 'new-scan') + '">' + (S.fromMembers ? '‹ Clienti' : '‹ Nuova scansione') + '</button>' +
      (S.undone ? '<p class="note aqua small">Operazione annullata: zampe e punti sono tornati come prima. Correggi e conferma di nuovo.</p>' : '') +
      '<div class="blue-card" style="padding:14px 16px;gap:10px"><div class="row" style="align-items:flex-start;gap:8px">' +
      '<div class="col"><span class="fredoka" style="font-weight:600;font-size:20px;line-height:1.2">' + esc(m.member.name + ' e ' + m.dog.name) + '</span>' +
      '<span class="soft">Socio n. ' + esc(m.member.member_no) + '</span></div><span class="chip orange">' + LEVELS[m.member.level] + '</span></div>' +
      '<span class="heavy" style="font-size:16px">' + count + ' di ' + need + ' zampe · ' + num(m.points.balance) + ' punti</span>' + levelSoft() + '</div>' +
      (free ? '<p class="note orange small">Da dire al socio: ha un lavaggio gratis da usare entro il ' + esc(dateLong(free.expires_at)) + '.</p>' : '') +
      levelLine() + friendLine() + orderNotes() +
      '<div class="card" style="padding:12px 14px;gap:8px"><span class="heavy">Taglia di ' + esc(m.dog.name) + '</span>' +
      '<div class="seg" style="grid-template-columns:repeat(3,minmax(0,1fr))">' + sizes + '</div></div>' +
      '<div class="card" style="padding:12px 14px"><div class="row"><div class="col"><span class="heavy">Gettoni lavaggio</span><span class="muted small">' + esc(pawText) + '</span></div>' +
      '<div class="row" style="flex:none;gap:10px"><button class="step-btn less" data-coins="-1" aria-label="Un gettone in meno">−</button>' +
      '<span class="count">' + S.coins + '</span><button class="step-btn more" data-coins="1" aria-label="Un gettone in più">+</button></div></div></div>' +
      (free ? '<div class="card" style="padding:12px 14px"><div class="row"><div class="col"><span class="heavy">Lavaggio gratis</span><span class="muted small">' +
        (S.useFree ? 'Usato oggi: non carica zampe' : 'Disponibile fino al ' + esc(dateLong(free.expires_at))) + '</span></div>' +
        '<button class="btn fixed ' + (S.useFree ? 'soft' : 'primary') + '" data-act="toggle-free">' + (S.useFree ? 'Togli' : 'Usa') + '</button></div></div>' : '') +
      packageCard() +
      '<div class="card" style="padding:12px 14px"><div class="row"><div class="col"><label for="s-spend" class="heavy">Spesa in boutique (€)</label>' +
      '<span class="muted small" id="pts-text"></span></div>' +
      '<input id="s-spend" class="spend" type="text" inputmode="decimal" data-model="spend" value="' + esc(S.spend) + '" placeholder="0"></div></div>' +
      '<div id="pkg-warn" style="display:none"></div>' +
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
    document.getElementById('confirm-btn').disabled = S.busy || (!S.coins && !total && !S.useFree && !pkgInfo().activating && !S.pkgWash);
    // The package is counted by itself: its price must not be typed as boutique spend (it would give points and a boutique purchase).
    var pw = document.getElementById('pkg-warn'), pi = pkgInfo();
    if (pw) {
      var same = pi.activating && total > 0 && Math.abs(total - Number(pi.sel.price)) < 0.005;
      pw.style.display = pi.activating ? '' : 'none';
      if (pi.activating) pw.innerHTML = same
        ? '<div class="note orange small" role="alert"><span>Hai scritto il prezzo del pacchetto come spesa in boutique? Il pacchetto \u00e8 gi\u00e0 contato da solo. Lascia la spesa vuota se oggi non compra prodotti.</span>' +
          '<button class="btn soft small" style="margin-top:8px" data-act="clear-spend">Togli la spesa</button></div>'
        : '<p class="note aqua small">Il pacchetto ' + esc(pi.sel.name) + ' (' + euro(pi.sel.price) + ') \u00e8 gi\u00e0 contato da solo: non scriverlo nella spesa in boutique. L\u00ec vanno solo i prodotti comprati oggi.</p>';
    }
  }

  function done() {
    var r = S.result, m = r.state;
    var rows = [];
    if (r.coins) rows.push(['Zampe', '+' + r.coins + ' · ora ' + Math.min(m.paws.count, m.paws.needed) + ' di ' + m.paws.needed]);
    if (Number(r.boutique_total)) rows.push(['Punti', '+' + num(r.points_added) + ' · ora ' + num(m.points.balance)]);
    if (r.voucher_applied) rows.push(['Buono da ' + euro(r.voucher_amount), 'Applicato · −' + r.voucher_points + ' punti']);
    if (r.free_wash_used) rows.push(['Lavaggio gratis', 'Usato']);
    if (r.free_washes_unlocked) rows.push(['Lavaggio gratis', 'Sbloccato · vale ' + num(m.rules.free_wash_valid_months) + ' mesi']);
    var act = m.package && m.package.active;
    if (r.package_activated) rows.push(['Pacchetto ' + r.package_activated, 'Attivato · ' + leftText(act)]);
    else if (r.package_washes) rows.push(['Pacchetto' + (act ? ' ' + act.name : ''), (r.package_washes === 1 ? 'Usato 1 lavaggio' : 'Usati ' + r.package_washes + ' lavaggi') + ' · ' + leftText(act)]);
    if (Number(r.friend_discount)) rows.push(['Codice amico', 'Primo lavaggio · −' + euro2(r.friend_discount)]);
    var levelUp = r.level_after && r.level_before && r.level_after !== r.level_before;
    if (levelUp) rows.push(['Livello', 'Ora è ' + LEVELS[r.level_after]]);
    if (r.challenge_done) rows.push(['Sfida del mese', 'Completata']);
    if (r.slot_blocked) rows.push(['Agenda', 'Orario in corso bloccato']);
    if (r.booking_arrived) rows.push(['Agenda', 'Prenotazione segnata: arrivato']);
    return '<div class="screen loose"><div class="done-head"><div class="done-mark"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg></div>' +
      '<h1>Fatto</h1><span class="muted">' + esc(m.member.name + ' e ' + m.dog.name) + ' · ' + LEVELS[m.member.level] + '</span></div>' +
      '<div class="card list">' + rows.map(function (x) {
        return '<div class="item short"><span class="bold">' + esc(x[0]) + '</span><span class="value">' + esc(x[1]) + '</span></div>';
      }).join('') + '</div>' +
      (r.voucher_applied ? '<p class="note orange heavy">Ricorda di scalare ' + euro2(r.voucher_amount) + ' in cassa.</p>' : '') +
      (r.package_activated ? '<p class="note orange heavy">Ricorda di incassare ' + euro2(r.package_price) + ' per il pacchetto ' + esc(r.package_activated) + '.</p>' : '') +
      (Number(r.friend_discount) ? '<p class="note orange heavy">Codice amico: scala ' + euro2(r.friend_discount) + ' dal primo gettone.</p>' : '') +
      (levelUp ? '<p class="note aqua heavy">Da dire al socio: da oggi è ' + LEVELS[r.level_after] + '.</p>' : '') +
      '<p class="muted center">Il socio vede subito l\'aggiornamento nella sua app.</p>' + errorNote() +
      '<button class="btn primary big" data-act="new-scan">Nuova scansione</button>' +
      '<button class="btn outline mid" data-act="undo-last"' + (S.busy ? ' disabled' : '') + '>Ho sbagliato: annulla questa operazione</button></div>';
  }

  var REASONS = { walk_in: 'Senza prenotazione', phone: 'Prenotazione telefonica', closed: 'Chiuso', wash: 'Lavaggio in corso', extend: 'Tempo extra' };
  function localDate(iso) { return new Date(iso + 'T12:00:00'); }
  function dayText(iso) { return localDate(iso).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }); }
  function nextSlot(t) {
    var p = t.split(':'), min = Number(p[0]) * 60 + Number(p[1]) + 30;
    return ('0' + Math.floor(min / 60)).slice(-2) + ':' + ('0' + (min % 60)).slice(-2);
  }
  function alertNote() {
    var a = S.alert;
    if (!a) return '';
    var text = a.kind === 'order' ? (a.count > 1 ? a.count + ' nuovi ordini dall\'app. Ultimo: ' : 'Nuovo ordine dall\'app: ') + a.who + ' (n. ' + a.no + ')'
      : (a.count > 1 ? a.count + ' nuove prenotazioni dall\'app. Ultima: ' : 'Nuova prenotazione dall\'app: ') + a.who + ', ' + dayText(a.date) + ' alle ' + a.time;
    return '<button class="strip" data-act="see-alert"><span>' + esc(text) + '</span><span aria-hidden="true" class="chev">›</span></button>';
  }
  function isoAdd(iso, n) {
    var d = localDate(iso); d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function viewSwitch() {
    return '<div class="seg" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
      '<button data-act="ag-day" aria-pressed="' + (S.agView === 'day') + '">Giorno</button>' +
      '<button data-act="ag-week" aria-pressed="' + (S.agView === 'week') + '">Settimana</button></div>';
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function week() {
    var w = S.week;
    var range = '';
    if (w) {
      var a = localDate(w.from), b = localDate(isoAdd(w.from, 6));
      range = (w.this_week ? 'Questa settimana, dal ' : 'Dal ') + a.toLocaleDateString('it-IT', { day: 'numeric', month: a.getMonth() === b.getMonth() ? undefined : 'long' }) +
        ' al ' + b.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }) + '. ';
    }
    var title = '<div><h1>Prenotazioni</h1><p class="sub">' + esc(range) + 'Tocca un giorno per aprirlo e gestire gli orari.</p></div>';
    var nav = '<div class="grid2 tight"><button class="btn soft" data-act="week-prev"' + (!w || w.this_week ? ' disabled' : '') + '>‹ Settimana prima</button>' +
      '<button class="btn soft" data-act="week-next"' + (!w ? ' disabled' : '') + '>Settimana dopo ›</button></div>';
    if (!w) return '<div class="screen">' + alertNote() + title + viewSwitch() + nav + errorNote() + '<p class="loading">Carico…</p></div>';
    var total = 0;
    var days = w.days.map(function (d) {
      var booked = d.slots.filter(function (x) { return x.state === 'booked' || x.state === 'arrived'; });
      var blocked = d.slots.filter(function (x) { return x.state === 'blocked'; }).length;
      var free = d.slots.length - booked.length - blocked;
      var past = d.date < w.today;
      total += booked.length;
      var name = localDate(d.date).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
      name = name.charAt(0).toUpperCase() + name.slice(1);
      var sum = !d.slots.length ? 'Chiuso'
        : (booked.length ? plural(booked.length, 'prenotazione', 'prenotazioni') : 'Nessuna prenotazione') + ' · ' + plural(free, 'libero', 'liberi') + (blocked ? ' · ' + plural(blocked, 'bloccato', 'bloccati') : '');
      var rows = booked.map(function (x) {
        return '<span class="wk-row"><span class="ag-time">' + x.time + '</span><span class="wk-who">' + esc(x.who) + '</span>' +
          (x.state === 'arrived' ? '<span class="chip aqua">In vasca</span>' : x.package ? '<span class="chip warm">' + esc(x.package) + '</span>' : '') + '</span>';
      }).join('');
      return '<button class="card wk-day' + (past ? ' past' : '') + (d.is_today ? ' today' : '') + '" data-act="week-day" data-date="' + d.date + '"' + (past ? ' disabled' : '') + '>' +
        '<span class="wk-head"><span class="heavy wk-name">' + esc(name) + '</span>' + (d.is_today ? '<span class="chip blue">Oggi</span>' : '') +
        (past ? '' : '<span aria-hidden="true" class="chev">›</span>') + '</span>' +
        '<span class="muted small">' + esc(sum) + '</span>' + rows + '</button>';
    }).join('');
    return '<div class="screen">' + alertNote() + title + viewSwitch() + nav + errorNote() +
      '<p class="note aqua small">' + esc(total ? plural(total, 'prenotazione', 'prenotazioni') + ' in questa settimana.' : 'Nessuna prenotazione in questa settimana.') + '</p>' + days + '</div>';
  }
  function agenda() {
    if (S.agView === 'week') return week();
    var a = S.agenda;
    var title = '<div><h1>Prenotazioni</h1><p class="sub">' + (a ? esc((a.is_today ? 'Oggi, ' : '') + dayText(a.date)) + '. ' : '') +
      'Un orario bloccato sparisce subito dall\'app dei soci.</p></div>';
    var nav = '<div class="grid2 tight"><button class="btn soft" data-act="day-prev"' + (!a || a.is_today ? ' disabled' : '') + '>‹ Giorno prima</button>' +
      '<button class="btn soft" data-act="day-next"' + (!a ? ' disabled' : '') + '>Giorno dopo ›</button></div>';
    if (!a) return '<div class="screen">' + alertNote() + title + viewSwitch() + nav + errorNote() + '<p class="loading">Carico…</p></div>';
    var halves = '<div class="seg" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
      '<button data-half="am" aria-pressed="' + (S.half === 'am') + '">Mattina</button><button data-half="pm" aria-pressed="' + (S.half === 'pm') + '">Pomeriggio</button></div>';
    var list = a.slots.filter(function (x) { return x.half === S.half; });
    var body;
    if (!a.slots.length) body = '<p class="card">Negozio chiuso in questo giorno.</p>';
    else if (!list.length) body = '<p class="card">Nessun orario in questa fascia.</p>';
    else {
      body = '<div class="card list">' + list.map(function (x) {
        var who, note = '', btn, sub = '';
        var dis = S.busy ? ' disabled' : '';
        if (x.state === 'free') {
          who = '<span class="muted">Libero</span>';
          btn = '<button class="btn fixed soft" data-act="block-open" data-time="' + x.time + '"' + dis + '>' + (S.blockAt === x.time ? 'Chiudi' : 'Blocca') + '</button>';
          if (S.blockAt === x.time) sub = '<div class="chips">' + ['walk_in', 'phone', 'closed'].map(function (r) {
            return '<button data-act="block" data-time="' + x.time + '" data-reason="' + r + '"' + dis + '>' + (r === 'phone' ? 'Telefono' : REASONS[r]) + '</button>';
          }).join('') + '</div>';
        } else if (x.state === 'blocked') {
          who = '<span class="bold" style="color:var(--brown)">' + esc(REASONS[x.reason] || 'Bloccato') + '</span>';
          note = 'Non prenotabile dall\'app';
          btn = '<button class="btn fixed warm" data-act="unblock" data-id="' + x.id + '"' + dis + '>Sblocca</button>';
        } else {
          who = '<button class="link plain bold who" data-act="open-member" data-member="' + x.member_id + '">' + esc(x.who) + '</button>';
          note = (x.state === 'arrived' ? 'In vasca' : 'Prenotato dall\'app') + (x.package ? ' · Pacchetto ' + x.package : '');
          btn = x.state === 'arrived'
            ? '<button class="btn fixed aqua" aria-pressed="true" data-act="arrived" data-id="' + x.id + '" data-on="0"' + dis + '>In vasca</button>'
            : '<button class="btn fixed primary" data-act="arrived" data-id="' + x.id + '" data-on="1"' + dis + '>Arrivato</button>';
          if (x.state === 'arrived' && x.can_extend) sub = '<div class="chips"><button data-act="extend" data-id="' + x.id + '"' + dis + '>Serve più tempo: occupa anche le ' + nextSlot(x.time) + '</button></div>';
        }
        return '<div class="ag"><div class="ag-row"><span class="ag-time">' + x.time + '</span><span class="col" style="flex:1">' + who +
          (note ? '<span class="muted tiny">' + esc(note) + '</span>' : '') + '</span>' + btn + '</div>' + sub + '</div>';
      }).join('') + '</div>';
    }
    var hasClosed = list.some(function (x) { return x.state === 'blocked' && x.reason === 'closed'; });
    var bulk = list.length ? '<button class="btn soft mid" data-act="bulk" data-block="' + (hasClosed ? '0' : '1') + '"' + (S.busy ? ' disabled' : '') + '>' +
      (hasClosed ? 'Riapri gli orari chiusi' : S.half === 'am' ? 'Blocca tutta la mattina' : 'Blocca tutto il pomeriggio') + '</button>' : '';
    return '<div class="screen">' + alertNote() + title + viewSwitch() + nav + halves + errorNote() + body + bulk + '</div>';
  }

  function pickupText(o, today) {
    if (!o.pickup_on) return 'al prossimo lavaggio';
    var diff = Math.round((localDate(o.pickup_on) - localDate(today)) / 86400000);
    return diff === 0 ? 'oggi' : diff === 1 ? 'domani' : diff < 0 ? 'era previsto ' + dayText(o.pickup_on) : dayText(o.pickup_on);
  }
  function orders() {
    var d = S.orders;
    var head = '<div><h1>Ordini da preparare</h1><p class="sub">Il socio ritira e paga in negozio.</p></div>';
    if (!d) return '<div class="screen">' + alertNote() + head + errorNote() + '<p class="loading">Carico…</p></div>';
    var dis = S.busy ? ' disabled' : '';
    var body = d.open.length ? d.open.map(function (o) {
      var ready = o.status === 'ready';
      return '<div class="card" style="gap:8px"><div class="row"><span class="heavy">' + esc(o.who) + '</span>' +
        '<span class="chip ' + (ready ? 'blue' : 'warm') + '">' + (ready ? 'Pronto' : 'Da preparare') + '</span></div>' +
        '<span class="muted small">' + esc('Ordine n. ' + o.no + ' · ritiro ' + pickupText(o, d.today) + ' · inviato ' + timeOrDate(o.created_at)) + '</span>' +
        '<div class="col" style="gap:2px">' + o.items.map(function (i) {
          return '<span><span class="bold">' + i.qty + ' × ' + esc(i.name) + '</span>' + (i.detail ? '<span class="muted small"> · ' + esc(i.detail) + '</span>' : '') + '</span>';
        }).join('') + '</div>' +
        '<div class="row"><span class="muted small">Totale da incassare al ritiro</span><span class="heavy">' + euro2(o.total) + '</span></div>' +
        (ready ? '<div class="grid2 tight"><button class="btn primary" data-act="order-set" data-id="' + o.id + '" data-status="collected"' + dis + '>Ritirato</button>' +
            '<button class="btn outline" data-act="order-set" data-id="' + o.id + '" data-status="sent"' + dis + '>Non è pronto</button></div>'
          : '<button class="btn primary" data-act="order-set" data-id="' + o.id + '" data-status="ready"' + dis + '>Segna come pronto</button>') + '</div>';
    }).join('') : '<p class="card">Nessun ordine da preparare.</p>';
    return '<div class="screen">' + alertNote() + head + errorNote() + body +
      (d.collected_today ? '<p class="muted small center">Ritirati oggi: ' + d.collected_today + '</p>' : '') +
      '<p class="muted small">Quando segni un ordine come pronto, il socio lo vede nella sua app. Al ritiro scansiona la tessera e inserisci la spesa come sempre: i punti si caricano lì.</p></div>';
  }

  var CAT_ORDER = ['Cibo', 'Snack', 'Masticativi', 'Cosmesi', 'Integratori', 'Accessori', 'Cura'];
  function loadProducts() {
    return staffRpc('staff_products').then(function (l) { S.cat.list = l; if (S.step === 'catalog' && !S.busy) render(); });
  }
  function productList() {
    var c = S.cat, l = c.list;
    if (!c.info || !c.info.products) return '';
    var btn = '<button class="btn soft mid" data-act="list-toggle" aria-expanded="' + c.listOpen + '">' + (c.listOpen ? 'Nascondi l\'elenco' : 'Vedi l\'elenco dei prodotti') + '</button>';
    if (!c.listOpen) return btn;
    if (!l) return btn + '<p class="muted small">Carico…</p>';
    var cats = CAT_ORDER.filter(function (k) { return l.some(function (p) { return p.category === k; }); });
    if (c.listCat !== 'all' && cats.indexOf(c.listCat) < 0) c.listCat = 'all';
    var bar = '<div class="catbar">' + [['all', 'Tutti · ' + l.length]].concat(cats.map(function (k) {
      return [k, k + ' · ' + l.filter(function (p) { return p.category === k; }).length];
    })).map(function (x) {
      return '<button data-act="list-cat" data-cat="' + x[0] + '" aria-pressed="' + (c.listCat === x[0]) + '">' + esc(x[1]) + '</button>';
    }).join('') + '</div>';
    function money(n) { return '\u20AC' + Number(n).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function row(p) {
      var img = p.photo ? '<img class="ph" loading="lazy" alt="" src="' + esc(cfg.supabaseUrl + '/storage/v1/object/public/products/' + p.photo) + '">'
        : '<div class="ph nophoto" aria-hidden="true">Senza foto</div>';
      return '<div class="pl-row">' + img + '<span class="col" style="flex:1;min-width:0"><span class="bold">' + esc(p.name) + '</span>' +
        '<span class="muted tiny">' + esc([p.brand, p.format, p.code ? 'cod. ' + p.code : ''].filter(Boolean).join(' · ')) + '</span>' +
        (p.available ? '' : '<span class="chip grey" style="align-self:flex-start">Non disponibile</span>') + '</span>' +
        '<span class="col" style="align-items:flex-end"><span class="heavy">' + money(p.price) + '</span>' +
        (p.ambassador_price != null ? '<span class="muted tiny">Amb. ' + money(p.ambassador_price) + '</span>' : '') + '</span></div>';
    }
    var shown = (c.listCat === 'all' ? cats : [c.listCat]).map(function (k) {
      return (c.listCat === 'all' ? '<span class="h2">' + esc(k) + '</span>' : '') +
        '<div class="list">' + l.filter(function (p) { return p.category === k; }).map(row).join('') + '</div>';
    }).join('');
    return btn + bar + shown + '<p class="muted small">Per cambiare un prezzo o un prodotto, correggi il file Excel e caricalo di nuovo qui sotto.</p>';
  }
  function catalog() {
    var c = S.cat, info = c.info, p = c.preview;
    var head = '<div><h1>Catalogo prodotti</h1><p class="sub">Carica il file Excel o CSV: l\'app aggiorna prodotti e prezzi del negozio.</p></div>';
    var now = !info ? '<p class="muted small">Carico…</p>'
      : '<span class="bold">' + (info.products ? 'Nel negozio ora: ' + info.products + (info.products === 1 ? ' prodotto' : ' prodotti') + ', ' + info.available + ' disponibili' : 'Il negozio è ancora vuoto') + '</span>' +
        (info.last_import ? '<span class="muted small">Ultimo file pubblicato ' + esc(timeOrDate(info.last_import.at)) + ' da ' + esc(info.last_import.staff_name) + '</span>' : '');
    var result = '';
    if (c.working) result = '<p class="muted small">' + esc(c.working) + '</p>';
    else if (c.fileError) result = '<p class="note orange small" role="alert">' + esc(c.fileError) + '</p>';
    else if (p) {
      var errs = p.errors || [];
      result = '<p class="note aqua small">' + esc(p.read + (p.read === 1 ? ' prodotto letto' : ' prodotti letti') + ' · ' + p.new + (p.new === 1 ? ' nuovo' : ' nuovi') + ' · ' +
        p.price_changes + (p.price_changes === 1 ? ' prezzo cambiato' : ' prezzi cambiati')) + '</p>' +
        (p.hidden ? '<p class="muted small">' + p.hidden + (p.hidden === 1 ? ' prodotto non è più nel file: sparisce' : ' prodotti non sono più nel file: spariscono') + ' dal negozio quando pubblichi.</p>' : '') +
        (errs.length ? '<div class="note orange small"><span>Da correggere prima di pubblicare:</span><ul class="plain">' +
          errs.slice(0, 12).map(function (e) { return '<li>Riga ' + e.row + ': ' + esc(e.msg) + '</li>'; }).join('') +
          (errs.length > 12 ? '<li>e altre ' + (errs.length - 12) + ' righe</li>' : '') + '</ul></div>' : '') +
        '<button class="btn cta big" data-act="publish"' + (S.busy || !p.read ? ' disabled' : '') + '>' + (p.read === 1 ? 'Pubblica 1 prodotto' : 'Pubblica ' + p.read + ' prodotti') + '</button>' +
        (errs.length ? '<p class="muted small">Le righe con errori restano fuori finché non le correggi.</p>' : '');
    } else if (c.published) result = '<p class="note aqua small">Pubblicato: ' + c.published.read + (c.published.read === 1 ? ' prodotto' : ' prodotti') + ' nel negozio.</p>';
    return '<div class="screen">' + alertNote() + head + errorNote() +
      '<div class="card"><span class="col" style="gap:4px">' + now + '</span>' + productList() + '</div>' +
      '<div class="card"><span class="heavy">File prodotti (.xlsx o .csv)</span>' +
      '<span class="muted small">Colonne obbligatorie: Nome prodotto, Categoria (Cibo, Snack, Masticativi, Cosmesi, Integratori, Accessori, Cura), Prezzo, Disponibile (sì o no). Le altre sono nel modello.</span>' +
      '<label class="btn soft mid filebtn">' + (c.fileName ? esc(c.fileName) + ' · cambia file' : 'Scegli il file') +
      '<input id="f-products" type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label>' +
      '<button class="link" style="align-self:flex-start" data-act="template">Scarica il modello (si apre con Excel)</button>' + result + '</div>' +
      '<div class="card"><span class="heavy">Foto prodotti (tutte insieme o un .zip)</span>' +
      '<span class="muted small">Il nome di ogni foto deve essere quello scritto nella colonna «Nome file foto» oppure il codice del prodotto, per esempio 1001.jpg. Per cambiare una foto, caricane una nuova con lo stesso nome.</span>' +
      '<label class="btn soft mid filebtn' + (c.photoBusy ? ' off' : '') + '">Scegli le foto' +
      '<input id="f-photos" type="file" multiple accept="image/jpeg,image/png,image/webp,.zip,application/zip"' + (c.photoBusy ? ' disabled' : '') + ' hidden></label>' +
      (c.photoMsg ? '<p class="note ' + (c.photoBusy ? 'aqua' : 'aqua') + ' small">' + esc(c.photoMsg) + '</p>' : '') +
      (info && info.no_photo ? '<p class="muted small">' + info.no_photo + (info.no_photo === 1 ? ' prodotto senza foto: ' : ' prodotti senza foto: ') +
        esc(info.no_photo_names.join(', ')) + (info.no_photo > info.no_photo_names.length ? '…' : '') + '</p>' : '') + '</div>' + offersCard() + '</div>';
  }

  // Offers and news shown in the customer app.
  var AUDIENCE = { all: 'Tutti i soci', club: 'Club e Ambassador', ambassador: 'Solo Ambassador' };
  function newOffer() { return { kind: 'offer', audience: 'all', title: '', body: '', starts_on: '', ends_on: '', product_id: '' }; }
  function offersCard() {
    var o = S.offers, f = S.offerForm || (S.offerForm = newOffer());
    if (!o) return '';
    var list = o.offers.length ? o.offers.map(function (x) {
      return '<div class="ag"><div class="row" style="gap:10px"><div class="col" style="min-width:0"><span class="bold">' + esc(x.title) + '</span>' +
        '<span class="muted small">' + esc((x.kind === 'news' ? 'Novità' : 'Offerta soci') + ' · ' + AUDIENCE[x.audience] + ' · dal ' + dateLong(x.starts_on) +
        (x.ends_on ? ' al ' + dateLong(x.ends_on) : '') + (x.ended ? ' · finita' : '') + (x.product ? ' · ' + x.product : '')) + '</span></div>' +
        '<button class="btn outline fixed" data-act="offer-remove" data-id="' + x.id + '"' + (S.busy ? ' disabled' : '') + '>Togli</button></div></div>';
    }).join('') : '<p class="muted small">Nessuna offerta in corso.</p>';
    function seg(key, opts) {
      return '<div class="seg" style="grid-template-columns:repeat(' + opts.length + ',minmax(0,1fr))">' + opts.map(function (x) {
        return '<button data-oset="' + key + ':' + x[0] + '" aria-pressed="' + (f[key] === x[0]) + '">' + x[1] + '</button>';
      }).join('') + '</div>';
    }
    var prods = '<option value="">Nessun prodotto</option>' + o.products.map(function (p) {
      return '<option value="' + p.id + '"' + (f.product_id === p.id ? ' selected' : '') + '>' + esc([p.name, p.format].filter(Boolean).join(' · ')) + '</option>';
    }).join('');
    return '<div class="card"><span class="heavy">Offerte e novità</span>' +
      '<span class="muted small">I soci le vedono subito nell\'app. Il messaggio promozionale parte la mattina, al massimo uno a settimana per socio.</span>' + list + '</div>' +
      '<div class="card" style="gap:10px"><span class="heavy">Nuova offerta</span>' +
      seg('kind', [['offer', 'Offerta soci'], ['news', 'Novità']]) +
      '<div class="field"><label for="o-title">Titolo</label><input id="o-title" type="text" maxlength="80" data-offer="title" value="' + esc(f.title) + '"></div>' +
      '<div class="field"><label for="o-body">Testo (facoltativo)</label><input id="o-body" type="text" maxlength="300" data-offer="body" value="' + esc(f.body) + '"></div>' +
      '<div class="field"><span class="heavy small">Per chi</span>' + seg('audience', [['all', 'Tutti'], ['club', 'Club'], ['ambassador', 'Ambassador']]) + '</div>' +
      '<div class="grid2"><div class="field"><label for="o-from">Dal (vuoto = oggi)</label><input id="o-from" type="date" data-offer="starts_on" value="' + esc(f.starts_on) + '"></div>' +
      '<div class="field"><label for="o-to">Al (facoltativo)</label><input id="o-to" type="date" data-offer="ends_on" value="' + esc(f.ends_on) + '"></div></div>' +
      (o.products.length ? '<div class="field"><label for="o-prod">Prodotto (facoltativo)</label><select id="o-prod" class="input" data-offer="product_id">' + prods + '</select></div>' : '') +
      (S.offerSaved ? '<p class="note aqua small">Offerta pubblicata.</p>' : '') +
      '<button class="btn primary mid" data-act="offer-save"' + (S.busy ? ' disabled' : '') + '>Pubblica l\'offerta</button></div>';
  }

  // Rules of the club: owner only. Every number here is read by the apps at once.
  function ruleStep(k) {
    return /_threshold$/.test(k) ? 50 : k === 'voucher_points' ? 10 : /voucher_min_spend|_pct$|_minutes$/.test(k) ? 5 : /^points_per_euro/.test(k) ? 0.5 : 1;
  }
  function rules() {
    var R = S.rules;
    var head = '<div><h1>Regole del Club</h1><p class="sub">Cambiano le regole per tutti i soci: controlla bene prima di salvare.</p></div>';
    if (!R) return '<div class="screen">' + alertNote() + head + (S.error ? errorNote() : '<p class="muted small">Carico…</p>') + '</div>';
    var rows = R.rules.filter(function (x) { return x.key !== 'slot_minutes'; }).map(function (x) {
      var v = S.rulesEdit[x.key] != null ? S.rulesEdit[x.key] : Number(x.value);
      return '<div class="item"><span class="' + (v !== Number(x.value) ? 'heavy' : 'bold') + '" style="min-width:0">' + esc(x.label) + '</span>' +
        '<div class="row" style="flex:none;gap:8px"><button class="step-btn less" data-rule="' + x.key + '" data-d="-1" aria-label="Diminuisci: ' + esc(x.label) + '">−</button>' +
        '<span class="count" style="min-width:48px;text-align:center">' + num(v) + '</span>' +
        '<button class="step-btn more" data-rule="' + x.key + '" data-d="1" aria-label="Aumenta: ' + esc(x.label) + '">+</button></div></div>';
    }).join('');
    var i = S.infoEdit || R.info || {};
    return '<div class="screen">' + alertNote() + head + '<div class="card list">' + rows + '</div>' +
      '<div class="card" style="gap:10px"><span class="heavy">Contatti del negozio</span>' +
      '<span class="muted small">Compaiono nell\'app, in «Info e contatti». Un campo vuoto non viene mostrato.</span>' +
      '<div class="field"><label for="i-addr">Indirizzo</label><input id="i-addr" type="text" maxlength="200" data-info="address" value="' + esc(i.address || '') + '"></div>' +
      '<div class="field"><label for="i-phone">Telefono</label><input id="i-phone" type="tel" maxlength="30" data-info="phone" value="' + esc(i.phone || '') + '"></div>' +
      '<div class="field"><label for="i-map">Link di Google Maps (https://…)</label><input id="i-map" type="url" maxlength="200" data-info="maps_url" value="' + esc(i.maps_url || '') + '"></div>' +
      '<div class="field"><label for="i-mail">Email</label><input id="i-mail" type="email" maxlength="200" data-info="email" value="' + esc(i.email || '') + '"></div></div>' +
      errorNote() + (S.rulesSaved ? '<p class="note aqua small">Salvato: vale da subito.</p>' : '') +
      '<button class="btn cta big" data-act="rules-save"' + (S.busy ? ' disabled' : '') + '>Salva le modifiche</button></div>';
  }

  // ------------------------------------------------------------------ phone notifications for staff (web push)
  function pushCan() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function b64ToBytes(b) {
    var p = b.replace(/-/g, '+').replace(/_/g, '/');
    while (p.length % 4) p += '=';
    var raw = atob(p), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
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
        S.push = sub && Notification.permission === 'granted' && await staffRpc('staff_push_state', { p_endpoint: sub.endpoint }) ? 'on' : 'off';
      }
    } catch (e) { if (S.push !== 'on') S.push = pushCan() ? 'off' : 'none'; }
    if (before !== S.push && S.step === 'members' && !S.busy && !typing()) render();
  }
  // Called straight from the tap on the button: the phone asks its own "allow?" question only then.
  async function pushOn() {
    var perm = await Notification.requestPermission();
    if (perm !== 'granted') { S.push = perm === 'denied' ? 'blocked' : 'off'; return; }
    var key = await staffRpc('staff_push_key');
    if (!key) throw new Error('PUSH_FAILED');
    var reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
    var j = sub.toJSON();
    await staffRpc('staff_push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent.slice(0, 200) });
    S.push = 'on';
    // A first notification, so the staff see at once that it works.
    fetch(cfg.supabaseUrl + '/functions/v1/push-send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_test: j.endpoint })
    }).catch(function () {});
  }
  // Only this device's staff alerts stop: the phone's own permission is left alone, the customer app may share it.
  async function pushOff() {
    var reg = pushCan() ? await navigator.serviceWorker.getRegistration() : null;
    var sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) await staffRpc('staff_push_unsubscribe', { p_endpoint: sub.endpoint });
    S.push = 'off';
  }
  function pushCard() {
    var p = S.push, body;
    if (p === 'on') body = '<div class="row"><span class="muted small">Attive su questo dispositivo: arriva un avviso per ogni nuovo iscritto, anche a telefono bloccato.</span>' +
      '<button class="btn fixed soft" data-act="push-off"' + (S.busy ? ' disabled' : '') + '>Disattiva</button></div>';
    else if (p === 'off') body = '<span class="muted small">Ricevi un avviso su questo dispositivo quando si iscrive un nuovo cliente, anche con l\'app chiusa o il telefono bloccato.</span>' +
      '<button class="btn primary mid" data-act="push-on"' + (S.busy ? ' disabled' : '') + '>Attiva le notifiche</button>';
    else if (p === 'blocked') body = '<span class="muted small">Le notifiche sono bloccate per questo sito nelle impostazioni del telefono o del browser: riattivale da lì, poi torna qui.</span>';
    else if (p === 'ios') body = '<span class="muted small">Su iPhone e iPad: apri questa pagina in Safari, tocca Condividi e poi «Aggiungi alla schermata Home». Apri Clean Dog Staff dalla nuova icona e attiva le notifiche da qui.</span>';
    else body = '<span class="muted small">Questo browser non può mostrare notifiche.</span>';
    return '<div class="card" style="padding:12px 14px;gap:8px"><span class="heavy">Avvisi sul telefono</span>' + body + '</div>' + installCard();
  }

  // ------------------------------------------------------------------ members
  // Everyone who joined the Club, newest first. A tap opens the member like a scan does, so a package can be activated from there.
  function memberNote() {
    if (!S.membersNew) return '';
    var text = S.membersNew > 1 ? S.membersNew + ' nuovi iscritti al Club. Ultimo: ' + S.memberLast : 'Nuovo iscritto al Club: ' + S.memberLast;
    return '<button class="strip aqua" data-act="tab-members"><span>' + esc(text) + '</span><span aria-hidden="true" class="chev">›</span></button>';
  }
  function memberRows() {
    var l = S.members || [], q = S.memQuery.trim().toLowerCase(), digits = q.replace(/\D/g, '');
    if (q) l = l.filter(function (m) {
      return (m.name + ' ' + (m.dog || '')).toLowerCase().indexOf(q) >= 0 || (digits.length >= 3 && String(m.phone || '').replace(/\D/g, '').indexOf(digits) >= 0);
    });
    if (!l.length) return '<p class="muted small" style="padding:10px 0">' + (q ? 'Nessun cliente con questo nome o numero.' : 'Ancora nessun iscritto.') + '</p>';
    return l.map(function (m) {
      var isNew = !S.memNewSince || new Date(m.joined_at) > new Date(S.memNewSince);
      var pk = m.package;
      var pkText = pk ? pk.name + ' · ' + (pk.washes_total == null ? 'illimitato fino al ' + dateFull(pk.expires_at) : pk.washes_left === 1 ? 'resta 1 lavaggio' : 'restano ' + pk.washes_left + ' lavaggi')
        : m.package_request ? 'Ha chiesto il pacchetto ' + m.package_request : 'Nessun pacchetto';
      return '<button class="mem-row" data-act="open-member" data-member="' + m.id + '"' + (S.busy ? ' disabled' : '') + '>' +
        '<span class="col" style="min-width:0;gap:2px"><span class="bold">' + esc(m.name + (m.dog ? ' e ' + m.dog : '')) +
        (isNew ? ' <span class="chip orange">Nuovo</span>' : '') + '</span>' +
        '<span class="muted tiny">' + esc('Iscritto ' + timeOrDate(m.joined_at) + (m.phone ? ' · ' + m.phone : '') + ' · ' + LEVELS[m.level]) + '</span>' +
        '<span class="tiny"><span class="chip ' + (pk ? 'aqua' : m.package_request ? 'warm' : 'grey') + '" style="padding:2px 10px;font-size:12px">' + esc(pkText) + '</span> ' +
        '<span class="muted">' + esc(paws(m.paws) + ' · ' + num(m.points) + ' punti') + '</span></span></span>' +
        '<span aria-hidden="true" class="chev">›</span></button>';
    }).join('');
  }
  function members() {
    var l = S.members;
    return '<div class="screen loose"><div><h1>Clienti</h1><p class="sub">' +
      (l ? (l.length === 1 ? '1 iscritto al Club' : l.length + ' iscritti al Club') + '. Tocca un cliente per aprire la sua scheda e attivare un pacchetto.' : 'Carico…') + '</p></div>' +
      errorNote() + pushCard() +
      (l ? '<input id="m-q" class="input" type="search" value="' + esc(S.memQuery) + '" placeholder="Cerca per nome, cane o cellulare" aria-label="Cerca un cliente">' +
        '<div class="card" style="padding:4px 14px;gap:0" id="m-list">' + memberRows() + '</div>' : '') + '</div>';
  }

  var TAB_ICON = {
    members: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><circle cx="9" cy="8" r="3.5"></circle><path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6"></path><circle cx="17.5" cy="9" r="2.5"></circle><path d="M17 14c3 0 4.5 2 4.5 5"></path></svg>',
    scan: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><path d="M14 14h3v3M21 14v3M14 21h3M21 21v-1"></path></svg>',
    agenda: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><rect x="4" y="5" width="16" height="15" rx="2"></rect><path d="M4 10h16M8 3v4M16 3v4"></path></svg>',
    orders: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><path d="M5 8h14l-1 12H6L5 8z"></path><path d="M9 8V7a3 3 0 016 0v1"></path></svg>',
    catalog: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><path d="M4 6h16M4 12h16M4 18h10"></path></svg>',
    rules: '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico-line"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"></path><circle cx="16" cy="7" r="2"></circle><circle cx="8" cy="17" r="2"></circle></svg>'
  };
  function tabs() {
    function tab(id, label) {
      return '<button data-act="tab-' + id + '"' + (S.step === id ? ' aria-current="page"' : '') + '><span class="tab-ico">' + TAB_ICON[id] +
        ((id === 'agenda' && S.alert && S.alert.kind !== 'order') || (id === 'orders' && S.ordersOpen > 0) || (id === 'members' && S.membersNew > 0) ? '<span class="dot"></span>' : '') + '</span><span>' + label + '</span></button>';
    }
    return '<nav class="tabs">' + tab('scan', 'Scansiona') + tab('members', 'Clienti') + tab('agenda', 'Prenotazioni') + tab('orders', 'Ordini') + tab('catalog', 'Catalogo') + (S.isOwner ? tab('rules', 'Regole') : '') + '</nav>';
  }

  var SCREENS = { device: device, pin: pin, scan: scan, customer: customer, done: done, members: members, agenda: agenda, orders: orders, catalog: catalog, rules: rules };

  function render() {
    var keepCam = S.step === 'scan' && S.scanning && document.getElementById('cam');
    var stream = keepCam ? keepCam.srcObject : null;
    var withTabs = ['scan', 'members', 'agenda', 'orders', 'catalog', 'rules'].indexOf(S.step) >= 0;
    root.innerHTML = header() + '<div class="page' + (withTabs ? ' with-tabs' : '') + '">' + SCREENS[S.step]() + '</div>' + (withTabs ? tabs() : '');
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
  function resetVisit() { S.coins = 0; S.spend = ''; S.apply = null; S.useFree = false; S.undone = false; S.result = null; S.pkgSel = null; S.pkgOn = false; S.pkgWash = 0; }
  function loadRecent() {
    staffRpc('staff_recent').then(function (r) { S.recent = r || []; if (S.step === 'scan') render(); })
      .catch(function (e) { if (e.message === 'SESSION_EXPIRED') { endShift(ERR.SESSION_EXPIRED); render(); } });
  }
  function goScan() { stopScan(); resetVisit(); S.member = null; S.step = 'scan'; S.error = ''; S.recent = null; render(); loadRecent(); window.scrollTo(0, 0); }
  function loadAgenda() {
    return staffRpc('staff_agenda', { p_date: S.agDate }).then(function (a) {
      S.agenda = a; if (S.step === 'agenda' && !S.busy) render();
    }).catch(function (e) {
      if (e.message === 'SESSION_EXPIRED') endShift(ERR.SESSION_EXPIRED); else S.error = errText(e);
      render();
    });
  }
  function loadWeek() {
    return staffRpc('staff_agenda_week', { p_from: S.weekFrom }).then(function (w) {
      S.week = w; if (S.step === 'agenda' && S.agView === 'week' && !S.busy) render();
    }).catch(failed);
  }
  function goAgenda(date) {
    stopScan(); S.step = 'agenda'; S.error = ''; S.blockAt = '';
    if (date) S.agView = 'day';
    if (S.agView === 'week') { S.week = null; S.weekFrom = null; render(); loadWeek(); }
    else { S.agenda = null; S.agDate = date || null; render(); loadAgenda(); }
    window.scrollTo(0, 0);
  }
  function shiftWeek(n) {
    if (!S.week) return;
    S.weekFrom = isoAdd(S.week.from, 7 * n); S.week = null; S.error = ''; render(); loadWeek(); window.scrollTo(0, 0);
  }
  function shiftDay(n) {
    if (!S.agenda) return;
    var d = localDate(S.agenda.date); d.setDate(d.getDate() + n);
    var iso = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    S.agDate = iso; S.agenda = null; S.blockAt = ''; S.error = ''; render(); loadAgenda();
  }
  function agendaCall(name, args) {
    run(async function () {
      try { S.agenda = await staffRpc(name, args); S.blockAt = ''; }
      catch (e) { loadAgenda(); throw e; }
    });
  }
  function failed(e) {
    if (e && e.message === 'SESSION_EXPIRED') endShift(ERR.SESSION_EXPIRED); else S.error = errText(e);
    render();
  }
  function loadOrders() {
    return staffRpc('staff_orders').then(function (d) {
      S.orders = d; S.ordersOpen = d.open.filter(function (o) { return o.status === 'sent'; }).length;
      if (S.step === 'orders' && !S.busy) render();
    }).catch(failed);
  }
  function loadMembers() {
    return staffRpc('staff_members').then(function (r) {
      S.members = r.members; S.membersSeen = r.now; S.membersNew = 0;
      localStorage.setItem('cd_staff_members_seen', r.now);
      if (S.step === 'members' && !S.busy && !typing()) render();
    });
  }
  function goMembers() {
    stopScan(); S.step = 'members'; S.error = ''; S.memQuery = ''; S.memNewSince = S.membersSeen; S.members = null;
    render(); window.scrollTo(0, 0);
    loadMembers().catch(failed);
    pushCheck();
  }
  function goOrders() {
    stopScan(); S.step = 'orders'; S.error = ''; S.orders = null;
    if (S.alert && S.alert.kind === 'order') S.alert = null;
    render(); loadOrders(); window.scrollTo(0, 0);
  }
  function goCatalog() {
    stopScan(); S.step = 'catalog'; S.error = '';
    render(); window.scrollTo(0, 0);
    staffRpc('staff_catalog').then(function (i) { S.cat.info = i; if (S.step === 'catalog' && !S.busy) render(); return loadProducts(); }).catch(failed);
    S.offerSaved = false;
    staffRpc('staff_offers').then(function (o) { S.offers = o; if (S.step === 'catalog' && !S.busy && !typing()) render(); }).catch(failed);
  }
  function typing() { var a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'SELECT'); }
  function goRules() {
    stopScan(); S.step = 'rules'; S.error = ''; S.rules = null; S.rulesEdit = {}; S.infoEdit = null; S.rulesSaved = false;
    render(); window.scrollTo(0, 0);
    staffRpc('staff_rules').then(function (r) { S.rules = r; if (S.step === 'rules') render(); }).catch(failed);
  }
  // Product file: read it in the browser, then ask the database what would change. Nothing is saved until Publish.
  async function handleProducts(file) {
    var c = S.cat;
    c.fileName = file.name; c.rows = null; c.preview = null; c.published = null; c.fileError = ''; c.working = 'Leggo il file…'; S.error = '';
    render();
    try {
      var res = await window.CDFiles.readProducts(file);
      if (res.error) c.fileError = res.error;
      else { c.rows = res.rows; c.preview = await staffRpc('staff_products_preview', { p_rows: res.rows }); }
    } catch (e) {
      if (e && e.message === 'SESSION_EXPIRED') endShift(ERR.SESSION_EXPIRED); else c.fileError = errText(e);
    }
    c.working = '';
    render();
  }
  // Photos: shrink each one in the browser and send it to the upload function.
  async function handlePhotos(files) {
    var c = S.cat, ok = 0, matched = 0, loose = [], bad = [];
    c.photoBusy = true; c.photoMsg = 'Preparo le foto…'; S.error = '';
    render();
    try {
      var got = await window.CDFiles.collectPhotos(files);
      bad = got.skipped.slice();
      for (var i = 0; i < got.photos.length; i++) {
        var ph = got.photos[i];
        c.photoMsg = 'Carico la foto ' + (i + 1) + ' di ' + got.photos.length + '…';
        if (S.step === 'catalog') render();
        try {
          var small = await window.CDFiles.shrink(ph.blob);
          var r = await fetch(cfg.supabaseUrl + '/functions/v1/product-photo', {
            method: 'POST', body: small,
            headers: { 'content-type': 'image/jpeg', 'x-staff-token': S.token, 'x-file-name': encodeURIComponent(ph.name) }
          });
          var j = await r.json().catch(function () { return {}; });
          if (r.status === 401) throw new Error('SESSION_EXPIRED');
          if (!r.ok) { bad.push(ph.name); continue; }
          ok++;
          if (j.matched) matched++; else loose.push(ph.name);
        } catch (e) {
          if (e && e.message === 'SESSION_EXPIRED') throw e;
          bad.push(ph.name);
        }
      }
      c.photoMsg = (ok === 1 ? '1 foto caricata' : ok + ' foto caricate') + (ok ? ' · ' + matched + (matched === 1 ? ' abbinata a un prodotto' : ' abbinate a un prodotto') : '') + '.' +
        (loose.length ? ' Ancora senza prodotto con questo nome o codice: ' + loose.slice(0, 8).join(', ') + (loose.length > 8 ? '…' : '') + '.' : '') +
        (bad.length ? ' Non caricate (servono file JPG, PNG o WebP): ' + bad.slice(0, 8).join(', ') + (bad.length > 8 ? '…' : '') + '.' : '');
      S.cat.info = await staffRpc('staff_catalog');
      S.cat.list = await staffRpc('staff_products');
    } catch (e) {
      c.photoMsg = '';
      if (e && e.message === 'SESSION_EXPIRED') endShift(ERR.SESSION_EXPIRED); else S.error = errText(e);
    }
    c.photoBusy = false;
    render();
  }
  // New bookings made from the customer app show up here within a few seconds.
  function pulse() {
    if (!S.token || document.hidden) return;
    staffRpc('staff_pulse', { p_since: S.pulseSince, p_members_seen: S.membersSeen }).then(function (r) {
      var first = S.pulseSince == null;
      S.pulseSince = r.now;
      if (r.bookings.length && !first) {
        var last = r.bookings[r.bookings.length - 1];
        S.alert = { who: last.who, date: last.date, time: last.time, count: (S.alert ? S.alert.count : 0) + r.bookings.length };
        if (S.step === 'scan') render();
      }
      if (r.orders && r.orders.length && !first && S.step !== 'orders') {
        var lo = r.orders[r.orders.length - 1];
        S.alert = { kind: 'order', who: lo.who, no: lo.no, count: (S.alert && S.alert.kind === 'order' ? S.alert.count : 0) + r.orders.length };
      }
      var newBefore = S.membersNew;
      S.membersNew = r.members_new || 0; S.memberLast = r.member_last || '';
      if (S.step === 'members' && S.membersNew > 0 && !S.busy) loadMembers().catch(function () {});
      else if (newBefore !== S.membersNew && ['scan', 'orders', 'catalog'].indexOf(S.step) >= 0 && !S.busy && !typing()) render();
      var openBefore = S.ordersOpen;
      S.ordersOpen = r.orders_open || 0;
      if ((S.step === 'scan' || S.step === 'catalog') && ((r.orders && r.orders.length && !first) || openBefore !== S.ordersOpen)) render();
      if (S.step === 'orders' && !S.busy) loadOrders();
      if (S.step === 'agenda' && !S.busy && !S.blockAt) { if (S.agView === 'week') loadWeek(); else loadAgenda(); }
    }).catch(function (e) { if (e.message === 'SESSION_EXPIRED') { endShift(ERR.SESSION_EXPIRED); render(); } });
  }
  function openMember(args, notFound) {
    run(async function () {
      var m = await staffRpc('staff_find_member', args);
      if (!m) { S.error = notFound; return; }
      resetVisit(); S.member = m; S.phone = ''; S.fromMembers = false; S.step = 'customer';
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
    'install-how': function () { S.installOpen = true; render(); },
    'install-now': function () {
      var e = S.installEvt;
      if (!e) { S.installOpen = true; render(); return; }
      e.prompt();
      Promise.resolve(e.userChoice).then(function (c) { S.installEvt = null; if (c && c.outcome === 'accepted') S.installed = true; else S.installOpen = true; render(); }, function () {});
    },
    'clear-spend': function () { S.spend = ''; S.error = ''; render(); },
    'toggle-pkg': function () { S.pkgOn = !S.pkgOn; if (!S.pkgOn) S.pkgWash = 0; S.error = ''; render(); },
    'toggle-pkg-wash': function () { S.pkgWash = S.pkgWash ? 0 : 1; S.error = ''; render(); },
    'tab-scan': function () { if (S.step !== 'scan') goScan(); },
    'tab-members': function () { if (S.step !== 'members') goMembers(); },
    'push-on': function () { run(pushOn); },
    'push-off': function () { run(pushOff); },
    'tab-agenda': function () { if (S.step !== 'agenda') goAgenda(); },
    'see-alert': function () { var a = S.alert; S.alert = null; if (a && a.kind === 'order') goOrders(); else goAgenda(a && a.date); },
    'tab-orders': function () { if (S.step !== 'orders') goOrders(); },
    'tab-catalog': function () { if (S.step !== 'catalog') goCatalog(); },
    'tab-rules': function () { if (S.step !== 'rules') goRules(); },
    'rules-save': function () {
      var changed = {};
      S.rules.rules.forEach(function (x) { var v = S.rulesEdit[x.key]; if (v != null && v !== Number(x.value)) changed[x.key] = v; });
      var info = S.infoEdit;
      S.rulesSaved = false;
      run(async function () {
        S.rules = await staffRpc('staff_rules_save', { p_values: changed, p_info: info });
        S.rulesEdit = {}; S.infoEdit = null; S.rulesSaved = true;
      });
    },
    'offer-save': function () {
      var f = S.offerForm;
      S.offerSaved = false;
      run(async function () {
        S.offers = await staffRpc('staff_offer_save', { p_offer: f });
        S.offerForm = newOffer(); S.offerSaved = true;
      });
    },
    'offer-remove': function (el) {
      S.offerSaved = false;
      run(async function () { S.offers = await staffRpc('staff_offer_remove', { p_id: el.dataset.id }); });
    },
    'order-set': function (el) {
      run(async function () {
        try { S.orders = await staffRpc('staff_order_set', { p_order: el.dataset.id, p_status: el.dataset.status }); }
        catch (e) { loadOrders(); throw e; }
        S.ordersOpen = S.orders.open.filter(function (o) { return o.status === 'sent'; }).length;
      });
    },
    'order-collected': function (el) {
      run(async function () {
        await staffRpc('staff_order_set', { p_order: el.dataset.id, p_status: 'collected' });
        S.member = await staffRpc('staff_member', { p_member: S.member.member.id });
        var sum = spendValue() + Number(el.dataset.total);
        S.spend = String(Math.round(sum * 100) / 100).replace('.', ',');
      });
    },
    publish: function () {
      var c = S.cat;
      if (!c.rows) return;
      run(async function () {
        var r = await staffRpc('staff_products_publish', { p_rows: c.rows });
        c.published = r; c.info = r.catalog; c.rows = null; c.preview = null; c.fileName = '';
        c.list = await staffRpc('staff_products');
      });
    },
    template: function () {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([window.CDFiles.templateCsv()], { type: 'text/csv;charset=utf-8' }));
      a.download = 'modello-prodotti-clean-dog.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    },
    'ag-day': function () {
      if (S.agView === 'day') return;
      S.agView = 'day'; S.agenda = null; S.agDate = null; S.error = ''; render(); loadAgenda();
    },
    'ag-week': function () {
      if (S.agView === 'week') return;
      S.agView = 'week'; S.weekFrom = S.agenda ? isoAdd(S.agenda.date, -((localDate(S.agenda.date).getDay() + 6) % 7)) : null; S.week = null; S.blockAt = ''; S.error = ''; render(); loadWeek();
    },
    'week-prev': function () { shiftWeek(-1); },
    'week-next': function () { shiftWeek(1); },
    'week-day': function (el) { goAgenda(el.dataset.date); },
    'list-toggle': function () { S.cat.listOpen = !S.cat.listOpen; render(); },
    'list-cat': function (el) { S.cat.listCat = el.dataset.cat; render(); },
    'day-prev': function () { shiftDay(-1); },
    'day-next': function () { shiftDay(1); },
    'block-open': function (el) { S.blockAt = S.blockAt === el.dataset.time ? '' : el.dataset.time; S.error = ''; render(); },
    block: function (el) { agendaCall('staff_block', { p_date: S.agenda.date, p_time: el.dataset.time, p_reason: el.dataset.reason }); },
    unblock: function (el) { agendaCall('staff_unblock', { p_id: el.dataset.id }); },
    arrived: function (el) { agendaCall('staff_arrived', { p_id: el.dataset.id, p_on: el.dataset.on === '1' }); },
    extend: function (el) { agendaCall('staff_extend', { p_id: el.dataset.id }); },
    bulk: function (el) { agendaCall('staff_block_half', { p_date: S.agenda.date, p_half: S.half, p_block: el.dataset.block === '1' }); },
    'open-member': function (el) {
      run(async function () {
        var fromList = S.step === 'members';
        var m = await staffRpc('staff_member', { p_member: el.dataset.member });
        if (!m) { S.error = ERR.MEMBER_NOT_FOUND; return; }
        resetVisit(); S.member = m; S.fromMembers = fromList; S.step = 'customer';
        window.scrollTo(0, 0);
      });
    },
    'toggle-voucher': function () { var v = voucherInfo(); if (v.can) { S.apply = !v.applied; render(); } },
    confirm: function () {
      var v = voucherInfo(), p = pkgInfo();
      run(async function () {
        S.result = await staffRpc('staff_confirm', {
          p_member: S.member.member.id, p_coins: S.coins, p_total: spendValue(), p_apply_voucher: v.applied, p_use_free_wash: S.useFree,
          p_package_type: p.activating ? p.sel.type : null, p_package_washes: S.pkgWash
        });
        S.member = S.result.state; S.undone = false; S.step = 'done';
        window.scrollTo(0, 0);
      });
    },
    'undo-last': function () {
      run(async function () {
        S.member = await staffRpc('staff_undo', { p_operation: S.result.operation_id });
        S.result = null; S.undone = true; S.step = 'customer';
        if (S.member.package && S.member.package.active) S.pkgOn = false;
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
      S.token = r.token; S.staffName = r.staff_name; S.isOwner = !!r.is_owner;
      localStorage.setItem('cd_staff_token', r.token); localStorage.setItem('cd_staff_name', r.staff_name);
      localStorage.setItem('cd_staff_owner', S.isOwner ? '1' : '0');
      S.step = 'scan'; S.recent = null;
      loadRecent();
    });
  }

  root.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act],[data-key],[data-coins],[data-size],[data-undo],[data-pkg],[data-half],[data-rule],[data-oset]');
    if (!el || el.disabled) return;
    var d = el.dataset;
    if (d.act) ACTIONS[d.act](el);
    else if (d.pkg) { S.pkgSel = d.pkg; S.error = ''; render(); }
    else if (d.half) { S.half = d.half; S.blockAt = ''; render(); }
    else if (d.oset) { var kv = d.oset.split(':'); S.offerForm[kv[0]] = kv[1]; S.offerSaved = false; render(); }
    else if (d.rule) {
      var rule = S.rules.rules.filter(function (x) { return x.key === d.rule; })[0];
      var cur = S.rulesEdit[d.rule] != null ? S.rulesEdit[d.rule] : Number(rule.value);
      S.rulesEdit[d.rule] = Math.max(0, Math.round((cur + Number(d.d) * ruleStep(d.rule)) * 100) / 100);
      S.rulesSaved = false; S.error = '';
      render();
    }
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
  root.addEventListener('change', function (ev) {
    var el = ev.target;
    if (el.id === 'f-products' && el.files && el.files[0]) handleProducts(el.files[0]);
    else if (el.id === 'f-photos' && el.files && el.files.length) handlePhotos(Array.prototype.slice.call(el.files));
  });
  root.addEventListener('input', function (ev) {
    var el = ev.target;
    if (el.dataset.model) S[el.dataset.model] = el.value;
    if (el.id === 'm-q') { S.memQuery = el.value; var box = document.getElementById('m-list'); if (box) box.innerHTML = memberRows(); }
    if (el.dataset.offer && S.offerForm) S.offerForm[el.dataset.offer] = el.value;
    if (el.dataset.info && S.rules) { S.infoEdit = S.infoEdit || Object.assign({}, S.rules.info); S.infoEdit[el.dataset.info] = el.value; }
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
  // Android Chrome offers the install itself: keep its prompt for the button.
  window.addEventListener('beforeinstallprompt', function (ev) { ev.preventDefault(); S.installEvt = ev; if (!typing()) render(); });
  window.addEventListener('appinstalled', function () { S.installEvt = null; S.installed = true; if (!typing()) render(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(function () {});

  render();
  if (S.step === 'scan') loadRecent();
  pulse();
  setInterval(pulse, 15000);
})();
