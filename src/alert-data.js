import { dueTimestamp } from './model.js';
import { completedDay, studioDay, shiftPeriod } from './report-data.js';

export const alertTypes = {
  late: 'Thumb com prazo vencido',
  soon: 'Thumb próxima do vencimento',
  goal: 'Meta atingida',
  report: 'Relatório mensal disponível',
  finance: 'Recebimento registrado',
  admin: 'Falha na sincronização de empresa',
};
export const emptyAlerts = () => ({
  types: Object.fromEntries(Object.keys(alertTypes).map((key) => [key, false])),
  start: '08:00',
  end: '22:00',
  goal: 0,
});

export function alertEvents(jobs, companies, settings, now = Date.now()) {
  const day = studioDay(now);
  const month = day.slice(0, 7);
  const events = [];
  const add = (type, id, body, url) => {
    if (settings.types[type])
      events.push({
        id: type + ':' + id,
        title: alertTypes[type],
        body: String(body).slice(0, 240),
        url,
      });
  };
  for (const job of jobs) {
    if (job.kind !== 'adjustment' && job.status !== 'delivered' && (job.dueAt || job.deadline)) {
      const due = dueTimestamp(job);
      const remaining = due - now;
      if (remaining <= 0) add('late', job.id + ':' + due, job.title, '/#thumbnails');
      else if (remaining <= 3600000) add('soon', job.id + ':' + due, job.title, '/#thumbnails');
    }
    if (job.received && studioDay(job.paidAt) === day)
      add('finance', job.id + ':' + day, job.title, '/#finance');
  }
  if (
    settings.goal > 0 &&
    jobs.filter(
      (job) =>
        job.kind !== 'adjustment' &&
        job.status === 'delivered' &&
        completedDay(job).startsWith(month) &&
        completedDay(job) <= day,
    ).length >= settings.goal
  )
    add(
      'goal',
      month,
      `A meta de ${settings.goal} thumbs produzidas no mês foi atingida.`,
      '/#reports',
    );
  const closed = shiftPeriod(month, -1);
  if (
    jobs.some((job) =>
      [studioDay(job.created), completedDay(job), studioDay(job.paidAt)].some((d) =>
        d.startsWith(closed),
      ),
    )
  )
    add('report', closed, 'Fechamento de ' + closed, '/#reports');
  for (const company of companies)
    if (company.error) add('admin', company.id + ':' + day, company.name, '/#settings');
  return events;
}
