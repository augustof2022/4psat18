/*
 * Seat Finder search engine. Runs on the phone, no network.
 * - Any word order: "juan dela cruz" == "dela cruz juan".
 * - Partial words: "jua del" finds "Juan Dela Cruz".
 * - Forgiving: accents (ñ = n), dots, hyphens, "delacruz" = "dela cruz", one typo in longer words.
 */
(function (root) {
  'use strict';

  var TITLES = { atty: 1, dr: 1, dpa: 1, enp: 1, ceso: 1, jr: 1, sr: 1, ii: 1, iii: 1, iv: 1, mr: 1, mrs: 1, ms: 1, engr: 1, hon: 1, with: 1 };

  function fold(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  // Words of a text. Dots and apostrophes vanish ("Ma." -> "ma", "Fe'" -> "fe");
  // hyphenated words give both forms ("Gay-As" -> "gay", "as", "gayas").
  function words(s) {
    var f = fold(s).replace(/[.'’`]/g, '');
    var out = [];
    f.split(/[^a-z0-9-]+/).forEach(function (w) {
      if (!w) return;
      if (w.indexOf('-') >= 0) {
        var parts = w.split('-').filter(Boolean);
        parts.forEach(function (p) { out.push(p); });
        if (parts.length > 1) out.push(parts.join(''));
      } else out.push(w);
    });
    return out;
  }

  function queryWords(s) {
    return fold(s).replace(/[.'’`]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  }

  // Levenshtein distance with an early stop once it passes max.
  function within(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return false;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      var rowMin = i;
      for (j = 1; j <= b.length; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return false;
      prev = cur;
    }
    return prev[b.length] <= max;
  }

  function buildIndex(guests) {
    return guests.map(function (g) {
      var w = words(g.n);
      var core = w.filter(function (x) { return x.length > 1 && !TITLES[x] && !/^[ivx]+$/.test(x); });
      return {
        g: g,
        w: w,
        first: core[0] || w[0] || '',
        last: core[core.length - 1] || '',
        core: core,
        compact: w.filter(function (x) { return x.indexOf('-') < 0; }).join('')
      };
    });
  }

  // Score one query word against one name word. 0 = no match.
  function wordScore(q, w) {
    if (w === q) return 4;
    if (w.lastIndexOf(q, 0) === 0) return 3;               // prefix
    if (q.length >= 3 && w.indexOf(q) > 0) return 1.5;     // inside the word
    if (q.length >= 4) {
      var max = q.length >= 7 ? 2 : 1;
      if (within(q, w.slice(0, q.length), max) || within(q, w, max)) return 1; // typo
    }
    return 0;
  }

  // qw is sorted longest first, so "d dela cruz" lets "dela" claim its word before "d" does.
  function scoreEntry(e, qw, qcompact) {
    var used = {};
    var total = 0, matchedLong = 0;
    for (var i = 0; i < qw.length; i++) {
      var best = 0, bestJ = -1;
      for (var j = 0; j < e.w.length; j++) {
        if (used[j]) continue;
        var s = wordScore(qw[i], e.w[j]);
        if (s > best) { best = s; bestJ = j; }
      }
      if (!best) {
        // A lone initial that is not in the sheet ("juan c cruz" vs "JUAN CRUZ") never drops a guest.
        if (qw[i].length === 1) continue;
        // Words typed together or split differently: "delacruz", "dela cruz"
        if (qcompact.length >= 4 && e.compact.indexOf(qcompact) >= 0) return 2 * qw.length;
        return 0;
      }
      used[bestJ] = 1;
      total += best;
      if (qw[i].length > 1) matchedLong++;
    }
    if (!matchedLong) return 0;
    // Small boosts: typed a first or last name in full.
    for (var k = 0; k < qw.length; k++) {
      if (qw[k] === e.first || qw[k] === e.last) total += 0.75;
    }
    return total;
  }

  function search(index, query, limit) {
    var qw = queryWords(query);
    if (!qw.length) return [];
    var qcompact = qw.join('');
    qw = qw.slice().sort(function (a, b) { return b.length - a.length; });
    var hits = [];
    for (var i = 0; i < index.length; i++) {
      var s = scoreEntry(index[i], qw, qcompact);
      if (s > 0) hits.push({ e: index[i], s: s });
    }
    hits.sort(function (a, b) {
      return (b.s - a.s) || (a.e.w.length - b.e.w.length) || (a.e.g.id - b.e.g.id);
    });
    return hits.slice(0, limit || 30).map(function (h) { return h.e.g; });
  }

  // Same person listed twice (e.g. an awardee also seated with their region).
  function suffix(e) {
    for (var i = 0; i < e.w.length; i++) if (/^(jr|sr)$/.test(e.w[i]) && i > 0) return e.w[i];
    return '';
  }
  function samePerson(a, b) {
    var A = a.core, B = b.core;
    if (A.length < 2 || B.length < 2) return false;
    if (suffix(a) !== suffix(b)) return false; // "Juan Cruz Jr." is not "Juan Cruz"
    // Different middle initials = different people ("Ana B. Cruz" vs "Ana D. Cruz").
    // An initial still matches a full middle name ("Ana B. Cruz" vs "Ana Bello Cruz").
    var ia = a.w.filter(function (x) { return x.length === 1; });
    var ib = b.w.filter(function (x) { return x.length === 1; });
    var startsB = function (i) { return b.w.some(function (x) { return x.charAt(0) === i; }); };
    var startsA = function (i) { return a.w.some(function (x) { return x.charAt(0) === i; }); };
    if (ia.some(function (i) { return !startsB(i); }) || ib.some(function (i) { return !startsA(i); })) return false;
    var shared = 0;
    A.forEach(function (x) { if (B.indexOf(x) >= 0) shared++; });
    return shared >= 2 && shared === Math.min(A.length, B.length);
  }

  // Which query words matched where in the name, for bold highlighting.
  function highlightRanges(name, query) {
    var qw = queryWords(query);
    var f = fold(name);
    var ranges = [];
    var re = /[a-z0-9]+/g, m;
    while ((m = re.exec(f))) {
      for (var i = 0; i < qw.length; i++) {
        if (m[0].lastIndexOf(qw[i], 0) === 0) { ranges.push([m.index, m.index + qw[i].length]); break; }
      }
    }
    return ranges;
  }

  var api = { buildIndex: buildIndex, search: search, samePerson: samePerson, highlightRanges: highlightRanges, fold: fold, words: words };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SeatSearch = api;
})(this);
