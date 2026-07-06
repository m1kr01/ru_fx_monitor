/**
 * Unit tests for the seasonality month-over-month return calculation.
 *
 * Reference values are REAL CBR official USD/RUB rates (verified from XML_dynamic).
 * Each case pins: prev-month close (rate effective on the 1st of the month) and this
 * month's close (rate effective on the 1st of the next month = reflects the last
 * trading day). This guards against the off-by-one-trading-day bug that biased returns.
 *
 * Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeMatrix } from './seasonality.ts';
import type { DynPoint } from '../fetch/cbr.ts';

interface Case {
  month: string;
  year: number;
  mo: number; // 1-12
  prevClose: [string, number]; // rate effective at start of the month (prev-month close)
  close: [string, number]; // rate effective at start of next month (this-month close)
  expected: number; // close-to-close % return
}

// Includes the three disputed Julys (2018 red; 2021 & 2024 marginally green in
// close-to-close) plus a calm, a COVID, and an extreme-move month for coverage.
// `close` is dated on the 1st of the NEXT month = the value EFFECTIVE that day
// (carried from the month's last trading day). This is exactly how the real series
// behaves and makes the month "complete" for the calculation.
const CASES: Case[] = [
  { month: '2015-07', year: 2015, mo: 7, prevClose: ['2015-07-01', 55.8413], close: ['2015-08-01', 60.3458], expected: 8.07 },
  { month: '2018-07', year: 2018, mo: 7, prevClose: ['2018-06-30', 62.7565], close: ['2018-08-01', 62.3497], expected: -0.65 },
  { month: '2020-07', year: 2020, mo: 7, prevClose: ['2020-07-01', 70.4413], close: ['2020-08-01', 73.4261], expected: 4.24 },
  { month: '2021-07', year: 2021, mo: 7, prevClose: ['2021-07-01', 72.7234], close: ['2021-08-01', 73.1388], expected: 0.57 },
  { month: '2022-07', year: 2022, mo: 7, prevClose: ['2022-07-01', 52.5123], close: ['2022-08-01', 61.3101], expected: 16.75 },
  { month: '2024-07', year: 2024, mo: 7, prevClose: ['2024-06-29', 85.748], close: ['2024-08-01', 86.1091], expected: 0.42 },
];

for (const c of CASES) {
  test(`${c.month} close-to-close = ${c.expected}%`, () => {
    // Fixture: prev-month close (effective at start of the month) and this month's
    // close (effective at start of next month). Forward-fill + "effective on 1st of
    // next month" must reproduce the reference return exactly.
    const fixture: DynPoint[] = [
      { date: c.prevClose[0], value: c.prevClose[1] },
      { date: c.close[0], value: c.close[1] },
    ];
    const m = computeMatrix(fixture);
    assert.equal(m.returns[String(c.year)]?.[c.mo - 1], c.expected);
  });
}

test('still-open current month is excluded (no next-month data yet)', () => {
  // Only June has a following-month anchor; "July" has no August -> excluded.
  const fixture: DynPoint[] = [
    { date: '2030-06-01', value: 100 },
    { date: '2030-07-01', value: 110 }, // June close (effective Jul 1)
    { date: '2030-07-15', value: 120 }, // mid-July, but no Aug anchor
  ];
  const m = computeMatrix(fixture);
  assert.equal(m.returns['2030']?.[5], 10); // June = +10% (100 -> 110)
  assert.equal(m.returns['2030']?.[6] ?? null, null); // July excluded
});

test('empty input yields empty matrix, no throw', () => {
  const m = computeMatrix([]);
  assert.deepEqual(m.years, []);
  assert.equal(m.avg_by_month.length, 12);
});

test('July 2018 is RED — the off-by-one bug used to report it positive', () => {
  const fixture: DynPoint[] = [
    { date: '2018-06-30', value: 62.7565 },
    { date: '2018-07-15', value: 62.7565 },
    { date: '2018-08-01', value: 62.3497 },
  ];
  const r = computeMatrix(fixture).returns['2018']![6]!;
  assert.ok(r < 0, `expected negative July 2018, got ${r}`);
});
