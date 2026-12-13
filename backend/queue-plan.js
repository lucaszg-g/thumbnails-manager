const minute = 60000;
const at = (value) => Date.parse(value) || 0;
const history = (job) =>
  job.statusHistory?.length ? job.statusHistory : job.activityHistory || [];
const stage = (event) => event.status || event.type;
function rotate(rows, previous) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.group)) groups.set(row.group, []);
    groups.get(row.group).push(row);
  }
  const order = [...groups.keys()];
  if (order.length > 1 && order[0] === previous) order.push(order.shift());
  const result = [];
  while (order.length) {
    const key = order.shift(),
      items = groups.get(key);
    result.push(items.shift());
    if (items.length) order.push(key);
  }
  return result;
}
export function plan(jobs, settings, now) {
  jobs = jobs.map((j) =>
    j.status === 'briefing' && (j.timerStartedAt || j.elapsedMs > 0)
      ? { ...j, status: 'production' }
      : j,
  );
  const done = jobs.filter((j) => j.status === 'delivered');
  const typical = 60 * minute;
  const created = (j) =>
    at(j.createdAt || (j.created?.length === 10 ? j.created + 'T00:00:00-03:00' : j.created)) ||
    Infinity;
  const due = (j) =>
    at(j.dueAt || (j.deadline?.length === 10 ? j.deadline + 'T23:59:59-03:00' : j.deadline)) ||
    Infinity;
  const compare = (a, b) =>
    settings.mode === 'created'
      ? created(a) - created(b) || due(a) - due(b)
      : (settings.mode === 'priority' &&
          Number(b.priority === 'high') - Number(a.priority === 'high')) ||
        due(a) - due(b) ||
        created(a) - created(b);
  const active = jobs
    .filter((j) => j.status === 'production')
    .sort((a, b) => Number(!!b.timerStartedAt) - Number(!!a.timerStartedAt) || compare(a, b));
  const review = jobs.filter((j) => j.status === 'review').sort(compare);
  let waiting = jobs.filter((j) => j.status === 'briefing').sort(compare);
  const last = done
    .concat(review)
    .sort(
      (a, b) =>
        at(b.completedAt || b.approvedAt || history(b).at(-1)?.at) -
        at(a.completedAt || a.approvedAt || history(a).at(-1)?.at),
    )[0];
  if (settings.alternate) waiting = rotate(waiting, active.at(-1)?.group || last?.group);
  const rank = new Map(JSON.parse(settings.positions).map((key, i) => [key, i]));
  waiting.sort((a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity));
  let cursor = now;
  const rows = [...active, ...waiting, ...review].map((job) => {
    const start =
      at(history(job).find((e) => stage(e) === 'production')?.at) || job.timerStartedAt || null;
    let spent = job.stageElapsedMs?.production ?? job.elapsedMs ?? 0;
    if (job.timerStartedAt) spent += Math.max(0, now - job.timerStartedAt);
    else if (job.source !== 'own' && job.status === 'production' && start)
      spent = Math.max(0, now - at(history(job).findLast((e) => stage(e) === 'production').at));
    if (job.status !== 'review') cursor += Math.max(5 * minute, typical - spent);
    return {
      key: job.key,
      title: job.title,
      group: job.groupName,
      owner: job.group,
      priority: job.priority === 'high',
      status: job.status,
      started: start,
      due: due(job),
      created: created(job),
      eta: job.status === 'review' ? null : cursor,
    };
  });
  return { rows, typical: typical / minute };
}
