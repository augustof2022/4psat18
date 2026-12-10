// Run: node --test test/
// Fake names only (public repo). The layout copies the real sheet's shape.
const test = require('node:test');
const assert = require('node:assert');
const { parseRows_, canonRegion_ } = require('../gas/Code.js');
const S = require('../app/search.js');

const rows = [
  [],
  ['', 'Seat Plan '],
  ['', 'Tables ', 'Chair No. ', 'Name ', 'Designation ', 'REGION'],
  ['', 'DSWD Execom'],
  ['', '1', '1', 'JUAN T. DELA CRUZ', 'Secretary', '', '1'],
  ['', '', '2', 'ATTY. MARIA B. SANTOS-REYES CESO IV', 'Assistant Secretary'],
  ['', '', '3', '', 'Division Chief '],
  ['', 'REGIONAL DIRECTORS'],
  ['', '4', '1', 'Pedro A. Peña', 'CARAGA'],
  ['', '', '2', 'Ana B. Lim', 'FO MIMAROPA'],
  ['', '', '', 'Jose C. Cruz', 'FO IX'],
  ['', 'AWARDEES'],
  ['', '9', '1', 'MARK R. BAUTISTA', 'Admin Assistant', 'FO II'],
  ['', '', '2', 'LIZA GAY-AS', 'Cash Clerk', 'IV-B'],
  ['', '', '3', 'ROSA LUZ - with TERESA LUZ', 'Former Official', ''],
  ['', '10', '1', 'Mark R. Bautista', 'PDO II', 'FO II'],
  ['', '', '1', 'Carlo D. Mendoza', 'PDO II', 'FO II'],      // repeated chair -> unsure
  ['', 'CCTG DIVISION CHIEFS'],
  ['', '', '1', 'Nina E. Flores', 'Chief', 'NCR'],           // no table number -> unsure
  ['', '31']
];

test('parser: tables fill down, sections reset, regions merged', () => {
  const { guests, stats } = parseRows_(rows);
  assert.strictEqual(stats.headerRow, 3);
  assert.strictEqual(guests.length, 11);
  const by = n => guests.find(g => g.n.startsWith(n));
  assert.strictEqual(by('ATTY.').t, '1');
  assert.strictEqual(by('ATTY.').g, 'DSWD Execom');
  assert.strictEqual(by('Pedro').r, 'Caraga');
  assert.strictEqual(by('Pedro').d, 'Regional Director'); // region moved out, role from section
  assert.strictEqual(by('Ana').r, 'FO IV-B');
  assert.strictEqual(by('LIZA').r, 'FO IV-B');
  assert.strictEqual(by('Jose').t, '4');
  assert.strictEqual(by('Jose').s, '');
  assert.strictEqual(by('JUAN').r, '');
  assert.strictEqual(by('Carlo').x, 1);
  assert.strictEqual(by('Nina').x, 1);
  assert.strictEqual(by('Nina').t, '');
  assert.strictEqual(by('MARK').x, undefined);
  assert.strictEqual(stats.emptySeats, 1);
  assert.deepStrictEqual(stats.unknownRegions, []);
});

test('regions: spellings merge', () => {
  for (const [a, b] of [['FO IV-B', 'FO IV-B'], ['IV-B', 'FO IV-B'], ['MIMAROPA', 'FO IV-B'], ['Region 4A', 'FO IV-A'],
    ['fo nir', 'NIR'], ['NIR', 'NIR'], ['CARAGA', 'Caraga'], ['Region XIII', 'Caraga'], ['FO VII', 'FO VII'], ['Region VII', 'FO VII']]) {
    assert.strictEqual(canonRegion_(a), b, a);
  }
  assert.strictEqual(canonRegion_('Central Office'), 'Central Office');
});

const { guests } = parseRows_(rows);
const idx = S.buildIndex(guests);
const top = q => (S.search(idx, q)[0] || {}).n;

test('search: any order, partial, forgiving', () => {
  assert.strictEqual(top('juan dela cruz'), 'JUAN T. DELA CRUZ');
  assert.strictEqual(top('dela cruz juan'), 'JUAN T. DELA CRUZ');
  assert.strictEqual(top('delacruz'), 'JUAN T. DELA CRUZ');
  assert.strictEqual(top('cruz, juan'), 'JUAN T. DELA CRUZ');
  assert.strictEqual(top('jua del'), 'JUAN T. DELA CRUZ');
  assert.strictEqual(top('pena pedro'), 'Pedro A. Peña');
  assert.strictEqual(top('peña'), 'Pedro A. Peña');
  assert.strictEqual(top('reyes maria'), 'ATTY. MARIA B. SANTOS-REYES CESO IV');
  assert.strictEqual(top('santosreyes'), 'ATTY. MARIA B. SANTOS-REYES CESO IV');
  assert.strictEqual(top('gayas'), 'LIZA GAY-AS');
  assert.strictEqual(top('teresa'), 'ROSA LUZ - with TERESA LUZ');
  assert.strictEqual(top('mendosa carlo'), 'Carlo D. Mendoza'); // typo
  assert.deepStrictEqual(S.search(idx, 'zzzz'), []);
  assert.deepStrictEqual(S.search(idx, '   '), []);
});

test('search: same person listed twice is detected', () => {
  const hits = S.search(idx, 'bautista mark');
  assert.strictEqual(hits.length, 2);
  const [a, b] = hits.map(h => idx[h.id]);
  assert.ok(S.samePerson(a, b));
  assert.ok(!S.samePerson(idx[0], idx[1]));
});

test('review fixes: odd table labels, more region spellings', () => {
  const { guests: g2 } = parseRows_([
    ['', 'Tables', 'Chair No.', 'Name', 'Designation', 'REGION'],
    ['', '5', '1', 'Ana Uno', '', 'FO I'],
    ['', '5A', '3', 'Ben Dos', '', 'FO I'],
    ['', '', '4', 'Cora Tres', '', 'FO I'],
    ['', 'Table 6', '1', 'Dan Cuatro', '', 'FO I'],
    ['', '7.0', '1', 'Eva Cinco', '', 'FO I'],
    ['', '', '', 'Name', '', '']
  ]);
  assert.deepStrictEqual(g2.map(g => g.t), ['5', '5A', '5A', '6', '7']);
  for (const [a, b] of [['FO-I', 'FO I'], ['FO - VII', 'FO VII'], ['Region-IV-A', 'FO IV-A'], ['Region 7', 'FO VII'],
    ['Region 1', 'FO I'], ['DSWD FO VII', 'FO VII'], ['4-B', 'FO IV-B'], ['IV B', 'FO IV-B']]) {
    assert.strictEqual(canonRegion_(a), b, a);
  }
});

test('review fixes: word order with initials, missing initial, Jr. vs father', () => {
  const people = [
    { id: 0, n: 'DELA CRUZ DANILO', t: '1', s: '1', r: '', d: '', g: '' },
    { id: 1, n: 'CRUZ CARLO', t: '1', s: '2', r: '', d: '', g: '' },
    { id: 2, n: 'JUAN CRUZ', t: '1', s: '3', r: '', d: '', g: '' },
    { id: 3, n: 'JUAN CRUZ JR.', t: '1', s: '4', r: '', d: '', g: '' }
  ];
  const pi = S.buildIndex(people);
  const t = qq => (S.search(pi, qq)[0] || {}).n;
  assert.strictEqual(t('d dela cruz'), 'DELA CRUZ DANILO');
  assert.strictEqual(t('c cruz'), 'CRUZ CARLO');
  assert.ok(S.search(pi, 'juan c cruz').some(g => g.n === 'JUAN CRUZ'));
  assert.ok(!S.samePerson(pi[2], pi[3]));
  const mi = S.buildIndex([
    { id: 0, n: 'Ana B. Cruz', t: '1', s: '1' }, { id: 1, n: 'Ana D. Cruz', t: '2', s: '1' },
    { id: 2, n: 'Ana Bello Cruz', t: '3', s: '1' }, { id: 3, n: 'ANA B. CRUZ', t: '4', s: '1' }]);
  assert.ok(!S.samePerson(mi[0], mi[1]));
  assert.ok(S.samePerson(mi[0], mi[2]));
  assert.ok(S.samePerson(mi[0], mi[3]));
  assert.deepStrictEqual(S.search(pi, 'x y'), []);
});

test('search: fast on a big list', () => {
  const big = [];
  for (let i = 0; i < 3000; i++) big.push({ id: i, n: `Name${i} Middle${i % 7}. Surname${i % 300}`, t: '1', s: '1', r: 'FO I', d: '', g: '' });
  const bi = S.buildIndex(big);
  const t0 = process.hrtime.bigint();
  for (let k = 0; k < 20; k++) S.search(bi, 'surname12 name1');
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 20;
  assert.ok(ms < 30, `took ${ms} ms`);
});

test('floor map: tables 1-31 are on the map once, with directions', () => {
  const F = require('../app/floor.js').SeatFloor;
  const ids = F.tables.filter(t => t.id).map(t => t.id);
  for (const n of [...Array(31).keys()].map(i => i + 1)) assert.ok(F.find(String(n)), 'missing table ' + n);
  assert.strictEqual(new Set(ids).size, ids.length, 'duplicate table number on the map');
  assert.ok(F.find('T14') && F.find('Table 14'));
  assert.strictEqual(F.find('99'), null);
  assert.strictEqual(F.find('32'), null); // not on the floor plan
  assert.strictEqual(F.find('4').label, 'CCTG Division Chiefs');
  assert.strictEqual(F.find('31').label, 'Regional Directors');
  assert.strictEqual(F.tables.filter(t => t.addon).length, 1, 'one Add-on table (left block only)');
  assert.match(F.directions(F.find('15')), /Gawad Puso/);
  assert.match(F.directions(F.find('14')), /^Right of the red carpet · Gawad Puso Awardees area · back row/);
  assert.match(F.directions(F.find('6')), /^Left of the red carpet/);
});

test('chair order: a deleted table-number row flags the rest of that table', () => {
  const { parseRows_ } = require('../gas/Code.js');
  const H = ['', 'Tables', 'Chair', 'Name', 'Designation', 'Region'];
  const rows = [H,
    ['', '5', '1', 'Ana A. Uno', 'PDO', 'NCR'],
    ['', '', '2', '', '', ''],                       // empty seat still counts
    ['', '', '3', 'Ben B. Dos', 'PDO', 'NCR'],
    // table 6's first row ("6", chair 1) was deleted: chairs restart under table 5
    ['', '', '2', 'Cai C. Tres', 'PDO', 'FO I'],      // goes down -> unsure
    ['', '', '4', 'Dan D. Cuatro', 'PDO', 'FO I'],    // goes up again but still unsure
    ['', '7', '1', 'Eva E. Cinco', 'PDO', 'FO II'],   // next table number -> fine again
    ['', '', '3', 'Fe F. Seis', 'PDO', 'FO II'],      // skipped chair 2 is fine
    ['', '', '2', 'Gil G. Siete', 'PDO', 'FO II'],    // goes down -> unsure
  ];
  const g = parseRows_(rows).guests;
  const x = Object.fromEntries(g.map(r => [r.n.split(' ')[0], !!r.x]));
  assert.deepStrictEqual(x, { Ana: false, Ben: false, Cai: true, Dan: true, Eva: false, Fe: false, Gil: true });
});

test('blank position: role comes from the section heading (RDs, RPCs)', () => {
  const { parseRows_ } = require('../gas/Code.js');
  const rows = [['', 'Tables', 'Chair', 'Name', 'Designation', 'Region'],
    ['', 'REGIONAL DIRECTORS'],
    ['', '4', '1', 'Ana A. Uno', 'FO I', ''],
    ['', 'REGIONAL PROGRAM COORDINATORS '],
    ['', '6', '1', 'Ben B. Dos', 'NCR', ''],
    ['', '', '2', 'Cai C. Tres', 'Focal Person', 'FO II'],   // own position is kept
    ['', 'GAWAD PUSO AWARDEES'],
    ['', '9', '1', 'Dan D. Cuatro', '', 'FO III']];          // other sections: left blank
  const g = parseRows_(rows).guests;
  assert.deepStrictEqual(g.map(x => [x.d, x.r]), [
    ['Regional Director', 'FO I'], ['Regional Program Coordinator', 'NCR'],
    ['Focal Person', 'FO II'], ['', 'FO III']]);
});
