import { plan } from './queue-plan.js';
import { trackingPage } from './tracking.js';
import { integrationState, syncIntegrations } from './integrations.js';
const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function queueAPI(env, action, token, version, ctx) {
  const db = env.DB,
    now = Date.now();
  const missing = () =>
    new Response('Link indisponível ou expirado.', {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    });
  const link = token
    ? await db
        .prepare(
          'SELECT queue_links.*, changed_at, notice_at, notice_until, notice FROM queue_links CROSS JOIN queue_settings WHERE queue_settings.id=1 AND token=? AND disabled=0 AND (expires IS NULL OR expires>?)',
        )
        .bind(token, now)
        .first()
    : null;
  if (token && !link) return missing();
  if (link) {
    // Even an unchanged version needs to check for new portal data.
    if (env.CALENDAR_ENCRYPTION_KEY && (ctx || env.LOCAL)) {
      const task = syncIntegrations(env, { active: true }).catch(() =>
        console.error('Falha ao atualizar empresas da fila.'),
      );
      ctx?.waitUntil(task);
    }
    const visible =
      link.show_notice && link.notice && (!link.notice_until || link.notice_until > now);
    if (!visible) link.notice = '';
    link.version =
      String(link.changed_at ?? 0) +
      (link.show_client ? '-client' : '') +
      (visible ? '-' + link.notice_at : '');
  }
  if (link && version === link.version)
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'private, no-store' } });
  const settings = await db.prepare('SELECT * FROM queue_settings WHERE id=1').first();
  const data =
    JSON.parse((await db.prepare('SELECT data FROM workspace WHERE id=1').first()).data || '{}') ||
    {};
  const { companies } = await integrationState(env);
  const clients = new Map((data.clients || []).map((c) => [c.id, c.name]));
  const jobs = [
    ...(data.jobs || []).map((j) => ({
      ...j,
      key: 'own:' + j.id,
      source: 'own',
      group: 'own:' + j.clientId,
      groupName: clients.get(j.clientId) || 'Avulso',
    })),
    ...companies.flatMap((c) =>
      c.jobs
        .filter((j) => j.kind !== 'adjustment')
        .map((j) => ({
          ...j,
          key: c.id + ':' + j.id,
          source: c.id,
          group: c.id,
          groupName: c.name,
        })),
    ),
  ];
  const stale = companies.some((c) => c.error);
  const result = plan(jobs, settings, now);
  const owners = new Map(jobs.map((j) => [j.group, j.groupName]));
  const lookup = new Map(jobs.map((j) => [j.key, j]));
  function describe(l) {
    const job = lookup.get(l.job);
    const owner = l.owner ?? job?.group;
    const end = lookup.get(l.until_job);
    const available =
      owners.has(owner) &&
      (!l.job || job?.group === owner) &&
      (!l.until_job || (end?.group === owner && end.status !== 'delivered'));
    return {
      ...l,
      owner,
      available,
      name: owners.get(owner) || 'Indisponível',
      title: l.job ? job?.title || 'Trabalho indisponível' : 'Todas as thumbnails',
      client: job && job.source !== 'own' ? job.client : undefined,
      untilTitle: end?.title,
    };
  }
  if (link) {
    const { owner, available, name } = describe(link);
    if (!available) return missing();
    const mine = result.rows.filter((r) => (link.job ? r.key === link.job : r.owner === owner));
    const delivered = jobs
      .filter(
        (j) => j.status === 'delivered' && j.group === owner && (!link.job || j.key === link.job),
      )
      .map((j) => ({
        key: j.key,
        title: j.title,
        status: 'delivered',
        completed:
          Date.parse(
            j.completedAt ||
              j.approvedAt ||
              j.statusHistory?.findLast((e) => e.status === 'delivered')?.at ||
              j.activityHistory?.findLast((e) => ['approved', 'delivered'].includes(e.type))?.at,
          ) || null,
        created: Date.parse(j.createdAt || j.created) || 0,
      }))
      .sort((a, b) => (b.completed || b.created) - (a.completed || a.created))
      .slice(0, 5);
    const items = [...mine, ...delivered];
    for (const item of items) {
      const job = lookup.get(item.key);
      if (job.source === 'own') continue;
      item.companyJob = true;
      item.deadline = job.deadline;
      item.requested = job.created;
      if (link.show_client) {
        item.client = job.client && job.client !== 'Cliente' ? job.client : 'Não informado';
      }
      if (job.sourceStatus === 'approved') item.approved = true;
      if (
        link.show_client &&
        link.show_titles &&
        /^https:\/\/[a-z0-9.-]+\/storage\/v1\/object\/public\/[^?#]+$/i.test(job.thumbnail)
      )
        item.image = job.thumbnail;
    }
    return trackingPage(
      result.rows,
      items,
      now,
      stale,
      { ...link, name: link.show_client ? name : '', ownerName: name },
      settings,
    );
  }
  const bad = () => json({ error: 'A fila mudou. Atualize e tente novamente.' }, 409);
  if (action) {
    const { type, key } = action;
    if (type === 'notice') {
      const keep = action.duration === 'keep' && settings.notice_until > now;
      if (
        typeof action.text !== 'string' ||
        action.text.length > 240 ||
        (!keep && ![0, 15, 30, 60, 90, 120, 180, 240].includes(action.duration))
      )
        return json({ error: 'Confira a mensagem e a duração.' }, 400);
      const text = action.text.trim();
      const change = await db
        .prepare(
          'UPDATE queue_settings SET notice=?,notice_at=max(notice_at+1,?),notice_until=? WHERE id=1 AND notice_at=?',
        )
        .bind(
          text,
          now,
          keep
            ? settings.notice_until
            : text && action.duration
              ? now + action.duration * 60000
              : null,
          action.since ?? settings.notice_at,
        )
        .run();
      if (!change.meta.changes)
        return json({ error: 'O aviso mudou. Confira a mensagem atual antes de encerrar.' }, 409);
      return queueAPI(env, null);
    } else if (type === 'clientVisibility') {
      if (typeof action.token !== 'string' || typeof action.showClient !== 'boolean') return bad();
      const change = await db
        .prepare('UPDATE queue_links SET show_client=? WHERE token=?')
        .bind(Number(action.showClient), action.token)
        .run();
      if (!change.meta.changes) return bad();
    } else if (type === 'visibility') {
      if (typeof action.token !== 'string' || typeof action.showNotice !== 'boolean') return bad();
      const change = await db
        .prepare('UPDATE queue_links SET show_notice=? WHERE token=?')
        .bind(Number(action.showNotice), action.token)
        .run();
      if (!change.meta.changes) return bad();
    } else if (type === 'revoke' || type === 'toggle') {
      if (typeof action.token !== 'string') return bad();
      if (type === 'revoke')
        await db.prepare('DELETE FROM queue_links WHERE token=?').bind(action.token).run();
      else if (typeof action.disabled === 'boolean')
        await db
          .prepare('UPDATE queue_links SET disabled=? WHERE token=?')
          .bind(Number(action.disabled), action.token)
          .run();
      else return bad();
    } else if (type === 'share') {
      const { owner, minutes = 43200, until = null } = action;
      const matches = (k) => result.rows.some((r) => r.key === k && r.owner === owner);
      if (
        !result.rows.some((r) => r.owner === owner) ||
        (key !== null && !matches(key)) ||
        (until !== null && (!matches(until) || (key !== null && key !== until))) ||
        (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 525600)) ||
        (until !== null && minutes !== null)
      )
        return bad();
      await db
        .prepare(
          'INSERT INTO queue_links(job,owner,token,expires,until_job,show_titles,show_others,show_client,show_notice) VALUES(?,?,?,?,?,?,?,?,?)',
        )
        .bind(
          key,
          owner,
          crypto.randomUUID(),
          minutes === null ? null : now + minutes * 60000,
          until,
          Number(action.showTitles === true),
          Number(action.showOthers === true),
          Number(action.showClient === true),
          Number(
            action.showNotice === undefined
              ? ['workview', 'ohero'].includes(owner)
              : action.showNotice === true,
          ),
        )
        .run();
    } else {
      let { mode, alternate } = settings,
        positions = [];
      if (type === 'move') {
        positions = result.rows.filter((r) => r.status === 'briefing').map((r) => r.key);
        const i = positions.indexOf(key);
        const to =
          action.target !== undefined
            ? positions.indexOf(action.target)
            : [1, -1].includes(action.step)
              ? i + action.step
              : -1;
        if (i < 0 || to === i || !positions[to]) return bad();
        positions.splice(i, 1);
        positions.splice(to, 0, key);
      } else if (
        type === 'auto' &&
        ['deadline', 'created', 'priority'].includes(action.mode) &&
        typeof action.alternate === 'boolean'
      ) {
        mode = action.mode;
        alternate = Number(action.alternate);
      } else return bad();
      const updated = await db
        .prepare(
          'UPDATE queue_settings SET mode=?,alternate=?,minutes=60,positions=?,revision=revision+1 WHERE id=1 AND revision=?',
        )
        .bind(mode, alternate, JSON.stringify(positions), action.revision)
        .run();
      if (!updated.meta.changes) return bad();
      return queueAPI(env, null);
    }
  }
  const { results: links } = await db
    .prepare('SELECT * FROM queue_links WHERE expires IS NULL OR expires>? ORDER BY rowid DESC')
    .bind(now)
    .all();
  return json({
    ...result,
    settings,
    notice:
      settings.notice && (!settings.notice_until || settings.notice_until > now)
        ? { text: settings.notice, since: settings.notice_at, until: settings.notice_until }
        : null,
    stale,
    links: links.map(describe),
  });
}
