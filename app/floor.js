/*
 * Floor plan of the venue, redrawn from Renz's floor plan image (2026-12-10).
 * Coordinates are in the image's pixels (1015 x 803): x to the right, y down, stage at the top.
 * Edit a table's x/y here to move it. `id: null` = table with no number (shown grey).
 *
 * Updated 2026-12-10 from Renz's revised plan (Loyalty tables renumbered):
 *  - CCTG Division Chiefs ("CCTG DCs") = T32, above T22 (Renz said; sheet says 32 since 2026-12-10).
 *  - OPEN: the sheet has table 31 = "PROD TEAM"; it is not on the floor plan yet.
 *  - Two blank "Add-on" tables (left and right, back row) are for walk-ins not on the list.
 *  - T15 belongs to Gawad Puso (Renz said) though it sits in the lower block; see its `dir`.
 *  - The red line from T2 to T10 on the plan means nothing (Renz said).
 */
(function (root) {
  'use strict';

  var W = 1015, H = 803;
  var CARPET = { x1: 513, x2: 610 };

  var TABLES = [
    // Left of the red carpet, front
    { id: '6', x: 165, y: 210, big: true, label: 'Program Coordinators' },
    { id: '1', x: 412, y: 210, big: true, label: 'SEC' },
    { id: '5', x: 300, y: 268, big: true, label: 'Regional Directors' },
    { id: '7', x: 168, y: 313, big: true, label: 'Program Coordinators' },
    { id: '8', x: 413, y: 320, big: true, label: 'Program Coordinators' },
    { id: '32', x: 300, y: 375, big: true, label: 'CCTG Division Chiefs',
      dir: 'Left of the red carpet · behind T5, just in front of the Loyalty Awardees area' },
    // Left Loyalty Awardee block
    { id: '21', x: 170, y: 434, big: true },
    { id: '23', x: 427, y: 434, big: true },
    { id: '22', x: 291, y: 482 },
    { id: '24', x: 143, y: 531 },
    { id: '25', x: 237, y: 538 },
    { id: '26', x: 347, y: 544 },
    { id: '27', x: 447, y: 544 },
    { id: null, x: 123, y: 630, addon: true, label: 'Add-on' },
    { id: '28', x: 237, y: 634 },
    { id: '29', x: 347, y: 630 },
    { id: '30', x: 447, y: 638 },
    // Right of the red carpet, front
    { id: '2', x: 686, y: 203, big: true, label: 'CCTG' },
    { id: '3', x: 818, y: 230, big: true, label: 'Former Officials' },
    { id: '4', x: 934, y: 205, big: true, label: 'Regional Directors' },
    // Gawad Puso Awardee block
    { id: '9', x: 660, y: 330 },
    { id: '10', x: 775, y: 345 },
    { id: '11', x: 884, y: 338 },
    { id: '12', x: 655, y: 460 },
    { id: '13', x: 770, y: 462 },
    { id: '14', x: 882, y: 462 },
    // Lower right block (Loyalty Awardees, except T15 = Gawad Puso)
    { id: '15', x: 656, y: 578, label: 'Gawad Puso',
      dir: 'Right of the red carpet · Gawad Puso Awardees · 3rd row, just behind T12 · next to the carpet' },
    { id: '16', x: 779, y: 582 },
    { id: '17', x: 881, y: 576 },
    { id: '18', x: 656, y: 686 },
    { id: '19', x: 753, y: 686 },
    { id: '20', x: 837, y: 686 },
    { id: null, x: 926, y: 680, addon: true, label: 'Add-on' }
  ];

  var AREAS = [
    { name: 'Gawad Puso Awardees', x: 620, y: 255, w: 350, h: 260, tone: 'blue' },
    { name: 'Loyalty Awardees', x: 38, y: 402, w: 477, h: 288, tone: 'grey', end: true },
    { name: 'Loyalty Awardees', x: 615, y: 520, w: 365, h: 235, tone: 'grey' }
  ];

  var PILLARS = [{ x: 208, y: 100 }, { x: 830, y: 100 }, { x: 208, y: 712 }, { x: 812, y: 712 }];
  var EXIT = { x: 28, y: 150 };

  function find(id) {
    id = String(id || '').replace(/^t(able)?\s*/i, '').trim();
    for (var i = 0; i < TABLES.length; i++) if (TABLES[i].id && TABLES[i].id === id) return TABLES[i];
    return null;
  }

  function areaBox(t) {
    for (var i = 0; i < AREAS.length; i++) {
      var a = AREAS[i];
      if (t.x >= a.x && t.x <= a.x + a.w && t.y >= a.y && t.y <= a.y + a.h) return a;
    }
    return null;
  }
  function areaOf(t) { var a = areaBox(t); return a ? a.name : ''; }

  // Plain-words directions, as seen when facing the stage.
  function directions(t) {
    if (t.dir) return t.dir;
    var left = t.x < CARPET.x1;
    var parts = [left ? 'Left of the red carpet' : 'Right of the red carpet'];
    var a = areaBox(t);
    if (a) {
      parts.push(a.name + ' area');
      var rel = (t.y - a.y) / a.h; // row inside the block, counted from the stage side
      parts.push(rel < 0.35 ? 'front row' : rel < 0.65 ? 'middle row' : 'back row');
    } else {
      parts.push(t.y < 300 ? 'front, near the stage' : 'behind the front tables');
    }
    var side;
    if (left) side = t.x < 200 ? 'by the left wall' : t.x > 380 ? 'next to the carpet' : '';
    else side = t.x < 700 ? 'next to the carpet' : t.x > 860 ? 'by the right wall' : '';
    if (side) parts.push(side);
    for (var i = 0; i < PILLARS.length; i++) {
      var p = PILLARS[i];
      if (Math.abs(p.x - t.x) < 75 && Math.abs(p.y - t.y) < 75) { parts.push('near a pillar'); break; }
    }
    return parts.join(' · ');
  }

  // target = table being shown; home = the guest's own table (stays marked when staff tap
  // other tables); colleagues / alt = sets of table ids (alt = "also listed at" tables).
  function svg(target, colleagues, home, alt) {
    colleagues = colleagues || {};
    alt = alt || {};
    var o = [];
    o.push('<svg class="floor-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Floor plan">');
    o.push('<rect width="' + W + '" height="' + H + '" fill="#fff"/>');
    // stage
    o.push('<path d="M218 0 H855 L800 62 H280 Z" fill="#e8e9f5" stroke="#2e3192" stroke-width="2"/>');
    o.push('<text x="537" y="40" class="fl-lbl fl-stage">STAGE</text>');
    // areas
    AREAS.forEach(function (a) {
      o.push('<rect x="' + a.x + '" y="' + a.y + '" width="' + a.w + '" height="' + a.h + '" rx="10" class="fl-area ' + a.tone + '"/>');
      o.push('<text x="' + (a.end ? a.x + a.w - 10 : a.x + 10) + '" y="' + (a.y + a.h - 10) + '" class="fl-area-lbl"' + (a.end ? ' text-anchor="end"' : '') + '>' + a.name + '</text>');
    });
    // carpet
    o.push('<rect x="' + CARPET.x1 + '" y="105" width="' + (CARPET.x2 - CARPET.x1) + '" height="' + (H - 105) + '" fill="#f6d6d8"/>');
    o.push('<text x="561" y="460" class="fl-lbl fl-carpet" transform="rotate(-90 561 460)">RED CARPET</text>');
    // pillars and exit
    PILLARS.forEach(function (p) {
      o.push('<circle cx="' + p.x + '" cy="' + p.y + '" r="20" class="fl-pillar"/>');
    });
    o.push('<text x="208" y="138" class="fl-small">pillar</text>');
    o.push('<rect x="10" y="118" width="36" height="72" rx="4" fill="#1a7f37"/>');
    o.push('<text x="28" y="160" class="fl-exit" transform="rotate(-90 28 154)">EXIT</text>');
    // tables
    TABLES.forEach(function (t) {
      var r = t.big ? 30 : 25;
      var cls = 'fl-table';
      if (!t.id) cls += ' unknown';
      else if (target && t.id === target.id) cls += ' target';
      else if (home && t.id === home.id) cls += ' home';
      else if (alt[t.id]) cls += ' alt';
      else if (colleagues[t.id]) cls += ' mate';
      o.push('<g class="' + cls + '"' + (t.id ? ' data-table="' + t.id + '"' : '') + '>');
      if (t.id) o.push('<circle cx="' + t.x + '" cy="' + t.y + '" r="' + (r + 10) + '" class="fl-hit"/>');
      if (target && t.id === target.id) o.push('<circle cx="' + t.x + '" cy="' + t.y + '" r="' + (r + 10) + '" class="fl-ring"/>');
      o.push('<circle cx="' + t.x + '" cy="' + t.y + '" r="' + r + '"/>');
      o.push('<text x="' + t.x + '" y="' + (t.y + 8) + '">' + (t.id || (t.addon ? '+' : '?')) + '</text>');
      if (t.label && t.id) o.push('<text x="' + t.x + '" y="' + (t.y + r + 18) + '" class="fl-tlabel">' + t.label + '</text>');
      if (!t.id && t.label) o.push('<text x="' + t.x + '" y="' + (t.y + r + 18) + '" class="fl-tlabel">' + t.label + '</text>');
      o.push('</g>');
    });
    o.push('</svg>');
    return o.join('');
  }

  root.SeatFloor = { W: W, H: H, tables: TABLES, find: find, directions: directions, svg: svg, areaOf: areaOf };
})(this);
