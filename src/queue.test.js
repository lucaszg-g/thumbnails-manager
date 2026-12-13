import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { openDatabase } from '../backend/sqlite.js';
import { handleAPI } from '../backend/api.js';
import { bindQueue, createNoticePopup } from './queue.js';

test('painel salva ordem manual, recupera ordem automática e copia o link individual', async (t) => {
  const dom = new JSDOM('<section id="production-queue"></section><dialog id="modal"></dialog>', {
    url: 'https://studio.example/',
  });
  t.after(() => dom.window.close());
  const { document } = dom.window;
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  dom.window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  for (const name of ['document', 'location', 'navigator', 'FormData']) {
    const initial = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name] });
    t.after(() => {
      if (initial) Object.defineProperty(globalThis, name, initial);
      else delete globalThis[name];
    });
  }
  const DB = openDatabase(':memory:');
  t.after(() => DB.close());
  const jobs = ['a', 'b', 'c'].map((id, i) => ({
    id,
    clientId: id,
    title: 'Thumb ' + id,
    status: 'briefing',
    deadline: `2026-12-1${i}`,
    priority: i === 2 ? 'high' : 'normal',
  }));
  await DB.prepare('UPDATE workspace SET data=? WHERE id=1').bind(JSON.stringify({ jobs })).run();
  const api = (path, options) =>
    handleAPI(new Request('https://studio.example/api/' + path, options), { DB, LOCAL: true });
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const q = (s) => document.querySelector(s);
  let copied;
  dom.window.navigator.clipboard = {
    writeText: async (text) => {
      copied = text;
    },
  };
  bindQueue(api, () => {});
  await flush();
  assert.equal(q('.queue-item h3').textContent, 'Thumb a');
  assert.equal(document.querySelectorAll('.q-grip').length, 3);
  const move = (target, revision) =>
    api('queue', {
      method: 'POST',
      body: JSON.stringify({ type: 'move', key: 'own:a', target, revision }),
    });
  const moved = await (await move('own:c', 0)).json();
  assert.deepEqual(
    moved.rows.map((r) => r.key),
    ['own:b', 'own:c', 'own:a'],
  );
  assert.equal((await move('own:b', 0)).status, 409);
  assert.equal((await move('missing', 1)).status, 409);
  assert.equal((await move('own:b', 1)).status, 200);
  q('[data-refresh]').click();
  await flush();
  q('[data-step="1"]').click();
  await flush();
  assert.equal(q('.queue-item h3').textContent, 'Thumb b');
  assert.equal((await (await api('queue')).json()).rows[0].title, 'Thumb b');
  q('[name=mode]').value = 'priority';
  q('#queue-options').requestSubmit();
  await flush();
  assert.equal(q('.queue-item h3').textContent, 'Thumb c');
  q('[data-notice]').click();
  q('[data-preset="2"]').click();
  q('#queue-notice').requestSubmit();
  await flush();
  assert.match(q('.q-availability').textContent, /almoço/);
  q('[data-end-notice]').click();
  await flush();
  assert.match(q('.q-availability').textContent, /Sem aviso/);
  q('.queue-item [data-share]').click();
  assert.equal(q('[name=showNotice]').checked, false);
  assert.equal(q('[name=owner]').value, 'own:c');
  assert.equal(q('[name=showTitles]').checked, false);
  assert.equal(q('[name=showOthers]').checked, false);
  q('[name=showOthers]').click();
  q('[name=showTitles]').click();
  q('#queue-share').requestSubmit();
  await flush();
  assert.match(q('.q-link').textContent, /Títulos visíveis/);
  assert.match(q('.q-link').textContent, /Outros clientes e títulos visíveis/);
  q('[data-copy]').click();
  await flush();
  assert.equal(copied, q('.q-link a').href);
  assert.match(copied, /^https:\/\/studio\.example\/api\/acompanhar\/[a-f0-9-]{36}$/);
});

test('pop-up de disponibilidade minimiza, acompanha a navegação e encerra sem apagar rascunhos', async (t) => {
  const dom = new JSDOM('<aside hidden></aside><textarea>Rascunho</textarea>', {
    pretendToBeVisual: true,
  });
  const win = dom.window;
  t.after(() => win.close());
  win.scrollTo = () => {};
  const host = win.document.querySelector('aside');
  let queue = false,
    locked = false,
    notice = { text: 'Pausa <teste>', since: 100, until: null };
  const api = async (path, opts) => {
    if (path === 'queue') {
      assert.equal(JSON.parse(opts.body).since, 100);
      notice = null;
    }
    return Response.json({ notice });
  };
  const popup = createNoticePopup(
    host,
    api,
    () => {},
    () => locked,
    () => queue,
    () => {
      queue = true;
    },
  );
  await popup.sync();
  assert.equal(host.hidden, false);
  assert.equal(host.querySelector('p').textContent, notice.text);
  host.querySelector('.availability-head').click();
  assert.equal(host.querySelector('#availability-body').hidden, true);
  host.querySelector('.availability-head').click();
  host.querySelector('[data-open-queue]').click();
  await popup.sync();
  assert.equal(host.hidden, true);
  queue = false;
  await popup.sync();
  assert.equal(host.hidden, false);
  host.querySelector('[data-stop-notice]').click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(host.hidden, true);
  assert.equal(notice, null);
  assert.equal(win.document.querySelector('textarea').value, 'Rascunho');
  popup.receive({ text: 'Pausa', since: 101, until: Date.now() + 25 });
  assert.equal(host.hidden, false);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(host.hidden, true);
  popup.receive({ text: 'Pausa', since: 102 });
  locked = true;
  await popup.sync();
  assert.equal(host.hidden, true);
});
