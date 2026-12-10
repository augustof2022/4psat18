/* Seat Finder — app logic. Guest data lives in memory only (never saved on the phone). */
(function () {
  'use strict';

  var API = window.SEAT_API;
  var REFRESH_MS = 30000;      // poll while the app is on screen
  var STALE_MS = 120000;       // "updated" turns amber after 2 minutes without a good load
  var KEY_STORE = 'sf.passcode';
  var reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var $ = function (id) { return document.getElementById(id); };
  var gate = $('gate'), gateForm = $('gateForm'), pass = $('pass'), passErr = $('passErr'), passShow = $('passShow');
  var app = $('app'), q = $('q'), clearBtn = $('clearBtn'), results = $('results');
  var updatedEl = $('updated'), refreshBtn = $('refreshBtn'), installBtn = $('installBtn');

  var state = {
    key: localStorage.getItem(KEY_STORE) || '',
    data: null,          // { v, updated, guests, warning }
    index: null,
    lastOk: 0,
    error: '',           // network/server error on last refresh
    loading: false,
    pinned: null,        // { n, t, s } chosen by tapping a chip or row; cleared when the query changes
    shown: null,         // { n, t, s, g } guest on the card last render
    listKey: '',         // region/table of the list last render (for stagger)
    changedAt: null,     // "Seat changed hh:mm" for the shown guest
    tipClosed: false
  };

  // ---------- helpers ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function hhmm(d) { return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Manila' }); }
  function num(v) { var n = parseInt(v, 10); return isNaN(n) ? 9999 : n; }
  function bySeat(a, b) { return (num(a.t) - num(b.t)) || (num(a.s) - num(b.s)) || (a.id - b.id); }
  function sizeClass(v) { v = String(v || ''); return v.length > 6 ? ' long' : v.length > 3 ? ' mid' : ''; }
  function sameGuest(a, b) { return a && b && a.n === b.n && a.g === b.g; }

  // "ROSA LUZ - with TERESA LUZ" -> main "ROSA LUZ", extra "with TERESA LUZ"
  function splitName(n) {
    var m = /^(.*?)\s*[-–—]\s*(with\b.*)$/i.exec(n) || /^(.*?)\s*(\(\s*(?:with|\+).*)$/i.exec(n);
    return m && m[1] ? { main: m[1], extra: m[2] } : { main: n, extra: '' };
  }

  // ---------- network ----------
  function load(manual) {
    if (!API || state.loading) return Promise.resolve();
    state.loading = true;
    if (manual || !state.data) refreshBtn.classList.add('spin');
    var url = API + (API.indexOf('?') < 0 ? '?' : '&') + 'key=' + encodeURIComponent(state.key) + '&t=' + Date.now();
    return fetch(url, { cache: 'no-store', redirect: 'follow' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (res) {
        if (!res.ok) {
          if (res.error === 'bad_passcode') return lockOut('Wrong passcode. Try again.');
          if (res.error === 'event_over') return lockOut('The event has ended. The guest list is closed.');
          if (res.error === 'not_configured') throw new Error('The app is not set up yet (no passcode on the server).');
          throw new Error(res.detail || res.error || 'Server error');
        }
        localStorage.setItem(KEY_STORE, state.key);
        state.lastOk = Date.now();
        state.error = '';
        var changed = !state.data || state.data.v !== res.v || state.data.warning !== res.warning;
        if (changed) {
          state.data = { v: res.v, updated: res.updated, guests: res.guests || [], warning: res.warning || '' };
          state.index = SeatSearch.buildIndex(state.data.guests);
          render({ refresh: true });
        } else if (results.querySelector('.banner:not(.warn)')) {
          render({ refresh: true });
        }
      })
      .catch(function (err) {
        state.error = (navigator.onLine === false) ? 'offline' : String(err.message || err);
        render({ refresh: true });
      })
      .then(function () {
        state.loading = false;
        refreshBtn.classList.remove('spin');
        paintUpdated();
      });
  }

  function lockOut(msg) {
    localStorage.removeItem(KEY_STORE);
    state.key = ''; state.data = null; state.index = null;
    showGate(msg);
  }

  function paintUpdated() {
    if (!state.lastOk) { updatedEl.textContent = state.error ? 'not loaded' : 'updated –:–'; updatedEl.classList.toggle('stale', !!state.error); return; }
    updatedEl.textContent = 'updated ' + hhmm(new Date(state.lastOk));
    updatedEl.classList.toggle('stale', Date.now() - state.lastOk > STALE_MS);
  }

  // ---------- render ----------
  function render(opts) {
    opts = opts || {};
    var html = '';
    var query = q.value.trim();
    var letters = query.replace(/[^\p{L}\p{N}]/gu, '');

    if (state.data && state.data.warning) {
      html += '<div class="banner warn" role="status"><i class="dot"></i><span>The seat plan is being edited. Confirm seats at the desk.</span></div>';
    } else if (state.error && state.data) {
      html += '<div class="banner" role="status"><i class="dot"></i><span>' +
        (state.error === 'offline' ? 'Offline' : 'Can’t refresh') + ' · showing list from ' + hhmm(new Date(state.lastOk)) +
        '</span><button type="button" data-act="retry">Retry</button></div>';
    }
    if (!state.tipClosed && isIOS() && !isStandalone()) {
      html += '<p class="tip"><button type="button" data-act="tip" aria-label="Close tip">✕</button>' +
        'To install: tap <b>Share</b>, then <b>Add to Home Screen</b>.</p>';
    }

    if (!state.data) {
      if (state.error) {
        html += '<div class="center-msg"><p class="hint-main">Can’t load the guest list. Check signal.</p>' +
          '<p class="hint-sub">' + esc(state.error === 'offline' ? 'You are offline.' : state.error) + '</p>' +
          '<button type="button" class="btn-primary" data-act="retry">Retry</button></div>';
      } else {
        html += '<div class="sk sk-card"></div><div class="sk sk-row"></div><div class="sk sk-row" style="width:50%"></div>' +
          '<p class="hint-sub" role="status">Loading guest list…</p>';
      }
      return paint(html, null, '');
    }

    var guests = state.data.guests;
    if (!guests.length) return paint(html + '<p class="hint-main">The guest list is empty.</p>', null, '');

    if (letters.length < 2) {
      if (letters.length === 1) {
        html += '<div class="hint fade-in"><p class="hint-main">Type one more letter.</p></div>';
      } else {
        var tables = {};
        guests.forEach(function (g) { if (g.t) tables[g.t] = 1; });
        html += '<div class="hint fade-in"><p class="hint-main">Type any part of a name.</p>' +
          '<p class="hint-sub">Any order works: “cruz juan”.</p>' +
          '<p class="hint-sub">' + guests.length.toLocaleString() + ' guests · ' + Object.keys(tables).length + ' tables</p></div>';
      }
      state.shown = null; state.pinned = null;
      return paint(html, null, '');
    }

    var hits = SeatSearch.search(state.index, query, 200);
    if (!hits.length) {
      state.shown = null;
      html += '<div class="hint fade-in"><p class="hint-main">No guest matches “' + esc(query) + '”.</p>' +
        '<p class="hint-sub">Check the spelling, or try the last name only.</p></div>';
      return paint(html, null, '');
    }

    // Best guest: the pinned one (if still on the list) or the top match.
    var best = null;
    if (state.pinned) {
      best = guests.filter(function (g) { return g.n === state.pinned.n && g.g === state.pinned.g; })
        .sort(function (a, b) { return (a.t === state.pinned.t ? -1 : 0) - (b.t === state.pinned.t ? -1 : 0); })[0] || null;
      if (!best) state.pinned = null;
    }
    if (!best) best = hits[0];

    // Seat changed since this guest was last on the card?
    var prev = state.shown;
    var flash = { t: false, s: false };
    if (opts.refresh && sameGuest(prev, best) && (prev.t !== best.t || prev.s !== best.s)) {
      flash.t = prev.t !== best.t; flash.s = prev.s !== best.s;
      state.changedAt = hhmm(new Date());
    } else if (!sameGuest(prev, best)) {
      state.changedAt = null;
    }
    var cardAnim = !prev ? 'enter' : (sameGuest(prev, best) ? '' : 'switch');
    state.shown = { n: best.n, t: best.t, s: best.s, g: best.g };

    var idx = state.index;
    var twins = guests.filter(function (g) { return g.id !== best.id && SeatSearch.samePerson(idx[g.id], idx[best.id]); });
    var nm = splitName(best.n);

    html += '<article class="card ' + cardAnim + '"><div class="card-body">' +
      (best.g ? '<p class="card-section">' + esc(best.g) + '</p>' : '') +
      '<h2 class="card-name">' + esc(nm.main) + '</h2>' +
      (nm.extra ? '<p class="card-with">' + esc(nm.extra) + '</p>' : '') +
      '<div class="ts">' +
        '<div class="ts-box' + (flash.t ? ' flash' : '') + '"><span class="ts-label">TABLE</span><span class="ts-val' + sizeClass(best.t) + '">' + esc(best.t || '—') + '</span></div>' +
        '<div class="ts-box' + (flash.s ? ' flash' : '') + '"><span class="ts-label">SEAT</span><span class="ts-val' + sizeClass(best.s) + '">' + esc(best.s || '—') + '</span></div>' +
      '</div>' +
      '<p class="card-region">' + esc(best.r || 'No region listed') + '</p>' +
      (best.d ? '<p class="card-desig">' + esc(best.d) + '</p>' : '') +
      (best.x ? '<p class="card-note"><b>!</b><span>This seat may be wrong in the sheet. Confirm it at the desk.</span></p>' : '') +
      (twins.length ? '<p class="card-note"><b>' + (twins.length + 1) + '×</b><span>Also listed at ' + twins.map(function (t) {
        return 'Table ' + esc(t.t || '—') + ' · Seat ' + esc(t.s || '—');
      }).join(', ') + '. Check which seat applies.</span></p>' : '') +
      (state.changedAt ? '<p class="card-note"><b>↻</b><span>Seat changed ' + esc(state.changedAt) + '</span></p>' : '') +
      '</div></article>';

    // Other matches
    var others = hits.filter(function (g) { return g.id !== best.id; });
    if (others.length) {
      var shownChips = others.slice(0, 15);
      html += '<section class="others"><p class="label">Other matches (' + others.length + ')</p><div class="chips">' +
        shownChips.map(function (g) {
          return '<button type="button" class="chip press" data-id="' + g.id + '">' + esc(splitName(g.n).main) +
            '<small>T' + esc(g.t || '—') + '·S' + esc(g.s || '—') + '</small></button>';
        }).join('') +
        (others.length > 15 ? '<span class="chip more">+' + (others.length - 15) + ' more · type more letters</span>' : '') +
        '</div></section>';
    }

    // Colleagues: same region, or table-mates when there is no region.
    var list = [], head = '', listKey = '';
    if (best.r) {
      list = guests.filter(function (g) { return g.r === best.r && g.id !== best.id; }).sort(bySeat);
      head = 'Also from ' + best.r + ' · ' + list.length;
      listKey = 'r:' + best.r;
    } else if (best.t) {
      list = guests.filter(function (g) { return g.t === best.t && g.id !== best.id; }).sort(bySeat);
      head = 'Same table · ' + list.length;
      listKey = 't:' + best.t;
    }
    if (head) {
      html += '<div class="list-head"><p class="label">' + esc(head) + '</p>' +
        (list.length ? '<div class="list-cols" aria-hidden="true"><span>TABLE</span><span>SEAT</span><span>NAME</span></div>' : '') + '</div>';
      if (list.length) {
        html += '<ul class="list">' + list.map(function (g) {
          var same = best.t && g.t === best.t;
          return '<li><button type="button" class="row press' + (same ? ' same' : '') + '" data-id="' + g.id + '">' +
            '<span class="t">' + esc(g.t || '—') + '</span><span class="s">' + esc(g.s || '—') + '</span>' +
            '<span class="nm"><b>' + esc(splitName(g.n).main) + (same ? '<span class="tag">same table</span>' : '') + '</b>' +
            (g.d ? '<small>' + esc(g.d) + '</small>' : '') + '</span></button></li>';
        }).join('') + '</ul>';
      } else {
        html += '<p class="hint-sub">No one else listed.</p>';
      }
    }
    paint(html, listKey, opts.refresh ? 'refresh' : '');
  }

  function paint(html, listKey, mode) {
    results.innerHTML = html;
    // Stagger the first 8 list rows only when the list itself changes (not on refresh).
    if (listKey && listKey !== state.listKey && mode !== 'refresh' && !reduceMotion) {
      var rows = results.querySelectorAll('.row');
      for (var i = 0; i < rows.length && i < 8; i++) {
        rows[i].classList.add('in');
        rows[i].style.animationDelay = (i * 20) + 'ms';
      }
    }
    if (mode === 'refresh') {
      // Do not replay the card animation on a silent refresh.
      var card = results.querySelector('.card');
      if (card && !card.querySelector('.flash')) card.classList.remove('enter', 'switch');
    }
    state.listKey = listKey || '';
  }

  // ---------- events ----------
  q.addEventListener('input', function () {
    state.pinned = null;
    clearBtn.hidden = !q.value;
    render();
  });
  q.addEventListener('focus', function () {
    // Tap the box after a search: the old name is selected, so typing replaces it.
    if (q.value) setTimeout(function () { try { q.select(); } catch (e) {} }, 0);
  });
  q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); q.blur(); } });
  clearBtn.addEventListener('click', function () {
    q.value = ''; clearBtn.hidden = true; state.pinned = null; q.focus(); render();
  });

  results.addEventListener('click', function (e) {
    var el = e.target.closest('[data-id],[data-act]');
    if (!el) return;
    if (el.dataset.act === 'retry') return load(true);
    if (el.dataset.act === 'tip') { state.tipClosed = true; try { sessionStorage.setItem('sf.tip', '1'); } catch (x) {} return render(); }
    var g = state.data && state.data.guests[+el.dataset.id];
    if (!g) return;
    state.pinned = { n: g.n, t: g.t, s: g.s, g: g.g };
    render();
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  });

  refreshBtn.addEventListener('click', function () { load(true); });

  // Passcode
  passShow.addEventListener('click', function () {
    var show = pass.type === 'password';
    pass.type = show ? 'text' : 'password';
    passShow.setAttribute('aria-pressed', String(show));
    passShow.setAttribute('aria-label', show ? 'Hide passcode' : 'Show passcode');
  });
  gateForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = pass.value.trim();
    if (!v) { pass.focus(); return; }
    state.key = v;
    // Open the search screen now (inside the tap, so iOS opens the keyboard);
    // a wrong passcode sends the user back with a message.
    gate.classList.add('leaving');
    showApp(true);
    q.focus();
    load();
  });

  function showGate(msg) {
    app.hidden = true;
    gate.hidden = false;
    gate.classList.remove('leaving');
    passErr.textContent = msg || '';
    pass.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (msg) {
      gateForm.classList.remove('shake'); void gateForm.offsetWidth;
      if (!reduceMotion) gateForm.classList.add('shake');
      pass.select();
    }
  }
  function showApp(animate) {
    gate.hidden = true;
    app.hidden = false;
    if (animate && !reduceMotion) { app.classList.remove('entering'); void app.offsetWidth; app.classList.add('entering'); }
    render();
  }

  // Refresh loop: every 30 s while on screen, and at once when the app comes back.
  setInterval(function () { if (!document.hidden && state.key && gate.hidden) load(); }, REFRESH_MS);
  setInterval(paintUpdated, 15000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state.key && gate.hidden && Date.now() - state.lastOk > 15000) load();
  });
  window.addEventListener('online', function () { if (state.key && gate.hidden) load(); });

  // Install (Android / desktop Chrome)
  var deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; installBtn.hidden = false; });
  installBtn.addEventListener('click', function () {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(function () { deferredPrompt = null; installBtn.hidden = true; });
  });
  window.addEventListener('appinstalled', function () { installBtn.hidden = true; });
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function isStandalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
  try { state.tipClosed = sessionStorage.getItem('sf.tip') === '1'; } catch (x) {}

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  // Start
  if (!API) {
    document.body.innerHTML = '<p style="padding:24px">Setup needed: add the Apps Script /exec URL to config.js.</p>';
  } else if (state.key) {
    showApp(false);
    load();
  } else {
    showGate('');
  }
})();
