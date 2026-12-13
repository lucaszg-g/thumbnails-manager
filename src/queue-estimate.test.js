import { test } from 'node:test';
import assert from 'node:assert/strict';
import { queueEstimate, renderQueueEstimate, integrationTotals } from './integrations.js';

test('a fila soma somente trabalhos não iniciados e separa os sem valor', () => {
  const base = { id: 'base', status: 'briefing', currency: 'BRL', value: 25, received: 0 };
  const full = { ...base, id: 'full', value: 50, source: 'workview', sourceStatus: 'pending' };
  const unpriced = { ...base, id: 'missing', value: 0, source: 'ohero', sourceStatus: 'todo' };
  const exclude = [
    { status: 'production' },
    { status: 'review' },
    { status: 'delivered' },
    { paid: true },
    { paidAt: '2026-12-12' },
    { paymentStatus: 'partial' },
    { received: 5 },
    { kind: 'adjustment' },
    { timerStartedAt: 1 },
    { stageElapsedMs: { production: 1 } },
    { statusHistory: [{ status: 'production' }] },
    { source: 'ohero', sourceStatus: 'review' },
  ].map((changes, i) => ({ ...base, id: 'exclude-' + i, ...changes }));
  const jobs = [base, full, unpriced, full, ...exclude];
  const snapshot = structuredClone(jobs);
  assert.deepEqual(queueEstimate(jobs, 5), { total: 75, priced: 2, unpriced: 1, unconverted: 0 });
  assert.deepEqual(jobs, snapshot);
  const moved = jobs.map((job) => (job === base ? { ...job, status: 'production' } : job));
  assert.equal(queueEstimate(moved, 5).total, 50);
  assert.equal(integrationTotals(moved, 5).received, integrationTotals(jobs, 5).received);
});

test('converte preços em dólares e não trata falta de cotação como valor zero', () => {
  const job = { id: 'usd', status: 'briefing', value: 10, currency: 'USD' };
  assert.deepEqual(queueEstimate([job], 5.12), {
    total: 51.2,
    priced: 1,
    unpriced: 0,
    unconverted: 0,
  });
  assert.deepEqual(queueEstimate([job], 0), { total: 0, priced: 0, unpriced: 0, unconverted: 1 });
});

test('cartão mostra previsão de R$75 sem confundir com recebido', () => {
  const jobs = [25, 50].map((value) => ({
    id: String(value),
    value,
    currency: 'BRL',
    status: 'briefing',
  }));
  const html = renderQueueEstimate({ clients: [], jobs, rate: 5 });
  assert.match(html, /Estimativa da fila/);
  assert.match(html, /R\$\s*75,00/);
  assert.match(html, /não um valor aprovado ou recebido/);
});
