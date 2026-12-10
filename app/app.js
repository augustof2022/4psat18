/* Seat Finder — app logic. Guest data lives in memory only (never saved on the phone). */
(function () {
  'use strict';

  var API = window.SEAT_API;
  var REFRESH_MS = 30000;      // poll while the app is on screen
  var STALE_MS = 120000;       // "updated" turns amber after 2 minutes without a good load
  var FETCH_TIMEOUT_MS = 12000;
  var KEY_STORE = 'sf.passcode';
  var reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var $ = function (id) { return document.getElementById(id); };
  var gate = $('gate'), gateForm = $('gateForm'), pass = $('pass'), passErr = $('passErr'), passShow = $('passShow');
  var app = $('app'), q = $('q'), clearBtn = $('clearBtn'), results = $('results'), sr = $('sr');
  var updatedEl = $('updated'), refreshBtn = $('refreshBtn'), installBtn = $('installBtn');

  var state = {
    key: localStorage.getItem(KEY_STORE) || '',
    data: null,          // { v, updated, guests, warning }
    index: null,
    lastOk: 0,
    error: '',           // network/server error on last refresh
    loading: false,
    pinned: null,        // { n, t, s, g } chosen by tapping a chip or row; cleared when the query changes
    shown: null,         // { n, t, s, g } guest on the card last render
    shownQuery: '',      // query that produced the card
    listKey: '',         // region/table of the list last render (for stagger)
    changedAt: null,     // "Seat changed hh:mm" for the shown guest
    lost: false,         // the guest on the card disappeared on refresh
    paintedQ: null,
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
  function keyOf(g) { return g ? { n: g.n, t: g.t, s: g.s, g: g.g } : null; }

  // Find a guest again after a refresh: exact row first, then same name + section, then same name.
  function findAgain(k) {
    if (!k || !state.data) return null;
    var gs = state.data.guests;
    var by = function (f) { for (var i = 0; i < gs.length; i++) if (f(gs[i])) return gs[i]; return null; };
    return by(function (g) { return g.n === k.n && g.t === k.t && g.s === k.s; }) ||
      by(function (g) { return g.n === k.n && g.g === k.g; }) ||
      by(function (g) { return g.n === k.n; });
  }

  // "ROSA LUZ - with TERESA LUZ" -> main "ROSA LUZ", extra "with TERESA LUZ"
  function splitName(n) {
    var m = /^(.*?)\s*[-–—]\s*(with\b.*)$/i.exec(n) || /^(.*?)\s*(\(\s*(?:with|\+).*)$/i.exec(n);
    return m && m[1] ? { main: m[1], extra: m[2] } : { main: n, extra: '' };
  }

  // ---------- network ----------
  function load(manual) {
    if (!API || state.loading) return Promise.resolve();
    state.loading = true;
    if (manual || !state.data) {
      refreshBtn.classList.add('spin');
      if (reduceMotion) setStatus('', 'Updating…');
    }
    var url = API + (API.indexOf('?') < 0 ? '?' : '&') + 'key=' + encodeURIComponent(state.key) + '&t=' + Date.now();
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, FETCH_TIMEOUT_MS) : null;
    return fetch(url, { cache: 'no-store', redirect: 'follow', signal: ctrl ? ctrl.signal : undefined })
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
        var hadError = !!state.error;
        state.error = '';
        var changed = !state.data || state.data.v !== res.v || state.data.warning !== (res.warning || '');
        if (changed) {
          state.data = { v: res.v, updated: res.updated, guests: res.guests || [], warning: res.warning || '' };
          state.index = SeatSearch.buildIndex(state.data.guests);
          render({ refresh: true });
        } else if (hadError) {
          render({ refresh: true });
        }
      })
      .catch(function (err) {
        state.error = (navigator.onLine === false) ? 'offline' :
          (err && err.name === 'AbortError') ? 'The list took too long to load.' : String((err && err.message) || err);
        render({ refresh: true });
      })
      .then(function () {
        if (timer) clearTimeout(timer);
        state.loading = false;
        refreshBtn.classList.remove('spin');
        paintUpdated();
        checkVersion();
      });
  }

  function lockOut(msg) {
    localStorage.removeItem(KEY_STORE);
    state.key = ''; state.data = null; state.index = null; state.shown = null; state.pinned = null;
    showGate(msg);
  }

  // Guest list status pill: green "Live" when the sheet loaded in the last 2 minutes
  // (it reloads every 30 s); amber when staff should refresh or confirm at the desk.
  var updatedTxt = $('updatedTxt');
  function setStatus(kind, text) {
    updatedEl.classList.toggle('live', kind === 'live');
    updatedEl.classList.toggle('stale', kind === 'stale');
    updatedTxt.textContent = text;
  }
  function paintUpdated() {
    if (!state.lastOk) return setStatus(state.error ? 'stale' : '', state.error ? 'Not loaded · tap' : 'Connecting…');
    var t = hhmm(new Date(state.lastOk));
    if (state.error === 'offline') return setStatus('stale', 'Offline · ' + t);
    if (state.error) return setStatus('stale', 'Refresh needed · ' + t);
    if (Date.now() - state.lastOk > STALE_MS) return setStatus('stale', 'Refresh needed · ' + t);
    if (state.data && state.data.warning) return setStatus('stale', 'Check desk · ' + t);
    setStatus('live', 'Live · ' + t);
  }

  // ---------- app version ----------
  // Each deploy stamps version.js (this copy) and version.json (the newest on the server).
  // If they differ, a newer app is out: offer a one-tap update.
  var MY_VER = (window.SEAT_VERSION && window.SEAT_VERSION.v) || 'dev';
  var MY_BUILT = (window.SEAT_VERSION && window.SEAT_VERSION.built) || '';
  Array.prototype.forEach.call(document.querySelectorAll('.js-ver'), function (el) {
    el.textContent = el.closest('.gate-ver') ? 'App ' + MY_VER + (MY_BUILT ? ' · ' + MY_BUILT : '') : MY_VER;
  });
  var verCheckedAt = 0;
  var updateBar = $('updateBar'), updateTxt = $('updateTxt');
  function checkVersion(force) {
    if (MY_VER === 'dev' || !window.fetch) return;
    if (!force && Date.now() - verCheckedAt < 60000) return;
    verCheckedAt = Date.now();
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.v || j.v === 'dev' || j.v === MY_VER) return;
        updateTxt.textContent = 'New version ' + j.v + ' is ready';
        updateBar.hidden = false;
      })
      .catch(function () {});
  }
  $('updateBtn').addEventListener('click', function () { location.reload(); });
  updatedEl.addEventListener('click', function () { load(true); checkVersion(true); });

  // ---------- render ----------
  function render(opts) {
    opts = opts || {};
    var html = '';
    var query = q.value.trim();
    var letters = query.replace(/[^\p{L}\p{N}]/gu, '');

    var w = state.data && state.data.warning;
    if (w === 'sheet_changed') {
      html += '<div class="banner warn" role="status"><i class="dot"></i><span>The seat plan is being edited. Confirm seats at the desk.</span></div>';
    } else if (w === 'read_failed') {
      html += '<div class="banner warn" role="status"><i class="dot"></i><span>Can’t read the sheet right now. Showing the last good list.</span></div>';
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
      state.shown = null; state.pinned = null; state.lost = false;
      return paint(html, null, '');
    }

    var hits = SeatSearch.search(state.index, query, 200);

    // Which guest goes on the card?
    // 1) one the user tapped; 2) on a silent refresh, the guest already on the card;
    // 3) otherwise the top match.
    var best = null, prev = state.shown;
    if (state.pinned) {
      best = findAgain(state.pinned);
      if (!best) state.pinned = null;
    }
    if (!best && opts.refresh && prev && state.shownQuery === query) {
      best = findAgain(prev);
      state.lost = !best;
    } else if (!opts.refresh) {
      state.lost = false;
    }
    if (!best) best = hits[0] || null;

    if (!best) {
      state.shown = null;
      html += '<div class="hint fade-in"><p class="hint-main">No guest matches “' + esc(query) + '”.</p>' +
        '<p class="hint-sub">Check the spelling, or try the last name only.</p></div>';
      announce('No guest matches ' + query);
      return paint(html, null, '');
    }

    // Seat changed since this guest was last on the card?
    var same = prev && prev.n === best.n && prev.g === best.g;
    var flash = { t: false, s: false };
    if (opts.refresh && same && (prev.t !== best.t || prev.s !== best.s)) {
      flash.t = prev.t !== best.t; flash.s = prev.s !== best.s;
      state.changedAt = hhmm(new Date());
    } else if (!same) {
      state.changedAt = null;
    }
    var cardAnim = !prev ? 'enter' : (same ? '' : 'switch');
    state.shown = keyOf(best);
    state.shownQuery = query;

    var idx = state.index;
    var twins = guests.filter(function (g) { return g.id !== best.id && SeatSearch.samePerson(idx[g.id], idx[best.id]); });
    var nm = splitName(best.n);

    html += '<article class="card ' + cardAnim + '"><div class="card-body">' +
      (best.g ? '<p class="card-section">' + esc(best.g) + '</p>' : '') +
      '<h2 class="card-name">' + esc(nm.main) + '</h2>' +
      (nm.extra ? '<p class="card-with">' + esc(nm.extra) + '</p>' : '') +
      '<div class="ts">' +
        (best.t && window.SeatFloor && SeatFloor.find(best.t)
          ? '<button type="button" class="ts-box press' + (flash.t ? ' flash' : '') + '" data-act="map" data-table="' + esc(best.t) + '" aria-label="Table ' + esc(best.t) + ', show on map">' +
            '<span class="ts-label">TABLE</span><span class="ts-val' + sizeClass(best.t) + '">' + esc(best.t) + '</span><span class="ts-map">Show on map ›</span></button>'
          : '<div class="ts-box' + (flash.t ? ' flash' : '') + '"><span class="ts-label">TABLE</span><span class="ts-val' + sizeClass(best.t) + '">' + esc(best.t || '—') + '</span></div>') +
        '<div class="ts-box' + (flash.s ? ' flash' : '') + '"><span class="ts-label">SEAT</span><span class="ts-val' + sizeClass(best.s) + '">' + esc(best.s || '—') + '</span></div>' +
      '</div>' +
      '<p class="card-region">' + esc(best.r || 'No region listed') + '</p>' +
      (best.d ? '<p class="card-desig">' + esc(best.d) + '</p>' : '') +
      (state.lost ? '<p class="card-note"><b>!</b><span>The list changed and the guest you had open is no longer there. Check this is the right person.</span></p>' : '') +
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
          return '<button type="button" class="chip press" data-id="' + g.id + '"><span class="chip-nm">' + esc(splitName(g.n).main) +
            '</span><small>T' + esc(g.t || '—') + '·S' + esc(g.s || '—') + '</small></button>';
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
        var tagSame = listKey.charAt(0) === 'r' && best.t;
        html += '<ul class="list">' + list.map(function (g) {
          var atTable = tagSame && g.t === best.t;
          return '<li><button type="button" class="row press' + (atTable ? ' same' : '') + '" data-id="' + g.id + '">' +
            (g.t ? '<span class="t" role="button" tabindex="0" data-map="' + esc(g.t) + '" aria-label="Table ' + esc(g.t) + ', show on map">' + esc(g.t) + '</span>'
                 : '<span class="t">—</span>') +
            '<span class="s">' + esc(g.s || '—') + '</span>' +
            '<span class="nm"><b>' + esc(splitName(g.n).main) + '</b>' +
            (atTable ? '<span class="tag">same table</span>' : '') +
            (g.d ? '<small>' + esc(g.d) + '</small>' : '') + '</span></button></li>';
        }).join('') + '</ul>';
      } else {
        html += '<p class="hint-sub">No one else listed.</p>';
      }
    }
    // Remember who is on the card and where their colleagues sit, for the map.
    state.mapGuest = nm.main;
    state.mapMates = {};
    list.forEach(function (g) { if (g.t && g.t !== best.t) state.mapMates[g.t] = true; });
    state.mapAlt = {};
    twins.forEach(function (g) { if (g.t && g.t !== best.t) state.mapAlt[g.t] = true; });
    announce(nm.main + ', table ' + (best.t || 'not listed') + ', seat ' + (best.s || 'not listed'));
    paint(html, listKey, opts.refresh ? 'refresh' : '');
  }

  var lastAnnounce = '';
  function announce(text) {
    if (text === lastAnnounce) return;
    lastAnnounce = text;
    sr.textContent = text;
  }

  function paint(html, listKey, mode) {
    // Keep the chip row where it was when the same query re-renders (tap, refresh).
    var oc = results.querySelector('.chips');
    var sl = oc ? oc.scrollLeft : 0;
    var keepChips = oc && q.value === state.paintedQ;

    results.innerHTML = html;

    var nc = results.querySelector('.chips');
    if (nc && keepChips) { nc.style.animation = 'none'; nc.scrollLeft = sl; }
    state.paintedQ = q.value;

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
      var hint = results.querySelector('.fade-in');
      if (hint) hint.classList.remove('fade-in');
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
    if (q.value) setTimeout(function () { try { q.setSelectionRange(0, q.value.length); } catch (e) { try { q.select(); } catch (x) {} } }, 0);
  });
  q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); q.blur(); } });
  clearBtn.addEventListener('click', function () {
    q.value = ''; clearBtn.hidden = true; state.pinned = null; q.focus(); render();
  });

  results.addEventListener('click', function (e) {
    var mapEl = e.target.closest('[data-map]');
    if (mapEl) {
      e.stopPropagation();
      var rowGuest = state.data && state.data.guests[+mapEl.closest('[data-id]').dataset.id];
      return openMap(mapEl.dataset.map, rowGuest ? splitName(rowGuest.n).main : '');
    }
    var el = e.target.closest('[data-id],[data-act]');
    if (!el) return;
    if (el.dataset.act === 'map') return openMap(el.dataset.table, state.mapGuest);
    if (el.dataset.act === 'retry') return load(true);
    if (el.dataset.act === 'tip') { state.tipClosed = true; try { sessionStorage.setItem('sf.tip', '1'); } catch (x) {} return render(); }
    var g = state.data && state.data.guests[+el.dataset.id];
    if (!g) return;
    state.pinned = keyOf(g);
    render();
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  });

  refreshBtn.addEventListener('click', function () { load(true); });

  // ---------- table map ----------
  var mapEl = $('map'), mapView = $('mapView'), mapTitle = $('mapTitle'), mapDir = $('mapDir'),
      mapWho = $('mapWho'), mapZoom = $('mapZoom'), mapClose = $('mapClose');
  var mapState = { open: false, table: '', zoomed: true, pushed: false };

  function openMap(tableId, who) {
    if (!window.SeatFloor) return;
    var t = SeatFloor.find(tableId);
    mapState.table = String(tableId);
    mapState.home = t;
    mapState.who = who || '';
    mapState.scale = t ? ZOOM_DEFAULT : ZOOM_MIN;
    mapState.zoomed = !!t;
    mapTitle.textContent = 'Table ' + tableId;
    mapDir.textContent = t ? SeatFloor.directions(t) : 'Table ' + tableId + ' is not on the map yet. Ask at the desk.';
    mapWho.textContent = who ? 'For ' + who : '';
    drawMap(t);
    if (!mapState.open) {
      mapState.open = true;
      mapEl.hidden = false;
      document.body.style.overflow = 'hidden';
      try { history.pushState({ seatMap: 1 }, ''); mapState.pushed = true; } catch (x) { mapState.pushed = false; }
      mapClose.focus({ preventScroll: true });
    }
    centerOnTarget(t);
  }

  // Zoom: 1 = whole room fits the width; 2 = default close-up; pinch between 1 and 4.
  var ZOOM_MIN = 1, ZOOM_DEFAULT = 2, ZOOM_MAX = 4;
  mapState.scale = ZOOM_DEFAULT;

  function setScale(s, fx, fy) {
    var svgEl = mapView.querySelector('svg');
    if (!svgEl) return;
    s = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, s));
    var old = mapState.scale;
    // keep the point under the fingers (fx, fy, relative to the map box) still
    if (fx == null) { fx = mapView.clientWidth / 2; fy = mapView.clientHeight / 2; }
    var px = mapView.scrollLeft + fx, py = mapView.scrollTop + fy;
    var oldH = svgEl.getBoundingClientRect().height;
    mapState.scale = s;
    mapState.zoomed = s > 1.01;
    mapView.classList.toggle('zoomed', mapState.zoomed);
    svgEl.style.width = (s * 100) + '%';
    svgEl.style.maxWidth = 'none';
    var r = s / old;
    var newH = svgEl.getBoundingClientRect().height;
    mapView.scrollLeft = px * r - fx;
    mapView.scrollTop = oldH ? py * (newH / oldH) - fy : 0;
    mapZoom.textContent = mapState.zoomed ? 'Whole room' : 'Zoom in';
  }

  function drawMap(t) {
    mapView.innerHTML = SeatFloor.svg(t, state.mapMates || {}, mapState.home, state.mapAlt || {});
    var svgEl = mapView.querySelector('svg');
    svgEl.style.width = (mapState.scale * 100) + '%';
    svgEl.style.maxWidth = 'none';
    mapView.classList.toggle('zoomed', mapState.zoomed);
    mapZoom.textContent = mapState.zoomed ? 'Whole room' : 'Zoom in';
    mapZoom.hidden = !t;
  }

  // Pinch with two fingers (phones), pinch on a trackpad or Ctrl + wheel (computers).
  var pinch = null;
  function touchDist(e) {
    var a = e.touches[0], b = e.touches[1];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }
  mapView.addEventListener('touchstart', function (e) {
    if (e.touches.length === 2) pinch = { d0: touchDist(e) || 1, s0: mapState.scale };
  }, { passive: true });
  mapView.addEventListener('touchmove', function (e) {
    if (!pinch || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    var rect = mapView.getBoundingClientRect();
    var fx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
    var fy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
    setScale(pinch.s0 * touchDist(e) / pinch.d0, fx, fy);
  }, { passive: false });
  mapView.addEventListener('touchend', function (e) { if (e.touches.length < 2) pinch = null; });
  mapView.addEventListener('touchcancel', function () { pinch = null; });
  mapView.addEventListener('wheel', function (e) {
    if (!e.ctrlKey) return; // plain wheel = scroll
    e.preventDefault();
    var rect = mapView.getBoundingClientRect();
    setScale(mapState.scale * Math.exp(-e.deltaY * 0.01), e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });
  // iPhone Safari: stop the whole page from zooming while the map is open
  ['gesturestart', 'gesturechange'].forEach(function (ev) {
    mapEl.addEventListener(ev, function (e) { e.preventDefault(); });
  });

  function centerOnTarget(t) {
    if (!t || !mapState.zoomed) { mapView.scrollTo(0, 0); return; }
    requestAnimationFrame(function () {
      var svgEl = mapView.querySelector('svg');
      if (!svgEl) return;
      var k = svgEl.clientWidth / SeatFloor.W;
      mapView.scrollTo({
        left: t.x * k - mapView.clientWidth / 2,
        top: t.y * k - mapView.clientHeight / 2,
        behavior: 'auto'
      });
    });
  }

  function closeMap(fromHistory) {
    if (!mapState.open) return;
    mapState.open = false;
    mapEl.hidden = true;
    document.body.style.overflow = '';
    if (!fromHistory && mapState.pushed) { mapState.pushed = false; history.back(); }
    mapState.pushed = false;
  }

  mapZoom.addEventListener('click', function () {
    var t = SeatFloor.find(mapState.table);
    mapState.scale = mapState.zoomed ? ZOOM_MIN : ZOOM_DEFAULT;
    mapState.zoomed = mapState.scale > 1.01;
    drawMap(t);
    centerOnTarget(t);
  });
  mapClose.addEventListener('click', function () { closeMap(false); });
  mapEl.addEventListener('click', function (e) {
    if (e.target.closest('[data-act="close-map"]')) return closeMap(false);
    var g = e.target.closest('[data-table]');
    if (g) { // tap another table on the map to look at it
      var t = SeatFloor.find(g.getAttribute('data-table'));
      var h = mapState.home;
      mapState.table = t.id;
      mapTitle.textContent = 'Table ' + t.id;
      mapDir.textContent = SeatFloor.directions(t);
      mapWho.textContent = !h ? '' : (t.id === h.id ? (mapState.who ? 'For ' + mapState.who : '')
        : 'Guest is at Table ' + h.id + ' (tap it to go back)');
      var keep = { l: mapView.scrollLeft, t: mapView.scrollTop };
      drawMap(t);
      mapView.scrollLeft = keep.l; mapView.scrollTop = keep.t;
    }
  });
  window.addEventListener('popstate', function () { if (mapState.open) closeMap(true); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && mapState.open) closeMap(false); });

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
