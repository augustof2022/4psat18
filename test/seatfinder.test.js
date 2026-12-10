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
  assert.strictEqual(by('Pedro').d, '');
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

test('search: fast on a big list', () => {
  const big = [];
  for (let i = 0; i < 3000; i++) big.push({ id: i, n: `Name${i} Middle${i % 7}. Surname${i % 300}`, t: '1', s: '1', r: 'FO I', d: '', g: '' });
  const bi = S.buildIndex(big);
  const t0 = process.hrtime.bigint();
  for (let k = 0; k < 20; k++) S.search(bi, 'surname12 name1');
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 20;
  assert.ok(ms < 30, `took ${ms} ms`);
});
