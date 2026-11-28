import { generateRequestDetails } from 'web-push';
import { integrationState } from './integrations.js';
import {
  buildReportBundle,
  periodLabel,
  reportEntries,
  shiftPeriod,
  studioDay,
  studioTime,
} from '../src/report-data.js';
import { alertEvents, alertTypes, emptyAlerts } from '../src/alert-data.js';
import { excelReport, executiveSummary, pdfReport } from './report-files.js';

const emptySettings = () => ({ alerts: emptyAlerts(), recipients: [] });
const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const emailReady = (env) => Boolean(env.RESEND_API_KEY && env.REPORT_FROM_EMAIL);
const pushReady = (env) =>
  Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);
const validEmail = (email) =>
  typeof email === 'string' &&
  email.length <= 254 &&
  /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email);
const time = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const modes = ['general', 'companies', 'both'];
const mailTime = '00:10';
const mailWindow = 7;
const minute = 60000;
const mailSchedule = (now) => {
  const day = studioDay(now);
  const month = day.slice(0, 7);
  const firstDay = day.endsWith('-01');
  const beforeDispatch = firstDay && studioTime(now) < mailTime;
  return {
    period: shiftPeriod(month, -1),
    next: beforeDispatch ? day : shiftPeriod(month, 1) + '-01',
    due: day.slice(8) <= String(mailWindow).padStart(2, '0') && !beforeDispatch,
  };
};
const settingsRow = async (db) => {
  const row = await db.prepare('SELECT data FROM automation_settings WHERE id=1').first();
  return row ? JSON.parse(row.data) : emptySettings();
};

async function sourceData(env) {
  const [row, { companies }] = await Promise.all([
    env.DB.prepare('SELECT data FROM workspace WHERE id=1').first(),
    integrationState(env),
  ]);
  const workspace = row?.data ? JSON.parse(row.data) : { jobs: [], rate: 1 };
  return { entries: reportEntries(workspace, companies), companies, rate: workspace.rate };
}

function validSubscription(value) {
  try {
    const url = new URL(value.endpoint);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      value.endpoint.length <= 2048 &&
      url.pathname.length > 1 &&
      /^(fcm\.googleapis\.com|(?:[a-z0-9-]+\.)?push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)?push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(
        url.hostname,
      ) &&
      /^[\w-]{87}$/.test(value.keys?.p256dh) &&
      /^[\w-]{22}$/.test(value.keys?.auth)
    );
  } catch {
    return false;
  }
}

export async function handleAutomationAPI(request, env) {
  const url = new URL(request.url);
  const { pathname: path, searchParams } = url;
  if (path === '/api/reports/export' && request.method === 'GET') {
    const period = searchParams.get('period') || '';
    const scope = searchParams.get('scope') || '';
    const month = searchParams.get('month');
    const format = searchParams.get('format');
    if (
      !/^(19\d{2}|20\d{2}|21\d{2})(-(0[1-9]|1[0-2]))?$/.test(period) ||
      !['pdf', 'xlsx'].includes(format) ||
      (month !== null &&
        (period.length !== 4 ||
          !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
          !month.startsWith(period)))
    )
      return json({ error: 'Formato ou período inválido.' }, 400);
    const { entries, companies, rate } = await sourceData(env);
    if (scope && scope !== 'own' && !companies.some((c) => c.id === scope))
      return json({ error: 'Empresa indisponível.' }, 404);
    const report = buildReportBundle(entries, rate, month || period, scope);
    if (scope) report.name = companies.find((c) => c.id === scope)?.name || 'Meus trabalhos';
    return new Response(format === 'pdf' ? pdfReport(report) : excelReport(report), {
      headers: {
        'Content-Type':
          format === 'pdf'
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="relatorio-${period}.${format}"`,
        'Cache-Control': 'no-store',
      },
    });
  }
  if (path === '/api/automation' && request.method === 'GET') {
    const now = Date.now();
    const schedule = mailSchedule(now);
    const [settings, deliveries] = await Promise.all([
      settingsRow(env.DB),
      env.DB.prepare(
        "SELECT recipient, event, attempt, sent, result FROM automation_deliveries WHERE kind='mail' AND event>=? ORDER BY attempt DESC LIMIT 150",
      )
        .bind(shiftPeriod(schedule.period, -2))
        .all(),
    ]);
    const active = new Set(settings.recipients.filter((r) => r.active).map((r) => r.email));
    return json({
      ...settings,
      mailSchedule: {
        ...schedule,
        time: mailTime,
        deliveries: deliveries.results.filter((entry) => active.has(entry.recipient)),
      },
      mailReady: emailReady(env),
      pushKey: pushReady(env) ? env.VAPID_PUBLIC_KEY : '',
    });
  }
  if (path === '/api/automation' && request.method === 'PUT') {
    const previous = await settingsRow(env.DB);
    const data = await request.json();
    const { alerts, recipients } = data;
    if (
      !alerts ||
      !time(alerts.start) ||
      !time(alerts.end) ||
      !Number.isInteger(alerts.goal) ||
      alerts.goal < 0 ||
      alerts.goal > 100000 ||
      Object.keys(alertTypes).some((key) => typeof alerts.types?.[key] !== 'boolean') ||
      !Array.isArray(recipients) ||
      recipients.length > 50 ||
      recipients.some(
        (r) => !validEmail(r?.email) || typeof r.active !== 'boolean' || !modes.includes(r.mode),
      )
    )
      return json({ error: 'Revise os horários, a meta e os destinatários.' }, 400);
    const saved = {
      alerts: {
        start: alerts.start,
        end: alerts.end,
        goal: alerts.goal,
        types: Object.fromEntries(Object.keys(alertTypes).map((key) => [key, alerts.types[key]])),
      },
      recipients: recipients.map(({ email, active, mode }) => ({
        email: email.toLowerCase(),
        active,
        mode,
        activeSince: active
          ? previous.recipients.find((r) => r.email === email.toLowerCase() && r.active)
              ?.activeSince || studioDay()
          : null,
      })),
    };
    if (new Set(saved.recipients.map((r) => r.email)).size !== recipients.length)
      return json({ error: 'Cada destinatário deve ter um e-mail único.' }, 400);
    await env.DB.prepare(
      'INSERT INTO automation_settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
    )
      .bind(JSON.stringify(saved))
      .run();
    return json({ ok: true });
  }
  if (path === '/api/automation/device' && ['POST', 'DELETE'].includes(request.method)) {
    const value = await request.json();
    if (request.method === 'DELETE' && typeof value?.endpoint === 'string') {
      await env.DB.prepare('DELETE FROM push_devices WHERE endpoint=?').bind(value.endpoint).run();
      return json({ ok: true });
    }
    if (!pushReady(env) || !validSubscription(value))
      return json({ error: 'Push indisponível para este navegador.' }, 400);
    const {
      endpoint,
      keys: { p256dh, auth },
    } = value;
    await env.DB.prepare(
      'INSERT INTO push_devices(endpoint,subscription) VALUES(?,?) ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription',
    )
      .bind(endpoint, JSON.stringify({ endpoint, keys: { p256dh, auth } }))
      .run();
    return json({ ok: true });
  }
  return null;
}

async function deliver(db, kind, recipient, event, now, makePayload, send) {
  const key = [kind, recipient, event];
  const isMail = kind === 'mail';
  let row = await db
    .prepare(
      'SELECT payload,attempt,sent,first_attempt,result FROM automation_deliveries WHERE kind=? AND recipient=? AND event=?',
    )
    .bind(...key)
    .first();
  const cutoff = now - (isMail ? 15 : 5) * minute;
  if (row?.sent || row?.attempt > cutoff || row?.result === 'review') return;
  if (
    isMail &&
    row &&
    !['rejected', 'unavailable'].includes(row.result) &&
    now - (row.first_attempt ?? row.attempt) >= 23 * 60 * minute
  ) {
    await db
      .prepare(
        "UPDATE automation_deliveries SET result='review' WHERE kind=? AND recipient=? AND event=? AND sent=0",
      )
      .bind(...key)
      .run();
    return;
  }
  if (!row) {
    const payload = makePayload();
    const result = await db
      .prepare(
        'INSERT OR IGNORE INTO automation_deliveries(kind,recipient,event,payload,attempt,first_attempt) VALUES (?,?,?,?,?,?)',
      )
      .bind(...key, JSON.stringify(payload), now, now)
      .run();
    if (!result.meta.changes) return;
    row = { payload: JSON.stringify(payload) };
  } else {
    const result = await db
      .prepare(
        `UPDATE automation_deliveries SET attempt=?,first_attempt=CASE WHEN result IN ('rejected','unavailable') THEN ? ELSE COALESCE(first_attempt,attempt) END,result=NULL WHERE kind=? AND recipient=? AND event=? AND sent=0 AND attempt<=?`,
      )
      .bind(now, now, ...key, cutoff)
      .run();
    if (!result.meta.changes) return;
  }
  let result;
  try {
    result = await send(JSON.parse(row.payload));
  } catch (error) {
    if (!isMail) throw error;
    result = 'uncertain';
  }
  if (result === true)
    await db
      .prepare(
        "UPDATE automation_deliveries SET sent=1,payload='',result='accepted' WHERE kind=? AND recipient=? AND event=?",
      )
      .bind(...key)
      .run();
  else if (isMail)
    await db
      .prepare(
        'UPDATE automation_deliveries SET result=? WHERE kind=? AND recipient=? AND event=? AND attempt=?',
      )
      .bind(result, ...key, now)
      .run();
}

function emailPayload(entries, companies, rate, period, mode) {
  const lastDay = new Date(Date.parse(shiftPeriod(period, 1) + '-01') - 86400000)
    .toISOString()
    .slice(0, 10);
  const general = buildReportBundle(entries, rate, period, '', lastDay, true);
  const reports = mode === 'companies' ? [] : [general];
  if (mode !== 'general') {
    const names = new Map([['own', 'Meus trabalhos'], ...companies.map((c) => [c.id, c.name])]);
    for (const [id, name] of names)
      reports.push({ ...buildReportBundle(entries, rate, period, id, lastDay, true), name });
  }
  const summarize = (report) =>
    report.name +
    '\n' +
    'Mês: ' +
    periodLabel(report.month.period) +
    '\n' +
    executiveSummary(report.month) +
    '\n\nAcumulado de ' +
    report.year.period +
    '\n' +
    executiveSummary(report.year);
  const attachments = reports.map((report, index) => ({
    filename: `relatorio-${period}-${index + 1}-${report.name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 50)}.pdf`,
    content: Buffer.from(pdfReport(report)).toString('base64'),
  }));
  return {
    attachments,
    summary: mode === 'companies' ? reports.map(summarize).join('\n\n') : summarize(general),
  };
}

export async function runAutomation(env, { now = Date.now(), fetcher = fetch } = {}) {
  const mail = emailReady(env);
  const push = pushReady(env);
  if (!mail && !push) return;
  const db = env.DB;
  const { alerts, recipients } = await settingsRow(db);
  const schedule = mailSchedule(now);
  const targets = mail && schedule.due ? recipients.filter((r) => r.active) : [];
  const currentTime = studioTime(new Date(now));
  const withinHours =
    alerts.start === alerts.end ||
    (alerts.start < alerts.end
      ? alerts.start <= currentTime && currentTime < alerts.end
      : currentTime >= alerts.start || currentTime < alerts.end);
  const devices =
    push && withinHours && Object.values(alerts.types).some(Boolean)
      ? (await db.prepare('SELECT * FROM push_devices').all()).results
      : [];
  if (!targets.length && !devices.length) return;
  const { entries, companies, rate } = await sourceData(env);
  const previous = schedule.period;
  const payloads = new Map();
  for (const target of targets) {
    await deliver(
      db,
      'mail',
      target.email,
      previous,
      now,
      () => {
        if (!payloads.has(target.mode))
          payloads.set(target.mode, emailPayload(entries, companies, rate, previous, target.mode));
        return payloads.get(target.mode);
      },
      async ({ attachments, summary }) => {
        const digest = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(target.email),
        );
        const key = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(
          '',
        );
        const response = await fetcher('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + env.RESEND_API_KEY,
            'Content-Type': 'application/json',
            'Idempotency-Key': 'thumbs-report-' + previous + '-' + key,
          },
          body: JSON.stringify({
            from: env.REPORT_FROM_EMAIL,
            to: [target.email],
            subject: 'Thumbs Studio | Fechamento de ' + periodLabel(previous),
            text: 'Resumo executivo · ' + previous + '\n\n' + summary,
            attachments,
          }),
          signal: AbortSignal.timeout(30000),
        });
        if (response.ok) return true;
        if (response.status === 429) return 'unavailable';
        return response.status < 500 && response.status !== 409 ? 'rejected' : 'uncertain';
      },
    ).catch(() => console.error('Falha ao processar relatório mensal.'));
  }
  const events = devices.length ? alertEvents(entries, companies, alerts, now) : [];
  for (const device of devices) {
    for (const event of events) {
      await deliver(
        db,
        'push',
        device.endpoint,
        event.id,
        now,
        () => event,
        async (payload) => {
          const details = generateRequestDetails(
            JSON.parse(device.subscription),
            JSON.stringify(payload),
            {
              TTL: event.id.startsWith('soon:') ? 300 : 3600,
              vapidDetails: {
                subject: env.VAPID_SUBJECT,
                publicKey: env.VAPID_PUBLIC_KEY,
                privateKey: env.VAPID_PRIVATE_KEY,
              },
            },
          );
          const response = await fetcher(details.endpoint, {
            method: 'POST',
            headers: details.headers,
            body: details.body,
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
          });
          if ([404, 410].includes(response.status)) {
            await db
              .prepare('DELETE FROM push_devices WHERE endpoint=?')
              .bind(device.endpoint)
              .run();
            return true;
          }
          return response.ok;
        },
      ).catch(() => console.error('Falha ao enviar notificação push.'));
    }
  }
}
