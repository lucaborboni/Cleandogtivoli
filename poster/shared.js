/* Clean Dog Club · shop materials: the QR code and the drawings used on every piece. Needs qrcode.js. */
(function () {
  var q = qrcode(0, 'Q');
  q.addData('https://club.cleandogtivoli.com');
  q.make();
  var n = q.getModuleCount(), parts = [];
  for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) parts.push('M' + c + ' ' + r + 'h1v1h-1z');
  var qr = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ' + (n + 2) + ' ' + (n + 2) + '" shape-rendering="crispEdges"><rect x="-1" y="-1" width="' + (n + 2) + '" height="' + (n + 2) + '" fill="#fff"/><path fill="#0B1533" d="' + parts.join('') + '"/></svg>';

  var paw = '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><ellipse cx="22" cy="42" rx="10" ry="13" transform="rotate(-18 22 42)"/><ellipse cx="40" cy="24" rx="10" ry="14" transform="rotate(-6 40 24)"/><ellipse cx="61" cy="24" rx="10" ry="14" transform="rotate(6 61 24)"/><ellipse cx="79" cy="42" rx="10" ry="13" transform="rotate(18 79 42)"/><path d="M50 46c14 0 27 14 27 27 0 9-7 13-14 13-5 0-9-3-13-3s-8 3-13 3c-7 0-14-4-14-13 0-13 13-27 27-27z"/></svg>';

  // A happy dog with foam on its head, looking over an edge. Line drawing in the style of the shop's logo.
  var dog = '<svg viewBox="0 0 220 190" xmlns="http://www.w3.org/2000/svg" fill="#fff" stroke="#2A3EB1" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M58 62C30 50 10 78 22 118c8 20 28 14 34-8z"/><path d="M162 62c28-12 48 16 36 56-8 20-28 14-34-8z"/>' +
    '<path d="M110 40c38 0 62 26 62 64 0 40-26 66-62 66s-62-26-62-66c0-38 24-64 62-64z"/>' +
    '<circle cx="84" cy="40" r="15"/><circle cx="110" cy="30" r="19"/><circle cx="137" cy="41" r="14"/><circle cx="62" cy="52" r="9"/>' +
    '<ellipse cx="110" cy="128" rx="30" ry="24"/>' +
    '<path d="M100 146q10 22 20 0z" fill="#F7931E" stroke="#2A3EB1" stroke-width="4"/>' +
    '<path d="M110 122v12M110 134c-6 9-17 8-21-1M110 134c6 9 17 8 21-1" fill="none"/>' +
    '<ellipse cx="110" cy="116" rx="12" ry="8.5" fill="#2A3EB1"/>' +
    '<circle cx="86" cy="94" r="6.5" fill="#2A3EB1" stroke="none"/><circle cx="134" cy="94" r="6.5" fill="#2A3EB1" stroke="none"/>' +
    '<circle cx="88" cy="92" r="2" fill="#fff" stroke="none"/><circle cx="136" cy="92" r="2" fill="#fff" stroke="none"/>' +
    '<path d="M74 80q10-8 20-3M146 80q-10-8-20-3" fill="none" stroke-width="4"/>' +
    '</svg>';

  function fill(sel, html) { Array.prototype.forEach.call(document.querySelectorAll(sel), function (el) { el.innerHTML = html; }); }
  fill('.qrbox', qr); fill('.pawico', paw); fill('.dog', dog);
})();
