/**
 * Data-only mode tests: schema validator, mechanical verdict, objectivity linter.
 * Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateFactor, validateFactorsFile } from './validate.ts';
import { quantile, biasFromNet, computeVerdict } from './verdict.ts';
import { computeTotals } from './ledger.ts';
import { lintText } from './lint.ts';
import type { Factor } from '../lib/types.ts';

// ---- fixtures ----

const baseFactor: Factor = {
  id: 'T1-test',
  side: 'demand',
  category: 'import',
  name: 'Тестовый фактор',
  amount_rub_bn: { low: 10, base: 20, high: 30 },
  timing: 'равномерно',
  fx_relevance: { real_flow: true, note: 'тест' },
  mechanics: 'покупка валюты для оплаты импорта',
  basis: 'estimated',
  method: 'медиана 2024–2025 по данным ЦБ',
  sources: [],
  verified: false,
};

// ---- validator ----

test('validator: estimated без method — падает', () => {
  const f = { ...baseFactor, method: undefined } as Factor;
  assert.ok(validateFactor(f).some((e) => e.includes('method')));
});

test('validator: reported без published_at/source_url/summary — падает по каждому', () => {
  const f = { ...baseFactor, basis: 'reported' } as Factor;
  const errs = validateFactor(f);
  assert.ok(errs.some((e) => e.includes('source_url')));
  assert.ok(errs.some((e) => e.includes('published_at')));
  assert.ok(errs.some((e) => e.includes('summary')));
});

test('validator: derived требует formula и полные inputs', () => {
  const f = {
    ...baseFactor,
    basis: 'derived',
    formula: 'a × b',
    inputs: [{ name: 'a', value: 5.4, unit: '', source_url: 'не-урл', as_of: '2026-7-3' }],
  } as Factor;
  const errs = validateFactor(f);
  assert.ok(errs.some((e) => e.includes('unit')));
  assert.ok(errs.some((e) => e.includes('source_url')));
  assert.ok(errs.some((e) => e.includes('as_of')));
});

test('validator: корректный derived проходит', () => {
  const f = {
    ...baseFactor,
    basis: 'derived',
    formula: '5,4 × 19 торговых дней',
    inputs: [{ name: 'темп', value: 5.4, unit: 'млрд ₽/день', source_url: 'https://minfin.gov.ru/x', as_of: '2026-07-03' }],
  } as Factor;
  assert.deepEqual(validateFactor(f), []);
});

test('validator: файл без data_gaps / methodology_version — падает', () => {
  const file: any = { month: '2026-07', factors: [baseFactor] };
  const errs = validateFactorsFile(file);
  assert.ok(errs.some((e) => e.includes('methodology_version')));
  assert.ok(errs.some((e) => e.includes('data_gaps')));
});

// ---- verdict ----

test('quantile: type-7 линейная интерполяция', () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([0, 10], 0.25), 2.5);
});

test('biasFromNet: мёртвая зона', () => {
  assert.equal(biasFromNet(-100, 250), 'flat');
  assert.equal(biasFromNet(-300, 250), 'fx_up');
  assert.equal(biasFromNet(300, 250), 'rub_up');
});

const seasoStub: any = {
  usd: { years: [2023, 2024, 2025], returns: { '2023': Array(12).fill(1), '2024': Array(12).fill(2), '2025': Array(12).fill(3) } },
  cny: { years: [2023, 2024, 2025], returns: { '2023': Array(12).fill(1), '2024': Array(12).fill(2), '2025': Array(12).fill(3) } },
};

test('computeVerdict: механика целиком (bias, диапазон, покрытие, топ)', () => {
  const factors: Factor[] = [
    { ...baseFactor, id: 'D-big', amount_rub_bn: { low: 900, base: 1000, high: 1100 } },
    {
      ...baseFactor,
      id: 'S-rep',
      side: 'supply',
      basis: 'reported',
      source_url: 'https://minfin.gov.ru/x',
      published_at: '2026-07-03',
      summary: 'продажи 100',
      amount_rub_bn: { low: 90, base: 100, high: 110 },
    },
    { ...baseFactor, id: 'D-nominal', fx_relevance: { real_flow: false, note: 'платёж в ₽' }, amount_rub_bn: { low: 40, base: 50, high: 60 } },
  ];
  const totals = computeTotals(factors);
  const v = computeVerdict(factors, totals, seasoStub, '2026-07', 1);
  // gross = 1000 + 100 = 1100; dz = 55; net = 100 - 1000 = -900 -> fx_up
  assert.equal(v.dead_zone_bn, 55);
  assert.equal(v.bias, 'fx_up');
  assert.equal(v.net_bn, -900);
  // квантили [1,2,3] -> q25 = 1.5, q75 = 2.5
  assert.deepEqual(v.range_pct.usd, [1.5, 2.5]);
  assert.equal(v.n.usd, 3);
  // покрытие: reported 100 / 1100
  assert.equal(v.fact_coverage, Math.round((100 / 1100) * 1000) / 1000);
  // номинальный фактор не в топе real_flow? D-nominal исключён
  assert.ok(!v.top_contributors.some((c) => c.id === 'D-nominal'));
});

test('computeVerdict: flat внутри мёртвой зоны', () => {
  const factors: Factor[] = [
    { ...baseFactor, id: 'D', amount_rub_bn: { low: 90, base: 100, high: 110 } },
    { ...baseFactor, id: 'S', side: 'supply', amount_rub_bn: { low: 95, base: 104, high: 115 } },
  ];
  const totals = computeTotals(factors);
  const v = computeVerdict(factors, totals, seasoStub, '2026-07', 1);
  assert.equal(v.bias, 'flat'); // |4| < 0.05×204
});

// ---- linter ----

// mirrors data/lint_rules.json conventions: unicode lookarounds, not \b (ASCII-only in JS)
const rules = {
  version: 1,
  forbidden: [
    { pattern: '(?<!\\p{L})вероятно(?!\\p{L})' },
    { pattern: 'мы\\s+(считаем|ожидаем)' },
    { pattern: 'уверенн\\p{L}*' },
  ],
  conditional: [{ pattern: 'сильн\\p{L}*', window: 40 }],
};

test('линтер ловит хеджи и мнения', () => {
  const v = lintText('Курс, вероятно, вырастет. Мы считаем позицию верной.', 'x', rules as any);
  assert.equal(v.length, 2);
});

test('линтер: «вероятность» (существительное) не матчится на \\bвероятно\\b', () => {
  assert.equal(lintText('метрика качества данных, не вероятность', 'x', rules as any).length, 0);
});

test('линтер: оценочное прилагательное без числа падает, с числом — проходит', () => {
  assert.equal(lintText('сильное движение курса ожидаемо для лета', 'x', rules as any).length, 1);
  assert.equal(lintText('сильное движение: +9,48% за месяц', 'x', rules as any).length, 0);
});

test('линтер: «уверенность» запрещена', () => {
  assert.equal(lintText('уверенность 60%', 'x', rules as any).length, 1);
});
