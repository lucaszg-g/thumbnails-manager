const zone = 'America/Sao_Paulo';
const dayFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export const studioDay = (value = Date.now()) => {
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)) return value;
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? dayFormat.format(date) : '';
};
const timeFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: zone,
  hour: '2-digit',
  minute: '2-digit',
});
const monthName = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const shortMonth = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });
export const periodLabel = (period) =>
  period.length === 4 ? period : monthName.format(new Date(period + '-01T12:00:00Z'));
export const monthLabel = (unit) =>
  shortMonth.format(new Date('2024-' + unit + '-01T12:00:00Z')).replace('.', '');
export const studioTime = (now) => timeFormat.format(now);

export function shiftPeriod(period, offset) {
  const [year, month = 1] = period.split('-').map(Number);
  return month && period.length === 7
    ? new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7)
    : String(year + offset);
}

export function reportEntries(data, companies) {
  return [
    ...data.jobs.map((job) => ({
      ...job,
      source: 'own',
      company: 'Meus trabalhos',
      received: job.paid ? job.value : 0,
    })),
    ...companies.flatMap((c) => c.jobs.map((job) => ({ ...job, source: c.id, company: c.name }))),
  ];
}
export const completedDay = (job) =>
  studioDay(
    job.completedAt ||
      job.statusHistory?.findLast((entry) => entry.status === 'delivered')?.at ||
      (job.status === 'delivered' ? job.created : null),
  );
const inBRL = (amount, job, rate) =>
  Math.round((amount || 0) * ((job.currency || 'USD') === 'USD' ? rate : 1) * 100);
export function dailyEarnings(jobs, rate, day) {
  return (
    jobs.reduce(
      (sum, job) => sum + (studioDay(job.paidAt) === day ? inBRL(job.received, job, rate) : 0),
      0,
    ) / 100
  );
}

function metrics(jobs, rate, period, today) {
  let earned = 0,
    received = 0,
    thumbnails = 0,
    opened = 0,
    onTime = 0,
    dated = 0,
    outstanding = 0;
  const projects = new Set();
  const matches = (day) => day.startsWith(period) && day <= today;
  for (const job of jobs) {
    const completion = completedDay(job);
    const adjustment = job.kind === 'adjustment';
    if (!adjustment && matches(studioDay(job.created))) opened++;
    if (matches(studioDay(job.paidAt))) received += inBRL(job.received, job, rate);
    if (job.status !== 'delivered' || !matches(completion)) continue;
    earned += inBRL(job.value, job, rate);
    outstanding += inBRL(job.value, job, rate) - inBRL(job.received, job, rate);
    if (adjustment) continue;
    thumbnails++;
    projects.add(JSON.stringify([job.source, job.projectId || job.id]));
    if (job.deadline || job.dueAt) {
      dated++;
      const timestamp =
        job.completedAt || job.statusHistory?.findLast((entry) => entry.status === 'delivered')?.at;
      if (
        timestamp && (job.dueAt || job.deadline?.includes('T'))
          ? Date.parse(timestamp) <= Date.parse(job.dueAt || job.deadline)
          : completion <= studioDay(job.dueAt || job.deadline)
      )
        onTime++;
    }
  }
  return {
    earned: earned / 100,
    received: received / 100,
    outstanding: outstanding / 100,
    dated,
    late: dated - onTime,
    thumbnails,
    opened,
    projects: projects.size,
    onTime: dated ? Math.round((onTime / dated) * 100) : null,
  };
}

export function buildReport(entries, rate, period, source = '', now = studioDay(), closed = false) {
  const jobs = source ? entries.filter((j) => j.source === source) : entries;
  const previousPeriod = shiftPeriod(period, -1);
  const current = metrics(jobs, rate, period, now);

  const [year, month] = period.split('-').map(Number);
  const monthly = Boolean(month);
  const units = monthly ? new Date(Date.UTC(year, month, 0)).getUTCDate() : 12;
  const isOpen = !closed && period === now.slice(0, period.length);
  const priorCutoff = isOpen
    ? previousPeriod +
      (monthly
        ? '-' +
          String(
            Math.min(Number(now.slice(8)), new Date(Date.UTC(year, month - 1, 0)).getUTCDate()),
          ).padStart(2, '0')
        : now.slice(4).replace(/-02-29$/, '-02-28'))
    : now;
  const previous = metrics(jobs, rate, previousPeriod, priorCutoff);
  const series = Array.from({ length: units }, (_, i) => {
    const unit = String(i + 1).padStart(2, '0');
    const key = period + '-' + unit;
    const priorKey = previousPeriod + '-' + unit;
    const previousMetric = metrics(jobs, rate, priorKey, priorCutoff);
    const elapsed = key <= now.slice(0, key.length);
    const comparable =
      priorKey <= priorCutoff.slice(0, priorKey.length) &&
      (!monthly || i + 1 <= new Date(Date.UTC(year, month - 1, 0)).getUTCDate());
    return {
      unit,
      elapsed,
      comparable,
      ...metrics(jobs, rate, key, now),
      previousEarned: previousMetric.earned,
      previousReceived: previousMetric.received,
      previousThumbnails: previousMetric.thumbnails,
    };
  });
  const comparison = [...new Map(jobs.map((j) => [j.source, j.company]))]
    .map(([id, name]) => ({
      id,
      name,
      previous: metrics(
        jobs.filter((j) => j.source === id),
        rate,
        previousPeriod,
        priorCutoff,
      ),
      ...metrics(
        jobs.filter((j) => j.source === id),
        rate,
        period,
        now,
      ),
    }))
    .sort((a, b) => b.earned - a.earned);
  const firstObserved = jobs.reduce((first, job) => {
    for (const day of [studioDay(job.created), completedDay(job), studioDay(job.paidAt)])
      if (day && day <= now && (!first || day < first)) first = day;
    return first;
  }, '');
  const history = Array.from({ length: 3 }, (_, i) =>
    shiftPeriod(period, -i - Number(isOpen || period > now.slice(0, period.length))),
  )
    .filter(
      (key) =>
        firstObserved &&
        key >= firstObserved.slice(0, period.length) &&
        key <= now.slice(0, period.length),
    )
    .map((key) => metrics(jobs, rate, key, now));
  const forecast = history.length
    ? history.reduce((sum, m) => sum + m.earned, 0) / history.length
    : null;
  return {
    period,
    previousPeriod,
    isOpen,
    cutoff: now,
    current,
    previous,
    series,
    comparison,
    forecast,
    forecastSamples: history.length,
    forecastPeriod: shiftPeriod(period, 1),
    name: source ? jobs[0]?.company || 'Empresa' : 'Geral',
  };
}

export function buildReportBundle(
  entries,
  rate,
  period,
  source = '',
  now = studioDay(),
  closedMonth = false,
) {
  const year = period.slice(0, 4);
  const yearReport = buildReport(entries, rate, year, source, now);
  const month =
    period.length === 7
      ? period
      : yearReport.series.findLast(
          (unit) => unit.earned || unit.received || unit.opened || unit.thumbnails,
        )?.unit;
  const monthPeriod =
    month?.length === 7
      ? month
      : year + '-' + (month || (year === now.slice(0, 4) ? now.slice(5, 7) : '12'));
  const monthReport = buildReport(entries, rate, monthPeriod, source, now, closedMonth);
  return { period, name: yearReport.name, month: monthReport, year: yearReport, rate };
}
