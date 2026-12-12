/* Clean Dog Club · reading the owner's files in the browser (staff app).
   - the product list, as .xlsx or .csv
   - product photos, as loose image files or one .zip
   Nothing is downloaded from outside: an .xlsx is a zip of XML files, and the browser can unpack it on its own. */
(function () {
  'use strict';

  // ------------------------------------------------------------------ zip
  function u16(v, o) { return v.getUint16(o, true); }
  function u32(v, o) { return v.getUint32(o, true); }

  async function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('NO_UNZIP');
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // Returns [{ name, data(): Promise<Uint8Array> }] for every file in the zip.
  function unzip(buffer) {
    var v = new DataView(buffer), n = buffer.byteLength, end = -1;
    for (var i = n - 22; i >= Math.max(0, n - 66000); i--) if (u32(v, i) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('BAD_ZIP');
    var count = u16(v, end + 10), pos = u32(v, end + 16), out = [];
    var utf8 = new TextDecoder('utf-8');
    for (var k = 0; k < count; k++) {
      if (pos + 46 > n || u32(v, pos) !== 0x02014b50) throw new Error('BAD_ZIP');
      var method = u16(v, pos + 10), csize = u32(v, pos + 20), nameLen = u16(v, pos + 28);
      var extraLen = u16(v, pos + 30), commentLen = u16(v, pos + 32), local = u32(v, pos + 42);
      var name = utf8.decode(new Uint8Array(buffer, pos + 46, nameLen));
      (function (method, csize, local, name) {
        out.push({
          name: name,
          data: function () {
            var start = local + 30 + u16(v, local + 26) + u16(v, local + 28);
            var raw = new Uint8Array(buffer, start, csize);
            if (method === 0) return Promise.resolve(raw);
            if (method === 8) return inflate(raw);
            return Promise.reject(new Error('BAD_ZIP'));
          }
        });
      })(method, csize, local, name);
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  // ------------------------------------------------------------------ xlsx
  function xml(bytes) { return new DOMParser().parseFromString(new TextDecoder('utf-8').decode(bytes), 'application/xml'); }
  function colIndex(ref) {
    var m = /^([A-Z]+)/.exec(ref || ''), n = 0;
    if (!m) return -1;
    for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64);
    return n - 1;
  }
  function textOf(node) {
    // Shared strings may be split in runs; phonetic hints (rPh) are not part of the text.
    var out = '';
    var ts = node.getElementsByTagName('t');
    for (var i = 0; i < ts.length; i++) {
      var p = ts[i].parentNode;
      if (p && p.localName === 'rPh') continue;
      out += ts[i].textContent;
    }
    return out;
  }
  // Returns the first sheet as [{ n: row number, cells: [text, ...] }].
  async function readXlsx(buffer) {
    var files = unzip(buffer), byName = {};
    files.forEach(function (f) { byName[f.name] = f; });
    var sheetName = Object.keys(byName).filter(function (k) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(k); })
      .sort(function (a, b) { return Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]); })[0];
    if (!sheetName) throw new Error('BAD_XLSX');
    var shared = [];
    if (byName['xl/sharedStrings.xml']) {
      var si = xml(await byName['xl/sharedStrings.xml'].data()).getElementsByTagName('si');
      for (var i = 0; i < si.length; i++) shared.push(textOf(si[i]));
    }
    var rows = xml(await byName[sheetName].data()).getElementsByTagName('row'), out = [];
    for (var r = 0; r < rows.length; r++) {
      var cells = [], cs = rows[r].getElementsByTagName('c');
      for (var c = 0; c < cs.length; c++) {
        var idx = colIndex(cs[c].getAttribute('r')), t = cs[c].getAttribute('t'), val = '';
        if (idx < 0) idx = c;
        var vNode = cs[c].getElementsByTagName('v')[0];
        if (t === 's') val = vNode ? (shared[Number(vNode.textContent)] || '') : '';
        else if (t === 'inlineStr') val = textOf(cs[c]);
        else if (t === 'b') val = vNode && vNode.textContent === '1' ? 'sì' : 'no';
        else val = vNode ? vNode.textContent : '';
        cells[idx] = val;
      }
      for (var z = 0; z < cells.length; z++) if (cells[z] == null) cells[z] = '';
      out.push({ n: Number(rows[r].getAttribute('r')) || r + 1, cells: cells });
    }
    return out;
  }

  // ------------------------------------------------------------------ csv
  function decodeText(buffer) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
    catch (e) { return new TextDecoder('windows-1252').decode(buffer); }
  }
  function readCsv(buffer) {
    var text = decodeText(buffer).replace(/^﻿/, '');
    var first = text.split(/\r?\n/)[0] || '';
    var count = function (ch) { return first.split(ch).length - 1; };
    var sep = count(';') >= count(',') && count(';') >= count('\t') ? ';' : count('\t') > count(',') ? '\t' : ',';
    var rows = [], cells = [], cur = '', quoted = false, line = 1, startLine = 1;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (quoted) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false; }
        else { if (ch === '\n') line++; cur += ch; }
      } else if (ch === '"') quoted = true;
      else if (ch === sep) { cells.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        cells.push(cur); rows.push({ n: startLine, cells: cells });
        cells = []; cur = ''; line++; startLine = line;
      } else cur += ch;
    }
    if (cur !== '' || cells.length) { cells.push(cur); rows.push({ n: startLine, cells: cells }); }
    return rows;
  }

  // ------------------------------------------------------------------ product table
  var COLUMNS = [
    ['code', ['codice', 'codice prodotto', 'cod', 'code', 'product code', 'sku']],
    ['name', ['nome prodotto', 'nome', 'prodotto', 'product name', 'name']],
    ['brand', ['marca', 'brand', 'marchio']],
    ['category', ['categoria', 'category']],
    ['format', ['formato', 'format', 'confezione']],
    ['price', ['prezzo', 'price', 'prezzo euro']],
    ['ambassador_price', ['prezzo ambassador', 'ambassador price', 'ambassador']],
    ['available', ['disponibile', 'available', 'disponibilita']],
    ['bag_kg', ['peso sacco kg', 'peso del sacco in kg', 'peso sacco', 'peso sacco in kg', 'peso kg', 'bag weight kg', 'bag weight in kg', 'bag weight']],
    ['daily_ration_g', ['razione giornaliera g', 'razione giornaliera in grammi', 'razione giornaliera', 'razione g', 'daily ration g', 'daily ration in grams', 'daily ration']],
    ['description', ['descrizione breve', 'descrizione', 'short description', 'description']],
    ['photo_file', ['nome file foto', 'file foto', 'foto', 'nome foto', 'photo file name', 'photo file', 'photo']]
  ];
  var LABELS = { name: 'Nome prodotto', category: 'Categoria', price: 'Prezzo', available: 'Disponibile' };
  function norm(h) {
    return String(h || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function mapHeader(cells) {
    var map = {};
    cells.forEach(function (h, i) {
      var k = norm(h);
      if (!k) return;
      for (var c = 0; c < COLUMNS.length; c++) {
        if (map[COLUMNS[c][0]] == null && COLUMNS[c][1].indexOf(k) >= 0) { map[COLUMNS[c][0]] = i; return; }
      }
    });
    return map;
  }

  // Reads the product file. Returns { rows: [{ row, code, name, ... }] } or { error: 'text for staff' }.
  async function readProducts(file) {
    var name = (file.name || '').toLowerCase(), table;
    try {
      var buffer = await file.arrayBuffer();
      if (/\.xlsx$/.test(name)) table = await readXlsx(buffer);
      else if (/\.(csv|txt)$/.test(name)) table = readCsv(buffer);
      else if (/\.xls$/.test(name)) return { error: 'Questo è un file Excel vecchio (.xls): in Excel scegli "Salva con nome" e salva come .xlsx o .csv.' };
      else return { error: 'Serve un file .xlsx o .csv.' };
    } catch (e) {
      if (e && e.message === 'NO_UNZIP') return { error: 'Questo browser non riesce ad aprire i file .xlsx: salva il file come .csv e riprova.' };
      return { error: 'Non riesco a leggere il file: controlla che sia il file prodotti e riprova.' };
    }
    var headAt = -1, map = null;
    for (var i = 0; i < Math.min(10, table.length); i++) {
      var m = mapHeader(table[i].cells);
      if (m.name != null && (m.price != null || m.category != null)) { headAt = i; map = m; break; }
    }
    if (headAt < 0) return { error: 'Non trovo la riga con i titoli delle colonne (Nome prodotto, Categoria, Prezzo, Disponibile). Usa il modello.' };
    var missing = Object.keys(LABELS).filter(function (k) { return map[k] == null; }).map(function (k) { return LABELS[k]; });
    if (missing.length) return { error: 'Nel file mancano le colonne: ' + missing.join(', ') + '.' };
    var rows = [];
    for (var r = headAt + 1; r < table.length; r++) {
      var cells = table[r].cells, row = { row: table[r].n }, any = false;
      COLUMNS.forEach(function (c) {
        var v = map[c[0]] == null ? '' : String(cells[map[c[0]]] == null ? '' : cells[map[c[0]]]).trim();
        row[c[0]] = v;
        if (v) any = true;
      });
      if (any) rows.push(row);
    }
    if (!rows.length) return { error: 'Il file non contiene prodotti sotto la riga dei titoli.' };
    return { rows: rows };
  }

  function templateCsv() {
    var head = ['Codice', 'Nome prodotto', 'Marca', 'Categoria', 'Formato', 'Prezzo', 'Prezzo Ambassador', 'Disponibile',
      'Peso sacco kg', 'Razione giornaliera g', 'Descrizione breve', 'Nome file foto'];
    var example = ['1001', 'Crocchette adulto pollo', 'Marca esempio', 'Cibo', '12 kg', '54,90', '49,90', 'sì', '12', '250', 'Per cani adulti di taglia media', '1001.jpg'];
    return '﻿' + head.join(';') + '\r\n' + example.join(';') + '\r\n';
  }

  // ------------------------------------------------------------------ photos
  var IMAGE = /\.(jpe?g|png|webp)$/i;
  // Turns the chosen files (images and/or one .zip) into [{ name, blob }], plus the names it had to skip.
  async function collectPhotos(fileList) {
    var out = [], skipped = [];
    for (var i = 0; i < fileList.length; i++) {
      var f = fileList[i];
      if (/\.zip$/i.test(f.name)) {
        var entries;
        try { entries = unzip(await f.arrayBuffer()); } catch (e) { skipped.push(f.name); continue; }
        for (var k = 0; k < entries.length; k++) {
          var full = entries[k].name, base = full.split('/').pop();
          if (!base || base[0] === '.' || full.indexOf('__MACOSX/') === 0 || /\/$/.test(full)) continue;
          if (!IMAGE.test(base)) { skipped.push(base); continue; }
          try { out.push({ name: base, blob: new Blob([await entries[k].data()]) }); } catch (e) { skipped.push(base); }
        }
      } else if (IMAGE.test(f.name)) out.push({ name: f.name, blob: f });
      else skipped.push(f.name);
    }
    return { photos: out, skipped: skipped };
  }
  // Shrinks a photo to at most 1000 px and saves it as JPEG, so the shop loads fast on a phone.
  async function shrink(blob) {
    var bmp = await createImageBitmap(blob);
    var scale = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    if (bmp.close) bmp.close();
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) { if (b) resolve(b); else reject(new Error('BAD_IMAGE')); }, 'image/jpeg', 0.85);
    });
  }

  window.CDFiles = { readProducts: readProducts, templateCsv: templateCsv, collectPhotos: collectPhotos, shrink: shrink, unzip: unzip };
})();
