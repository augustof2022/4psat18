/**
 * 4Ps at 18 · Seat Finder — data feed.
 *
 * Reads the seat plan LIVE from the Google Sheet and returns it as JSON
 * to the PWA (app/ folder, hosted on GitHub Pages). Read-only: never writes to the sheet.
 *
 * Script Properties (Project Settings > Script properties):
 *   PASSCODE   (required) event passcode staff type once per phone. Not case-sensitive.
 *   END_DATE   (optional) YYYY-MM-DD. After this day the feed returns nothing.
 *   SHEET_ID   (optional) override the sheet below.
 *   SHEET_NAME (optional) override the tab name below.
 *
 * Sheet layout (Sheet1): headings "Tables", "Chair No.", "Name", "Designation", "REGION"
 * (found by heading text; falls back to columns B..F).
 * - The table number is only on the first row of a table; rows below inherit it.
 * - A row with text in the Tables column but no name is a section heading
 *   (e.g. "REGIONAL DIRECTORS"); it resets the table number.
 * - When Region is blank and Designation looks like a region (Regional Directors /
 *   Coordinators), Designation is used as the region.
 * - Rows whose seat cannot be trusted are flagged x=1; the app says "confirm at the desk".
 */

var DEFAULT_SHEET_ID = '1GG0QcaNFBiFVgG9H71x8b5s1emOhaXf9qTamuVnYOFk';
var DEFAULT_SHEET_NAME = 'Sheet1';
var CACHE_SECONDS = 15; // phones poll every 30 s; keeps sheet reads low, data fresh (worst case ~45 s)

// Known layout (1-based), used only if the heading row is not found.
var COL = { TABLE: 2, CHAIR: 3, NAME: 4, DESIG: 5, REGION: 6 };

function doGet(e) {
  var p = (e && e.parameter) || {};
  var props = PropertiesService.getScriptProperties();
  var pass = props.getProperty('PASSCODE');

  if (!pass) return json_({ ok: false, error: 'not_configured' });

  if (!p.key || norm_(p.key) !== norm_(pass)) {
    Utilities.sleep(700); // slow down guessing
    return json_({ ok: false, error: 'bad_passcode' });
  }

  if (eventOver_(props.getProperty('END_DATE'))) return json_({ ok: false, error: 'event_over' });

  if (p.ping) return json_({ ok: true, ping: true });

  var cache = CacheService.getScriptCache();
  var cached = cacheGet_(cache, 'guests');
  if (cached) return text_(cached);

  var last = cacheGet_(cache, 'lastgood');
  var res;
  try {
    res = readGuests_(props);
  } catch (err) {
    console.error('Sheet read failed: ' + err);
    if (last) return text_(withWarning_(last, 'read_failed'));
    return json_({ ok: false, error: 'read_failed', detail: String((err && err.message) || err) });
  }

  // Safety net: if the list suddenly shrinks a lot (rows deleted, sheet being
  // reorganised), keep serving the last good list and tell the app.
  // To accept a smaller list on purpose, set Script property ALLOW_SHRINK = yes.
  var allowShrink = norm_(props.getProperty('ALLOW_SHRINK')) === 'yes';
  if (last && !allowShrink) {
    var lastCount = JSON.parse(last).guests.length;
    if (res.guests.length < lastCount * 0.7) return text_(withWarning_(last, 'sheet_changed'));
  }

  delete res.stats; // admin detail; not needed by phones
  var out = JSON.stringify(res);
  cachePut_(cache, 'guests', out, CACHE_SECONDS);
  cachePut_(cache, 'lastgood', out, 21600); // 6 hours, the longest CacheService keeps an item
  return text_(out);
}

/** True after END_DATE (YYYY-MM-DD, end of day Manila time). A badly written date is ignored and logged. */
function eventOver_(endDate) {
  if (!endDate) return false;
  var m = /^\s*(\d{4}-\d{2}-\d{2})\s*$/.exec(endDate);
  if (!m) { console.warn('END_DATE must be YYYY-MM-DD, got: ' + endDate); return false; }
  return new Date() > new Date(m[1] + 'T23:59:59+08:00');
}

// CacheService keeps at most 100 KB per item, so the list is stored gzipped.
function cachePut_(cache, key, text, seconds) {
  try {
    var packed = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(text, 'application/json')).getBytes());
    if (packed.length > 100000) { console.warn('Cache skipped, list too big: ' + packed.length); return; }
    cache.put(key, packed, seconds);
  } catch (err) {
    console.warn('Cache put failed for ' + key + ': ' + err);
  }
}
function cacheGet_(cache, key) {
  var packed = cache.get(key);
  if (!packed) return null;
  try {
    return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(packed), 'application/x-gzip')).getDataAsString('UTF-8');
  } catch (err) {
    console.warn('Cache read failed for ' + key + ': ' + err);
    return null;
  }
}

/** Reads and cleans the guest rows. Returns { ok, v, updated, guests, stats }. */
function readGuests_(props) {
  var id = props.getProperty('SHEET_ID') || DEFAULT_SHEET_ID;
  var name = props.getProperty('SHEET_NAME') || DEFAULT_SHEET_NAME;
  // Read through the Sheets API (advanced service) because it works with the
  // read-only scope; SpreadsheetApp.openById needs full edit access to all sheets.
  // FORMATTED_VALUE = what you see in the cell (same as getDisplayValues).
  var resp = Sheets.Spreadsheets.Values.get(id, "'" + name.replace(/'/g, "''") + "'", { valueRenderOption: 'FORMATTED_VALUE' });
  var values = (resp && resp.values) || [];
  var res = parseRows_(values);
  res.v = hash_(JSON.stringify(res.guests));
  res.updated = new Date().toISOString();
  return res;
}

/** Finds the heading row and each field's column by its heading text. */
function findColumns_(values) {
  for (var i = 0; i < Math.min(values.length, 30); i++) {
    var row = values[i].map(function (v) { return clean_(v).toLowerCase(); });
    var nameIdx = row.indexOf('name');
    if (nameIdx < 0) continue;
    var cols = { TABLE: -1, CHAIR: -1, NAME: nameIdx, DESIG: -1, REGION: -1 };
    row.forEach(function (h, j) {
      if (/^tables?( no\.?)?$/.test(h)) cols.TABLE = j;
      else if (/chair|seat/.test(h)) cols.CHAIR = j;
      else if (/designation|position/.test(h)) cols.DESIG = j;
      else if (/region/.test(h)) cols.REGION = j;
    });
    if (cols.TABLE >= 0 && cols.CHAIR >= 0) return { row: i, cols: cols };
  }
  return { row: -1, cols: { TABLE: COL.TABLE - 1, CHAIR: COL.CHAIR - 1, NAME: COL.NAME - 1, DESIG: COL.DESIG - 1, REGION: COL.REGION - 1 } };
}

/** Pure parser (no Apps Script calls) so it can be tested in Node. */
function parseRows_(values) {
  var found = findColumns_(values);
  var k = found.cols;
  var guests = [];
  var table = '';
  var section = '';
  var seatsSeen = {};
  var lastChair = 0;     // last numeric chair in this table (empty seats count too)
  var broken = false;    // chair order broke in this table: every later row is unsure
  var unknownRegions = {};
  function newTable() { seatsSeen = {}; lastChair = 0; broken = false; }
  var stats = { rows: values.length, headerRow: found.row + 1, guests: 0, sections: 0, emptySeats: 0,
                unsure: 0, noRegion: 0, regionFromDesignation: 0, unknownRegions: [] };

  function cell(r, idx) { return idx >= 0 ? clean_(r[idx]) : ''; }

  for (var i = found.row + 1; i < values.length; i++) {
    var r = values[i];
    var b = cell(r, k.TABLE), c = cell(r, k.CHAIR), n = cell(r, k.NAME), d = cell(r, k.DESIG), f = cell(r, k.REGION);

    if (b && /^\d+(\.0+)?$/.test(b)) {
      table = String(parseInt(b, 10));
      newTable();
    } else if (b && (n || c)) {
      // A table label that is not a plain number ("5A", "VIP", "Table 6"): use it as written,
      // never the table above.
      table = b.replace(/^table\s*(no\.?)?\s*/i, '') || b;
      newTable();
    } else if (b) {
      // Section heading. A new section always starts a new table, so forget the old
      // table number: a row with no table is then flagged, never put at the table above.
      section = b; table = ''; newTable();
      stats.sections++;
      continue;
    }
    if (/^names?$/i.test(n)) continue; // a heading row the column finder did not catch

    // Chair order check (Renz asked 2026-12-10). Inside one table, chairs must go up
    // (1, 2, 3 ...). If a chair number repeats or goes down, a table-number row was
    // probably deleted, moved or sorted away. Then this row AND every later row of the
    // "table" are unsure, until the next table number. Empty seats count too.
    if (c) {
      var cn = /^\d+$/.test(c) ? parseInt(c, 10) : NaN;
      if (seatsSeen[c] || (!isNaN(cn) && cn <= lastChair)) broken = true;
      seatsSeen[c] = true;
      if (!isNaN(cn)) lastChair = cn;
    }
    if (!n) { if (c || d) stats.emptySeats++; continue; }

    // Unsure seat: no table number, or the chair order broke inside this table.
    var unsure = !table || broken;
    if (unsure) stats.unsure++;

    var region = canonRegion_(f);
    if (!region && isRegion_(d)) {
      region = canonRegion_(d);
      d = '';
      stats.regionFromDesignation++;
    }
    // No position written (Regional Directors and Coordinators have their region there):
    // use the role from the section heading. Renz said 2026-12-10: tables 4-5 are all
    // Regional Directors, tables 6-8 all Regional Program Coordinators.
    if (!d) d = roleFromSection_(section);
    if (!region) stats.noRegion++;
    else if (!isCanon_(region)) unknownRegions[region] = true;

    var g = { id: guests.length, n: n, t: table, s: c, r: region, d: d, g: section };
    if (unsure) g.x = 1;
    guests.push(g);
  }
  stats.guests = guests.length;
  stats.unknownRegions = Object.keys(unknownRegions);
  return { ok: true, guests: guests, stats: stats };
}

var SECTION_ROLES = {
  'REGIONAL DIRECTORS': 'Regional Director',
  'REGIONAL PROGRAM COORDINATORS': 'Regional Program Coordinator'
};
function roleFromSection_(section) {
  var k = String(section || '').toUpperCase().replace(/\s+/g, ' ').trim();
  return SECTION_ROLES[k] || '';
}

// ---------- Region rules (Renz approved 2026-12-10: merge spellings, use Designation when Region is blank) ----------
// MIMAROPA = Region IV-B, CALABARZON = Region IV-A, Caraga = Region XIII.

var REGION_CODES = {
  'I': 'FO I', 'II': 'FO II', 'III': 'FO III', 'IV-A': 'FO IV-A', 'IV-B': 'FO IV-B',
  'V': 'FO V', 'VI': 'FO VI', 'VII': 'FO VII', 'VIII': 'FO VIII', 'IX': 'FO IX',
  'X': 'FO X', 'XI': 'FO XI', 'XII': 'FO XII', 'XIII': 'Caraga',
  'CALABARZON': 'FO IV-A', 'MIMAROPA': 'FO IV-B',
  'NCR': 'NCR', 'CAR': 'CAR', 'CARAGA': 'Caraga', 'NIR': 'NIR', 'BARMM': 'BARMM'
};

function regionKey_(s) {
  var k = String(s || '').toUpperCase()
    .replace(/[‐-―]/g, '-')
    .replace(/\bDSWD\b/g, ' ')
    .replace(/\bFIELD OFFICE\b/g, ' ')
    .replace(/\bREGION\b/g, ' ')
    .replace(/\bFO\b/g, ' ')
    .replace(/[^A-Z0-9\- ]/g, ' ')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[- ]+|[- ]+$/g, '');
  k = k.replace(/^(IV|4) ?-?([AB])$/, 'IV-$2');
  if (/^\d{1,2}$/.test(k)) {
    var roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII'][parseInt(k, 10)];
    if (roman) k = roman;
  }
  return k;
}

function isRegion_(s) { return !!REGION_CODES[regionKey_(s)]; }

function isCanon_(label) {
  for (var key in REGION_CODES) if (REGION_CODES[key] === label) return true;
  return false;
}

function canonRegion_(s) {
  if (!s) return '';
  return REGION_CODES[regionKey_(s)] || String(s).trim(); // unknown spellings kept as written (listed in stats)
}

// ---------- helpers ----------

function clean_(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
function norm_(v) { return String(v || '').trim().toLowerCase(); }
function json_(o) { return text_(JSON.stringify(o)); }
function text_(s) { return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON); }
function withWarning_(jsonText, warning) { var o = JSON.parse(jsonText); o.warning = warning; return JSON.stringify(o); }
function hash_(s) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('').slice(0, 12);
}

/**
 * Run once from the Apps Script editor: pick "setup" and click Run.
 * Google asks you to allow read access to your sheets. It then logs what it found.
 */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var res = readGuests_(props);
  Logger.log('Guests: %s', res.guests.length);
  Logger.log('Stats: %s', JSON.stringify(res.stats));
  if (!props.getProperty('PASSCODE')) Logger.log('PASSCODE is not set yet. Add it in Project Settings > Script properties.');
  var end = props.getProperty('END_DATE');
  if (end && !/^\s*\d{4}-\d{2}-\d{2}\s*$/.test(end)) Logger.log('END_DATE must look like 2026-12-20. It is ignored now.');
}

if (typeof module !== 'undefined') {
  module.exports = { parseRows_: parseRows_, findColumns_: findColumns_, canonRegion_: canonRegion_, isRegion_: isRegion_ };
}
