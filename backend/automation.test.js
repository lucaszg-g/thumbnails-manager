import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import { generateVAPIDKeys } from 'web-push';
import { openDatabase } from './sqlite.js';
import { handleAutomationAPI, runAutomation } from './automation.js';
import { buildReport, dailyEarnings, reportEntries } from '../src/report-data.js';

const fixture = {
  rate: 5,
  jobs: [
    {
      id: 'one',
      projectId: 'shared',
      title: 'Thumb 1',
      value: 20,
      status: 'delivered',
      created: '2026-10-05',
      paid: true,
      paidAt: '2026-11-01',
      deadline: '2026-10-25',
      statusHistory: [{ status: 'delivered', at: '2026-11-01T01:00:00Z' }],
    },
    {
      id: 'two',
      projectId: 'shared',
      title: 'Thumb 2',
      value: 200,
      currency: 'BRL',
      status: 'delivered',
      created: '2026-10-18',
      paid: false,
      deadline: '2026-10-25',
      statusHistory: [{ status: 'delivered', at: '2026-10-20T15:00:00Z' }],
    },
  ],
};
test('recebimentos seguem a data do pagamento e produção agrupa o mesmo projeto', () => {
  const entries = reportEntries(fixture, []);
  assert.equal(dailyEarnings(entries, 5, '2026-11-01'), 100);
  assert.equal(dailyEarnings(entries, 5, '2026-10-31'), 0);
  const report = buildReport(entries, 5, '2026-10', '', '2026-11-01');
  assert.deepEqual(report.current, {
    earned: 300,
    received: 0,
    outstanding: 200,
    dated: 2,
    late: 1,
    thumbnails: 2,
    opened: 2,
    projects: 1,
    onTime: 50,
  });
});

test('exporta PDF e Excel e envia o fechamento mensal uma vez por destinatário ativo', async (t) => {
  const DB = openDatabase(':memory:');
  t.after(() => DB.close());
  await DB.prepare('UPDATE workspace SET data=? WHERE id=1').bind(JSON.stringify(fixture)).run();
  const env = { DB, RESEND_API_KEY: 'test', REPORT_FROM_EMAIL: 'studio@example.com' };
  for (const format of ['pdf', 'xlsx']) {
    const result = await handleAutomationAPI(
      new Request('https://example.com/api/reports/export?period=2026-10&format=' + format),
      env,
    );
    assert.equal(result.status, 200);
    const bytes = new Uint8Array(await result.arrayBuffer());
    if (format === 'pdf') assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), '%PDF');
    else {
      const sheets = unzipSync(bytes);
      assert.ok(sheets['xl/worksheets/sheet4.xml']);
      assert.match(new TextDecoder().decode(sheets['xl/workbook.xml']), /Mensal do ano/);
    }
  }
  const settings = {
    alerts: {
      types: { late: false, soon: false, goal: false, report: false, finance: false, admin: false },
      start: '08:00',
      end: '22:00',
      goal: 2,
    },
    recipients: [
      { email: 'active@example.com', active: true, mode: 'both' },
      { email: 'paused@example.com', active: false, mode: 'general' },
    ],
  };
  await DB.prepare('INSERT INTO automation_settings VALUES (1,?)')
    .bind(JSON.stringify(settings))
    .run();
  const messages = [];
  const fetcher = async (_url, options) => {
    messages.push(JSON.parse(options.body));
    return new Response(null, { status: 200 });
  };
  await runAutomation(env, { now: Date.parse('2026-11-01T02:59:00Z'), fetcher });
  await runAutomation(env, { now: Date.parse('2026-11-01T03:09:00Z'), fetcher });
  assert.equal(messages.length, 0);
  const now = Date.parse('2026-11-01T03:10:00Z');
  await runAutomation(env, { now, fetcher });
  await runAutomation(env, { now: now + 600000, fetcher });
  assert.equal(messages.length, 1);
  assert.deepEqual(messages[0].to, ['active@example.com']);
  assert.equal(messages[0].attachments.length, 2);
  assert.match(messages[0].text, /Thumbs produzidas: 2/);
  assert.match(messages[0].text, /Acumulado de 2026/);
  assert.doesNotMatch(messages[0].text, /Recebimentos: R\$ 100,00/);
  const delivery = await DB.prepare(
    "SELECT sent,result FROM automation_deliveries WHERE kind='mail'",
  ).first();
  assert.equal(delivery.sent, 1);
  assert.equal(delivery.result, 'accepted');
});

test('push respeita a janela e evita repetir o mesmo evento', async (t) => {
  const DB = openDatabase(':memory:');
  t.after(() => DB.close());
  await DB.prepare('UPDATE workspace SET data=? WHERE id=1').bind(JSON.stringify(fixture)).run();
  const keys = generateVAPIDKeys();
  const env = {
    DB,
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey,
    VAPID_SUBJECT: 'mailto:studio@example.com',
  };
  const settings = {
    alerts: { types: { finance: true }, start: '08:00', end: '22:00', goal: 0 },
    recipients: [],
  };
  await DB.prepare('INSERT INTO automation_settings VALUES (1,?)')
    .bind(JSON.stringify(settings))
    .run();
  const endpoint = 'https://fcm.googleapis.com/fcm/send/test';
  const subscription = {
    endpoint,
    keys: { p256dh: generateVAPIDKeys().publicKey, auth: 'AAAAAAAAAAAAAAAAAAAAAA' },
  };
  const result = await handleAutomationAPI(
    new Request('https://example.com/api/automation/device', {
      method: 'POST',
      body: JSON.stringify(subscription),
    }),
    env,
  );
  assert.equal(result.status, 200);
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, options });
    return new Response(null, { status: 201 });
  };
  await runAutomation(env, { now: Date.parse('2026-11-01T09:00:00Z'), fetcher });
  assert.equal(requests.length, 0);
  await runAutomation(env, { now: Date.parse('2026-11-01T12:00:00Z'), fetcher });
  await runAutomation(env, { now: Date.parse('2026-11-01T13:00:00Z'), fetcher });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, endpoint);
  assert.equal(requests[0].options.headers['Content-Encoding'], 'aes128gcm');
});
