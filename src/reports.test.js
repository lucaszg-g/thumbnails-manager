import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { bindReports, renderReports } from './reports.js';

test('gráfico permite explorar dias, trocar métrica e mudar para a visão anual', () => {
  const { window } = new JSDOM('<main></main>');
  const { document } = window;
  const entries = [
    {
      id: '1',
      title: 'Teste',
      source: 'own',
      company: 'Meus trabalhos',
      value: 200,
      received: 100,
      currency: 'BRL',
      status: 'delivered',
      created: '2026-10-02',
      paidAt: '2026-10-02',
      completedAt: '2026-10-02',
    },
  ];
  const run = () => {
    document.querySelector('main').innerHTML = renderReports(entries, 5, []);
    bindReports(null, run, null, document);
  };
  const query = (selector) => document.querySelector(selector);
  run();
  const month = query('#report-period');
  month.value = '2026-10';
  month.dispatchEvent(new window.Event('change'));
  const point = query('[data-report-point="1"]');
  point.focus();
  assert.match(query('.report-chart-detail').textContent, /02\/10\/2026[\s\S]*200,00/);
  query('[data-report-metric="received"]').click();
  assert.match(query('.report-chart-detail').textContent, /100,00/);
  query('[data-report-point="1"]').dispatchEvent(
    new window.KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }),
  );
  assert.match(query('.report-chart-detail').textContent, /03\/10\/2026/);
  query('[data-report-frequency="year"]').click();
  assert.equal(document.querySelectorAll('[data-report-point]').length, 12);
  assert.match(query('.report-evolution h2').textContent, /Evolução mensal/);
  query('[data-report-point="9"]').click();
  assert.match(query('.report-chart-detail').textContent, /outubro de 2026[\s\S]*100,00/);
  query('[data-report-frequency="month"]').click();
  assert.equal(query('#report-period').value, '2026-10');
  window.close();
});
