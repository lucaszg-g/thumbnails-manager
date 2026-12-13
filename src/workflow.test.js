import * as reports from './reports.js';
import { studioDay } from './report-data.js';
import { renderAutomation, bindAutomation } from './automation.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import * as model from './model.js';
import * as ui from './ui.js';
import * as workspace from './workspace.js';
import * as pricing from './price-editor.js';
import {
  combinedJobs,
  companyStatus,
  jobsInPeriod,
  outsideFinance,
  renderForecast,
  renderQueueEstimate,
} from './integrations.js';

test('formulário aplica preço do cliente, soma adicionais e permite atualizar o quadro', async () => {
  const dom = new JSDOM('<div id="app"></div><dialog id="modal"></dialog><div id="toast"></div>', {
    url: 'http://localhost:3001',
    runScripts: 'outside-only',
  });
  const window = dom.window,
    document = window.document;
  const fixture = {
    rate: 5.5,
    clients: [
      {
        id: 'c',
        name: 'Canal Teste',
        email: '',
        contact: '',
        color: '#123456',
        defaultValue: 100,
        defaultCurrency: 'BRL',
      },
    ],
    jobs: [],
  };
  window.localStorage.setItem('thumbs-studio-v1', JSON.stringify(fixture));
  window.localStorage.setItem('thumbs-accent', '#8844bb');
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const context = dom.getInternalVMContext();
  Object.assign(context, {
    ...model,
    ...ui,
    ...workspace,
    ...reports,
    studioDay,
    renderAutomation,
    bindAutomation,
    ...pricing,
    combinedJobs,
    integratedCompanies: () => [],
    companyStatus,
    jobsInPeriod,
    outsideFinance,
    renderForecast,
    renderQueueEstimate,
    renderIntegrationSummary: () => '',
    bindIntegrations() {},
    renderCalendarSettings: () => '',
    bindCalendarSettings() {},
    structuredClone,
    AbortSignal,
    queue() {},
    connect: async () => {},
    syncState: { status: 'saved', message: 'Salvo' },
    api: async () => context.fetch(),
    fetch: async () => ({
      ok: true,
      json: async () => ({ base: 'USD', quote: 'BRL', rate: 5.5, date: '2026-11-09' }),
    }),
  });
  context.setInterval = () => 0;
  vm.runInContext(
    (await readFile(new URL('./tools.js', import.meta.url), 'utf8'))
      .replace(/^import[\s\S]*?;\r?\n/gm, '')
      .replace(/^export /gm, ''),
    context,
  );
  const source = (await readFile(new URL('./app.js', import.meta.url), 'utf8')).replace(
    /^import[\s\S]*?;\r?\n/gm,
    '',
  );
  try {
    vm.runInContext(source + '\nglobalThis.harness={openForm,navigate,getData:()=>data};', context);
    await new Promise((r) => setImmediate(r));
    const q = (s) => document.querySelector(s);
    const input = (selector, value) => {
      q(selector).value = value;
      q(selector).dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    const submit = () =>
      q('#edit-form').dispatchEvent(
        new window.Event('submit', { cancelable: true, bubbles: true }),
      );
    context.harness.navigate('settings');
    assert.equal(document.querySelectorAll('[data-palette-choice]').length, 25);
    assert.equal(document.documentElement.dataset.palette, 'aurora');
    assert.equal(q('#accent-controls').hidden, true);
    q('[data-palette-choice="ocean"]').click();
    assert.equal(window.localStorage.getItem('thumbs-palette'), 'ocean');
    assert.equal(document.documentElement.style.getPropertyValue('--palette-primary'), '#729eff');
    assert.equal(q('[data-palette-choice="ocean"]').getAttribute('aria-pressed'), 'true');
    q('[data-palette-choice="custom"]').click();
    assert.equal(q('#accent-controls').hidden, false);
    assert.equal(q('#accent-picker').value, '#8844bb');
    input('#accent-picker', '#993355');
    assert.equal(window.localStorage.getItem('thumbs-accent'), '#993355');
    q('[data-palette-choice="aurora"]').click();
    assert.equal(q('#accent-controls').hidden, true);
    context.harness.navigate('finance');
    assert.ok(q('.finance-donut'));
    assert.ok(q('.finance-origins'));
    q('[data-chart-mode="line"]').click();
    assert.equal(q('.chart').dataset.mode, 'line');
    assert.ok(q('.chart-line polyline'));
    q('[data-chart-mode="bars"]').click();
    assert.equal(q('.chart').dataset.mode, 'bars');
    context.harness.navigate('tools');
    assert.ok(q('[data-page="notes"]'));
    input('#case-input', 'OLÁ MUNDO');
    q('#case-mode').value = 'first';
    q('#case-mode').dispatchEvent(new window.Event('change'));
    assert.equal(q('#case-output').value, 'Olá mundo');
    q('[data-case-preset="upper"]').click();
    assert.equal(q('#case-output').value, 'OLÁ MUNDO');
    q('#reuse-case').click();
    assert.equal(q('#case-input').value, 'OLÁ MUNDO');
    q('[data-tool="reference"]').click();
    assert.equal(q('[data-tool-panel="text"]').hidden, true);
    assert.equal(q('[data-tool-panel="reference"]').hidden, false);
    q('[data-tool="text"]').click();
    assert.equal(q('[data-tool-panel="text"]').hidden, false);
    context.harness.navigate('notes');
    assert.equal(q('#note-form'), null);
    q('#new-note').click();
    assert.equal(q('#modal').open, true);
    input('#note-form [name="title"]', 'Prompt teste');
    const fullNote = 'Ideia para cliente\n' + 'Detalhes '.repeat(30) + 'fim do texto';
    input('#note-form [name="body"]', fullNote);
    q('#note-form').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
    assert.equal(context.harness.getData().notes.length, 1);
    assert.match(q('#note-list').textContent, /Prompt teste/);
    let clipboard;
    Object.defineProperty(window.navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          clipboard = text;
        },
      },
    });
    assert.equal(q('#modal').open, false);
    q('#new-note').click();
    input('#note-form [name="body"]', 'Rascunho em andamento');
    assert.equal(q('#note-length').textContent, '21 / 50.000');
    q('#note-form [data-close]').click();
    input('#note-search', 'ideía CLIENTE');
    assert.equal(q('#note-count').textContent, '1 nota');
    assert.equal(q('#note-form [name="body"]').value, 'Rascunho em andamento');
    assert.doesNotMatch(q('.note-preview').textContent, /fim do texto/);
    assert.equal(q('.note-details').open, false);
    q('[data-note-copy]').click();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(clipboard, fullNote);
    assert.equal(q('#toast').textContent, 'Conteúdo copiado.');
    q('#note-client').value = 'c';
    q('#note-client').dispatchEvent(new window.Event('change'));
    assert.match(q('#note-list').textContent, /Nenhuma nota encontrada/);
    q('#note-client').value = 'all';
    q('#note-client').dispatchEvent(new window.Event('change'));
    assert.ok(q('[data-note-copy]'));
    q('[data-note-edit]').click();
    assert.equal(q('#note-form [name="body"]').value, fullNote);
    input('#note-form [name="title"]', 'Título atualizado');
    q('#note-form').dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }),
    );
    assert.equal(q('#modal').open, false);
    assert.match(q('#note-list').textContent, /Título atualizado/);
    q('#new-note').click();
    assert.equal(q('#note-form [name="body"]').value, 'Rascunho em andamento');
    q('#modal [data-close]').click();

    context.harness.navigate('deadlines');
    assert.ok(q('.deadline-calendar'));
    q('[data-calendar="1"]').click();
    assert.ok(q('.deadline-calendar'));
    context.harness.navigate('dashboard');
    const start = Date.now();
    context.harness.openForm('job');
    assert.equal(q('#value').value, '100');
    assert.equal(q('#value').readOnly, true);
    assert.equal(q('#currency').value, 'BRL');
    assert.equal(q('#currency').disabled, true);
    assert.ok(new Date(q('#deadline').value).getTime() - start >= 86400000);
    input('#title', 'Thumbnail com variações');
    q('[data-add-extra="Variação de thumbnail"]').click();
    input('[data-extra-price="0"]', '25');
    input('[data-extra-quantity="0"]', '2');
    assert.match(q('#total-preview').textContent, /150,00/);
    submit();
    let job = context.harness.getData().jobs[0];
    assert.ok(job, 'form saved');
    assert.equal(job.baseValue, 100);
    assert.equal(job.value, 150);
    assert.equal(job.currency, 'BRL');
    assert.equal(job.extras.length, 1);
    assert.ok(Date.parse(job.dueAt) - start >= 86400000);
    context.harness.openForm('job', job.id);
    assert.equal(q('#value').value, '100');
    assert.match(q('#total-preview').textContent, /150,00/);
    submit();
    assert.equal(context.harness.getData().jobs[0].value, 150);
    context.harness.openForm('job', job.id);
    input('[data-extra-name="0"]', '');
    submit();
    assert.equal(q('#modal').open, true);
    input('[data-extra-name="0"]', 'Variação corrigida');
    submit();
    assert.equal(context.harness.getData().jobs[0].extras[0].name, 'Variação corrigida');
    context.harness.navigate('jobs');
    assert.equal(document.querySelectorAll('.kanban-column').length, 4);
    const select = q('[data-status]');
    select.value = 'review';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(context.harness.getData().jobs[0].status, 'briefing');
    q('#status-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    job = context.harness.getData().jobs[0];
    assert.equal(job.status, 'review');
    assert.equal(job.statusHistory.length, 1);
    q('[data-priority]').click();
    assert.equal(context.harness.getData().jobs[0].priority, 'high');
    const before = Date.parse(context.harness.getData().jobs[0].dueAt);
    q('[data-postpone]').click();
    assert.equal(Date.parse(context.harness.getData().jobs[0].dueAt) - before, 86400000);
    q('[data-duplicate]').click();
    assert.equal(context.harness.getData().jobs.length, 2);
    const copy = context.harness.getData().jobs[1];
    assert.equal(copy.value, 150);
    assert.equal(copy.status, 'briefing');
    assert.equal(copy.paid, false);
    assert.deepEqual(Array.from(copy.files), []);
    const delivered = q(`[data-status="${job.id}"]`);
    delivered.value = 'delivered';
    delivered.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(q('#thumbnail-links').required, true);
    q('#status-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    assert.equal(context.harness.getData().jobs[0].status, 'review');
    input('#thumbnail-links', 'javascript:alert(1)');
    q('#status-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    assert.equal(context.harness.getData().jobs[0].status, 'review');
    input('#thumbnail-links', 'https://example.com/final\nhttps://example.com/source');
    q('#status-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
    assert.equal(context.harness.getData().jobs[0].links.length, 2);
    assert.equal(
      JSON.parse(window.localStorage.getItem('thumbs-studio-v1')).jobs[0].links.length,
      2,
    );
    context.harness.openForm('job', job.id);
    input('#thumbnail-links', '');
    submit();
    assert.equal(context.harness.getData().jobs[0].links.length, 2);
    input('#thumbnail-links', 'https://example.com/final');
    submit();
    assert.equal(context.harness.getData().jobs[0].links.length, 1);
    assert.match(q('.payment-summary').textContent, /1 thumb entregue/);
    q('.payment-summary').click();
    assert.equal(document.querySelectorAll('.job-card').length, 1);
    q(`[data-paid="${job.id}"]`).click();
    assert.match(q('.payment-summary').textContent, /0 thumbs entregues/);
    assert.equal(document.querySelectorAll('.job-card').length, 0);
    const imported = {
      id: 'w:1',
      title: 'Portal teste',
      client: 'Canal',
      created: '2023-01-01',
      status: 'production',
      value: 25,
      currency: 'BRL',
    };
    context.combinedJobs = (data) =>
      combinedJobs(data, [
        {
          id: 'workview',
          name: 'Sharps',
          jobs: [imported, { ...imported, id: 'w:2', kind: 'adjustment' }],
        },
      ]);
    context.harness.navigate('jobs');
    assert.equal(document.querySelectorAll('.company-card').length, 1);
    assert.equal(
      q(
        '.company-card [data-edit],.company-card button,.company-card select,.company-card[draggable=true]',
      ),
      null,
    );
    assert.match(q('.company-card').textContent, /Somente leitura/);
    assert.equal(q('.company-card .origin-mark').getAttribute('src'), '/icons/sharps.png');
    q('#client-filter').value = 'company:workview';
    q('#client-filter').dispatchEvent(new window.Event('change'));
    assert.equal(document.querySelectorAll('.job-card').length, 1);
    q('[data-view=list]').click();
    assert.equal(document.querySelectorAll('.company-row').length, 1);
    assert.equal(q('.company-row button,.company-row select'), null);
    q('[data-month]').value = model.today().slice(0, 7);
    q('[data-month]').dispatchEvent(new window.Event('change'));
    assert.equal(q('.company-row'), null);
    assert.equal(context.harness.getData().jobs.length, 2);
  } finally {
    window.close();
  }
});
