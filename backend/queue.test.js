import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan } from './queue-plan.js';
import { openDatabase } from './sqlite.js';
import { handleAPI } from './api.js';

const now = Date.parse('2026-12-12T15:00:00Z');
const settings = { mode: 'deadline', alternate: 1, positions: '[]', minutes: 60 };
const job = (key, group, n) => ({
  key,
  group,
  status: 'briefing',
  createdAt: `2026-12-0${9 - n}`,
  deadline: `2026-12-1${n}`,
});
test('alterna empresas, respeita produção, datas e sequência manual', () => {
  const jobs = [
    job('a', 'ohero', 1),
    job('b', 'ohero', 2),
    job('c', 'workview', 3),
    job('d', 'workview', 4),
  ];
  const order = (options = {}) =>
    plan(jobs, { ...settings, ...options }, now)
      .rows.map((r) => r.key)
      .join('');
  assert.equal(order(), 'acbd');
  assert.equal(order({ alternate: 0 }), 'abcd');
  assert.equal(order({ mode: 'created' }), 'dbca');
  assert.equal(order({ positions: '["b","d","a","c"]' }), 'bdac');
  jobs[1].status = 'production';
  assert.equal(order(), 'bcad');
  jobs[1].status = 'delivered';
  assert.equal(order(), 'cad');
});
test('usa uma hora por thumbnail mesmo com histórico e desconta o tempo já trabalhado', () => {
  const done = [20, 40, 200].map((n) => ({
    status: 'delivered',
    group: 'a',
    elapsedMs: n * 60000,
  }));
  const active = { ...job('1', 'a', 1), status: 'production', timerStartedAt: now - 10 * 60000 };
  const { rows } = plan(
    [...done, active, job('2', 'b', 2), { ...job('3', 'b', 3), status: 'review' }],
    settings,
    now,
  );
  assert.deepEqual(
    rows.map((r) => r.eta),
    [now + 50 * 60000, now + 110 * 60000, null],
  );
  const portal = {
    status: 'delivered',
    activityHistory: [
      { type: 'production', at: '2026-12-10T12:00Z' },
      { type: 'review', at: '2026-12-10T12:30Z' },
    ],
  };
  assert.equal(plan([portal], { ...settings, minutes: 25 }, now).typical, 60);
  assert.equal(plan([], settings, now).typical, 60);
});
test('link individual só expõe acompanhamento, reflete mudanças e pode ser revogado', async (t) => {
  const DB = openDatabase(':memory:');
  t.after(() => DB.close());
  const env = { DB, ACCESS_KEY: 'private-secret' };
  const jobs = [
    { id: 'private-id', title: 'Título secreto', clientId: 'c', status: 'briefing', value: 987654 },
  ];
  const save = () =>
    DB.prepare('UPDATE workspace SET data=? WHERE id=1')
      .bind(
        JSON.stringify({
          clients: [{ id: 'c', name: 'Cliente privado' }],
          jobs,
          notes: [{ body: 'Nota secreta' }],
        }),
      )
      .run();
  await save();
  await DB.prepare('INSERT INTO integrations(id,name,credentials,snapshot) VALUES(?,?,?,?)')
    .bind(
      'workview',
      'Sharps',
      'credentials',
      JSON.stringify([
        {
          id: 'w',
          title: 'Outro segredo',
          status: 'production',
          client: 'Charles <Viro>',
          deadline: '2026-12-14T02:59:00Z',
          created: '2026-12-10',
          thumbnail: 'https://example.org/storage/v1/object/public/thumbs/card.png',
        },
        { id: 'cash', kind: 'adjustment', status: 'briefing' },
      ]),
    )
    .run();
  const request = (path, action, auth = false) =>
    handleAPI(
      new Request('https://example.org/api/' + path, {
        method: action ? 'POST' : 'GET',
        headers: auth ? { Authorization: 'Bearer ' + env.ACCESS_KEY } : {},
        body: action ? JSON.stringify(action) : undefined,
      }),
      env,
    );
  const admin = async (action) => (await request('queue', action, true)).json();
  const key = 'own:private-id';
  assert.equal(
    (await request('queue', { type: 'share', key, owner: 'workview' }, true)).status,
    409,
  );
  assert.equal(
    (
      await request(
        'queue',
        { type: 'share', key: null, owner: 'workview', minutes: null, until: key },
        true,
      )
    ).status,
    409,
  );
  const byOwner = await admin({ type: 'share', owner: 'workview', key: null, minutes: 60 });
  const timed = byOwner.links[0];
  assert.ok(Math.abs(timed.expires - Date.now() - 3600000) < 10000);
  const timedPath = 'acompanhar/' + timed.token;
  assert.equal((await request(timedPath)).status, 200);
  await admin({ type: 'toggle', token: timed.token, disabled: true });
  assert.equal((await request(timedPath)).status, 404);
  await admin({ type: 'toggle', token: timed.token, disabled: false });
  assert.equal((await request(timedPath)).status, 200);
  const named = await admin({
    type: 'share',
    owner: 'workview',
    key: 'workview:w',
    showClient: true,
    showTitles: true,
  });
  assert.equal(named.links[0].client, 'Charles <Viro>');
  const namedToken = named.links[0].token;
  const namedPath = 'acompanhar/' + namedToken;
  const detail = await (await request(namedPath)).text();
  assert.match(detail, /<title>Sharps · Charles &lt;Viro&gt;/);
  assert.match(detail, /<dialog id="detail-/);
  assert.match(detail, /Abrir imagem original/);
  assert.ok(detail.includes('<dt>Empresa</dt><dd>Sharps</dd>'));
  assert.ok(detail.includes('<dt>Cliente</dt><dd>Charles &lt;Viro&gt;</dd>'));
  assert.ok(detail.includes('<dd>10/12/2026</dd>'));
  assert.ok(detail.includes('<dd>13/12/2026 às 23:59</dd>'));
  assert.doesNotMatch(detail, /Abrir site da empresa|lovable\.app/);
  assert.doesNotMatch(detail, /team-portal|funcionario/);
  const { window } = new JSDOM(detail, { runScripts: 'outside-only', url: 'https://example.org/' });
  try {
    const doc = window.document;
    // jsdom exposes dialog.open but does not implement the native methods.
    window.HTMLDialogElement.prototype.showModal ??= function () {
      this.open = true;
    };
    window.HTMLDialogElement.prototype.close ??= function () {
      this.open = false;
    };
    window.fetch = async () => new Response(detail.replace('Charles', 'Viro'));
    window.eval(readFileSync(new URL('../src/tracking.js', import.meta.url), 'utf8'));
    doc.querySelector('#settings').click();
    assert.ok(doc.querySelector('#appearance[open]'));
    doc.querySelector('[data-mode="light"]').click();
    assert.equal(doc.documentElement.dataset.theme, 'light');
    const accent = doc.documentElement.style.getPropertyValue('--accent');
    doc.querySelector('[data-color="#85d5ab"]').click();
    assert.notEqual(doc.documentElement.style.getPropertyValue('--accent'), accent);
    assert.deepEqual(JSON.parse(window.localStorage.getItem('thumbs-tracking-appearance')), {
      mode: 'light',
      color: '#85d5ab',
    });
    doc.querySelector('#appearance .close').click();
    doc.querySelector('.mine .inspect').click();
    assert.ok(doc.querySelector('dialog[open]'));
    await doc.querySelector('#refresh').onclick();
    assert.match(doc.title, /Sharps · Viro/);
    assert.ok(doc.querySelector('dialog[open]'));
    doc
      .querySelector('dialog .close svg path')
      .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(doc.querySelector('dialog[open]'), null);
  } finally {
    window.close();
  }

  assert.doesNotMatch(detail, /Cliente privado|credentials/);
  await admin({ type: 'clientVisibility', token: namedToken, showClient: false });
  assert.doesNotMatch(await (await request(namedPath)).text(), /Charles|card.png|lovable.app/);
  const group = await admin({
    type: 'share',
    key: null,
    owner: 'own:c',
    minutes: null,
    until: key,
  });
  const groupPath = 'acompanhar/' + group.links[0].token;
  const groupHTML = await (await request(groupPath)).text();
  assert.ok(groupHTML.includes('Acompanhamento de</small><h1>Cliente privado</h1>'));
  assert.ok(groupHTML.includes('<title>Cliente privado · Thumbs Studio</title>'));
  const companyHTML = await (await request(timedPath)).text();
  assert.ok(companyHTML.includes('Acompanhamento de</small><h1>Sharps</h1>'));
  assert.doesNotMatch(companyHTML, /Suas thumbnails|Charles|card.png/);
  const shared = await admin({ type: 'share', key, owner: 'own:c' });
  assert.equal(shared.rows.length, 2);
  const token = shared.links[0].token;
  const path = 'acompanhar/' + token;
  const page = await request(path);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('cache-control'), /no-store/);
  const html = await page.text();
  assert.match(html, /2ª posição/);
  assert.match(html, /1 hora por thumbnail/);
  assert.match(html, /Discord/);
  assert.match(html, /prazo mais próximo/);
  assert.match(html, /uma thumbnail por rodada/);
  assert.match(html, /Em produção/);
  assert.doesNotMatch(
    html,
    /private-id|secreto|987654|Nota secreta|Outro segredo|Sharps|credentials|private-secret/,
  );
  for (const route of ['queue', 'state', 'integrations', 'storage', 'files'])
    assert.equal((await request(route)).status, 401);
  assert.equal((await request('queue', { type: 'share', key })).status, 401);
  assert.equal((await request(path, {})).status, 401);
  assert.equal((await request('acompanhar/' + crypto.randomUUID())).status, 404);
  jobs[0].status = 'delivered';
  await save();
  assert.equal((await request(groupPath)).status, 404);
  jobs[0].status = 'production';
  await save();
  assert.equal((await request(groupPath)).status, 404);
  jobs[0].status = 'delivered';
  await save();
  assert.match(await (await request(path)).text(), /Entregue/);
  await admin({ type: 'revoke', token });
  assert.equal((await request(path)).status, 404);
  const other = await admin({ type: 'share', key: 'workview:w', owner: 'workview' });
  const company = await admin({
    type: 'share',
    key: null,
    owner: 'workview',
    minutes: null,
    until: 'workview:w',
  });
  await DB.prepare("UPDATE integrations SET snapshot=? WHERE id='workview'")
    .bind(JSON.stringify([{ id: 'w', status: 'delivered' }]))
    .run();
  assert.equal((await request('acompanhar/' + company.links[0].token)).status, 404);
  await DB.prepare('UPDATE queue_links SET expires=0').run();
  assert.equal((await request('acompanhar/' + other.links[0].token)).status, 404);
});

test('acompanhamento limita os títulos ao escopo autorizado e preserva as entregas recentes', async (t) => {
  const DB = openDatabase(':memory:');
  t.after(() => DB.close());
  const jobs = [
    { id: 'current', clientId: 'a', title: 'Projeto <teste> & amigos', status: 'production' },
    { id: 'review', clientId: 'a', title: 'Correção', status: 'review' },
    { id: 'private', clientId: 'b', title: 'Não publicar', status: 'briefing' },
    ...Array.from({ length: 6 }, (_, i) => ({
      id: 'done' + i,
      title: 'Finalizado ' + i,
      clientId: 'a',
      status: 'delivered',
      approvedAt: `2026-12-0${i + 1}T12:00:00Z`,
    })),
  ];
  await DB.prepare('UPDATE workspace SET data=? WHERE id=1')
    .bind(JSON.stringify({ jobs, clients: [{ id: 'b', name: 'Empresa & B' }] }))
    .run();
  const request = (path, body) =>
    handleAPI(
      new Request(
        'https://example.org/api/' + path,
        body
          ? {
              method: 'POST',
              headers: { Authorization: 'Bearer private-secret' },
              body: JSON.stringify(body),
            }
          : {},
      ),
      { DB, ACCESS_KEY: 'private-secret' },
    );
  async function share(key, showTitles, showOthers) {
    const data = await (
      await request('queue', { type: 'share', owner: 'own:a', key, showTitles, showOthers })
    ).json();
    return (await request('acompanhar/' + data.links[0].token)).text();
  }
  const individual = await share('own:current', true);
  assert.match(individual, /Projeto &lt;teste&gt; &amp; amigos/);
  assert.doesNotMatch(individual, /Correção|Não publicar|Finalizado/);
  const group = await share(null, true);
  assert.match(group, /Correção/);
  assert.match(group, /Finalizado 5/);
  assert.equal((group.match(/class="progress"/g) || []).length, 1);
  assert.match(group, /<details class="fold" id="deliveries"><summary>.*Últimas entregas <b>5/);
  assert.match(group, /<section class="studio" id="studio">/);
  assert.equal((group.match(/data-status="delivered"/g) || []).length, 5);
  assert.doesNotMatch(group, /Não publicar|Finalizado 0|<teste>/);
  assert.doesNotMatch(group, /Empresa &amp; B/);
  assert.match(group, /Não há próxima thumbnail/);
  const visible = await share(null, false, true);
  assert.match(visible, /Empresa &amp; B · Não publicar/);
  assert.doesNotMatch(visible, /Projeto|Correção|Finalizado/);
  const anonymous = await share(null, false);
  assert.match(anonymous, /Thumbnail #/);
  assert.doesNotMatch(anonymous, /Projeto|Correção|Finalizado|Não publicar/);
});

test('link acompanha ordem e status sem alterar o horário por consulta ou nota privada', async (t) => {
  const DB = openDatabase(':memory:');
  t.after(() => DB.close());
  const env = { DB, LOCAL: true };
  const jobs = ['a', 'b'].map((id) => ({ id, clientId: 'c', title: id, status: 'briefing' }));
  const save = (notes) =>
    DB.prepare('UPDATE workspace SET data=? WHERE id=1')
      .bind(JSON.stringify({ jobs, notes }))
      .run();
  await save([]);
  const post = async (body) =>
    (
      await handleAPI(
        new Request('https://studio.example/api/queue', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
        env,
      )
    ).json();
  const { links, settings } = await post({ type: 'share', owner: 'own:c', key: 'own:b' });
  const url = 'https://studio.example/api/acompanhar/' + links[0].token;
  const read = (version) =>
    handleAPI(new Request(url, { headers: version ? { 'X-Queue-Version': version } : {} }), env);
  const version = (html) => html.match(/data-version="(\d+)"/)[1];
  const original = await (await read()).text();
  assert.match(original, /2ª posição/);
  assert.match(original, /Última atualização da fila/);
  const first = version(original);
  assert.equal(version(await (await read()).text()), first);
  await save([{ body: 'nota privada' }]);
  assert.equal((await read(first)).status, 204);
  await post({ type: 'move', key: 'own:b', step: -1, revision: settings.revision });
  const reordered = await (await read(first)).text();
  assert.match(reordered, /1ª posição/);
  assert.notEqual(version(reordered), first);
  jobs[1].status = 'review';
  await save([]);
  const updated = await (await read(version(reordered))).text();
  assert.match(updated, /Aguardando revisão/);
  assert.equal((await read(version(updated))).status, 204);
  await DB.prepare('INSERT INTO integrations(id,name,credentials,snapshot) VALUES(?,?,?,?)')
    .bind('ohero', 'oHero', 'demo', JSON.stringify([{ id: 'portal', status: 'briefing' }]))
    .run();
  const connected = version(await (await read(version(updated))).text());
  await DB.prepare('UPDATE integrations SET snapshot=snapshot,last_sync=CURRENT_TIMESTAMP').run();
  assert.equal((await read(connected)).status, 204);
  await DB.prepare('UPDATE integrations SET snapshot=?')
    .bind(JSON.stringify([{ id: 'portal', status: 'production' }]))
    .run();
  const latest = version(await (await read(connected)).text());
  await post({ type: 'toggle', token: links[0].token, disabled: true });
  assert.equal((await read(latest)).status, 404);
});

test('avisos respeitam a visibilidade por link, atualização automática e expiração', async (t) => {
  const DB = openDatabase(':memory:');
  t.after(() => DB.close());
  const env = { DB, LOCAL: true };
  await DB.prepare('UPDATE workspace SET data=? WHERE id=1')
    .bind(
      JSON.stringify({ jobs: [{ id: 'a', clientId: 'c', title: 'Exemplo', status: 'briefing' }] }),
    )
    .run();
  await DB.prepare('INSERT INTO integrations(id,name,credentials,snapshot) VALUES(?,?,?,?)')
    .bind('workview', 'Sharps', 'demo', JSON.stringify([{ id: 'test', status: 'production' }]))
    .run();
  const request = (path, body, version) =>
    handleAPI(
      new Request('https://studio.example/api/' + path, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        headers: version ? { 'X-Queue-Version': version } : {},
      }),
      env,
    );
  const post = async (body) => (await request('queue', body)).json();
  const share = async (owner, showNotice) =>
    (await post({ type: 'share', owner, key: null, showNotice })).links[0].token;
  const company = await share('workview'),
    client = await share('own:c'),
    hidden = await share('workview', false),
    visible = await share('own:c', true);
  const page = async (token, version) =>
    (await request('acompanhar/' + token, null, version)).text();
  const version = (html) => html.match(/data-version="([^"]+)"/)[1];
  const before = version(await page(client));
  const active = await post({ type: 'notice', text: 'Almoço <teste>', duration: 30 });
  assert.ok(active.notice.until > Date.now());
  for (const token of [client, hidden])
    assert.doesNotMatch(await page(token), /Almoço|availability/);
  for (const token of [company, visible]) assert.match(await page(token), /Almoço &lt;teste&gt;/);
  assert.equal((await request('acompanhar/' + client, null, before)).status, 204);
  const prior = version(await page(company));
  await post({ type: 'visibility', token: company, showNotice: false });
  assert.doesNotMatch(await page(company, prior), /Almoço/);
  await post({ type: 'visibility', token: client, showNotice: true });
  assert.match(await page(client, before), /Almoço/);
  const edited = await post({ type: 'notice', text: 'Academia', duration: 'keep' });
  assert.equal(edited.notice.until, active.notice.until);
  assert.equal(
    (await request('queue', { type: 'notice', text: '', duration: 0, since: active.notice.since }))
      .status,
    409,
  );
  assert.deepEqual((await (await request('queue/notice')).json()).notice, edited.notice);
  assert.equal(
    (
      await handleAPI(new Request('https://studio.example/api/queue/notice'), {
        DB,
        ACCESS_KEY: 'secret-key',
      })
    ).status,
    401,
  );
  assert.match(await page(visible, prior), /Academia/);
  await DB.prepare('UPDATE queue_settings SET notice_until=1').run();
  assert.doesNotMatch(await page(visible), /Academia/);
  await post({ type: 'notice', text: 'Pausa', duration: 0 });
  assert.match(await page(visible), /Pausa/);
  await post({ type: 'notice', text: '', duration: 0 });
  assert.doesNotMatch(await page(visible), /class="availability"/);
  assert.equal(
    (await request('queue', { type: 'notice', text: 'a'.repeat(241), duration: 0 })).status,
    400,
  );
});
