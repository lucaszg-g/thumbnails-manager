import { esc, icon, money, originMark } from './ui.js';
import {
  buildReport,
  completedDay,
  dailyEarnings,
  monthLabel,
  periodLabel,
  studioDay,
} from './report-data.js';

const brl = (value) => money(value, 'BRL');
const integer = new Intl.NumberFormat('pt-BR');
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const today = () => studioDay();
let period = today().slice(0, 7);
let selectedMonth = period;
let scope = '';
let metric = 'earned';
let chartData;

const measures = {
  earned: { title: 'Ganhos gerados', previous: 'previousEarned', format: brl, currency: true },
  received: { title: 'Recebimentos', previous: 'previousReceived', format: brl, currency: true },
  thumbnails: {
    title: 'Thumbs produzidas',
    previous: 'previousThumbnails',
    format: integer.format,
  },
};

export function dailyCard() {
  return `<section class="panel daily-earnings" aria-label="Ganhos diários">
    <span class="daily-icon">${icon('finance')}</span>
    <div class="daily-description"><h2>Recebimentos de hoje</h2><p>Pagamentos registrados · horário de Brasília</p></div>
    <div class="daily-amount"><strong data-daily-value></strong><p data-daily-change></p></div>
  </section>`;
}

export function updateDailyCard(entries, rate, root = document) {
  const el = root.querySelector('[data-daily-value]');
  if (!el) return;
  const day = today();
  const yesterday = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
  const current = dailyEarnings(entries, rate, day);
  const previous = dailyEarnings(entries, rate, yesterday);
  const delta = Math.round((current - previous) * 100) / 100;
  el.textContent = brl(current);
  const comparison = root.querySelector('[data-daily-change]');
  comparison.dataset.direction = delta === 0 ? 'equal' : delta > 0 ? 'up' : 'down';
  comparison.textContent = delta
    ? (delta > 0 ? '+' : '−') + brl(Math.abs(delta)) + ' em relação a ontem'
    : 'Ontem ' + brl(previous);
}

function trend(current, previous) {
  const delta = current - previous;
  if (Math.abs(delta) < 0.00001) return ['equal', 'Sem variação'];
  const direction = delta > 0 ? 'up' : 'down';
  if (!previous) return [direction, 'Base anterior zerada'];
  return [
    direction,
    (delta > 0 ? '↑ ' : '↓ ') +
      (Math.abs(delta) / Math.abs(previous)).toLocaleString('pt-BR', {
        style: 'percent',
        maximumFractionDigits: 1,
      }),
  ];
}

const valueOrDash = (value, format) => (value === null ? '—' : format(value));
const unitLabel = (report, row) => (report.period.length === 4 ? monthLabel(row.unit) : row.unit);
const detailLabel = (report, row) =>
  report.period.length === 4
    ? periodLabel(report.period + '-' + row.unit)
    : row.unit + '/' + report.period.slice(5) + '/' + report.period.slice(0, 4);

function chartBody(report) {
  const measure = measures[metric];
  const values = report.series.flatMap((row) => [row[metric], row[measure.previous]]);
  const high = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const roughStep = (high - low || 1) / 4;
  const power = 10 ** Math.floor(Math.log10(roughStep));
  const step = Math.max(
    measure.currency ? 0.01 : 1,
    ([1, 2, 2.5, 5, 10].find((factor) => factor * power >= roughStep) || 10) * power,
  );
  const top = Math.ceil(high / step) * step || (low ? 0 : step);
  const bottom = Math.floor(low / step) * step;
  const toHeight = (value) => ((value - bottom) / (top - bottom)) * 100;
  const baseline = toHeight(0);
  const ticks = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, i) => {
    const value = Math.round((bottom + i * step) * 100) / 100;
    return `<div class="report-tick" style="--tick:${toHeight(value)}%"><span>${compact.format(value)}</span></div>`;
  }).join('');
  const bar = (value, previous = false) => {
    const point = toHeight(value);
    return `<i class="${previous ? 'previous' : 'current'}" style="--bottom:${Math.min(point, baseline)}%;--height:${Math.abs(point - baseline)}%"></i>`;
  };
  return `<div class="report-chart-detail" aria-live="polite"></div>
    <div class="report-plot-axis">${measure.currency ? 'Valores em R$' : 'Quantidade de thumbs'}</div>
    <div class="report-plot-scroll" tabindex="0" aria-label="Área rolável do gráfico">
      <div class="report-plot" style="--units:${report.series.length}">
        <div class="report-gridlines" aria-hidden="true">${ticks}</div>
        <div class="report-points">${report.series
          .map(
            (row, index) => `<button type="button"
          data-report-point="${index}" aria-pressed="false"
          aria-label="${esc(detailLabel(report, row))}, ${esc(row.elapsed ? measure.format(row[metric]) : 'Futuro')}, anterior ${esc(row.comparable ? measure.format(row[measure.previous]) : 'sem comparação')}">
          <span class="report-point-bars" aria-hidden="true">${row.elapsed ? bar(row[metric]) : ''}${row.comparable ? bar(row[measure.previous], true) : ''}</span>
          <span class="report-point-label" aria-hidden="true">${unitLabel(report, row)}</span>
        </button>`,
          )
          .join('')}</div>
      </div>
    </div>`;
}

function bindChart(root, report, index = report.series.findLastIndex((row) => row.elapsed)) {
  const body = root.querySelector('[data-chart-body]');
  body.innerHTML = chartBody(report);
  const detail = body.querySelector('.report-chart-detail');
  const points = [...body.querySelectorAll('[data-report-point]')];
  const measure = measures[metric];
  function select(next) {
    const row = report.series[next];
    if (!row) return;
    index = next;
    points.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === next));
      button.tabIndex = i === next ? 0 : -1;
    });
    detail.innerHTML = `<strong>${esc(detailLabel(report, row))}</strong>
      <span><i></i>${esc(periodLabel(report.period))} <b>${row.elapsed ? measure.format(row[metric]) : 'Período futuro'}</b></span>
      <span><i></i>${esc(periodLabel(report.previousPeriod))} <b>${row.comparable ? measure.format(row[measure.previous]) : 'Sem comparação'}</b></span>`;
  }
  select(Math.max(index, 0));
  const scroller = body.querySelector('.report-plot-scroll');
  const activePoint = points[Math.max(index, 0)];
  if (scroller.scrollWidth > scroller.clientWidth)
    scroller.scrollLeft =
      activePoint.offsetLeft - (scroller.clientWidth - activePoint.offsetWidth) / 2;
  points.forEach((button, i) => {
    button.onclick = () => select(i);
    button.onfocus = () => select(i);
    button.onpointerenter = (event) => {
      if (event.pointerType === 'mouse') select(i);
    };
    button.onkeydown = (event) => {
      const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: points.length - 1 }[
        event.key
      ];
      if (next === undefined) return;
      event.preventDefault();
      points[Math.max(0, Math.min(next, points.length - 1))].focus();
    };
  });
  root.querySelectorAll('[data-report-metric]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.reportMetric === metric));
    button.onclick = () => {
      metric = button.dataset.reportMetric;
      bindChart(root, report, index);
    };
  });
}

function comparison(report) {
  const max = Math.max(1, ...report.comparison.map((row) => Math.abs(row.earned)));
  return `<section class="panel report-card"><h2>${scope ? 'Desempenho da empresa' : 'Resultados por empresa'}</h2>
    <p class="report-muted">Ganhos gerados, valores recebidos e produção no período.</p>
    <div class="report-table-scroll" tabindex="0" aria-label="Tabela de empresas"><table class="report-table">
      <thead><tr><th>Empresa</th><th>Ganhos gerados</th><th>Variação</th><th>Recebimentos</th><th>A receber</th><th>Produzidas</th><th>No prazo</th></tr></thead>
      <tbody>${
        report.comparison
          .map((row) => {
            const [direction, text] = trend(row.earned, row.previous.earned);
            return `<tr><th scope="row">${originMark(row.id)}${esc(row.name)}</th><td><div class="report-company-amount">${brl(row.earned)}
          <span aria-hidden="true" style="--share:${(Math.abs(row.earned) / max) * 100}%"></span></div></td>
          <td><span class="report-trend" data-direction="${direction}">${text}</span></td><td>${brl(row.received)}</td>
          <td>${brl(row.outstanding)}</td><td>${integer.format(row.thumbnails)}</td><td>${valueOrDash(row.onTime, (v) => v + '%')}</td></tr>`;
          })
          .join('') || '<tr><td colspan="7">Nenhuma empresa com dados disponíveis.</td></tr>'
      }</tbody></table></div></section>`;
}

export function renderReports(entries, rate, companies) {
  const sources = new Map([['own', 'Meus trabalhos'], ...companies.map((c) => [c.id, c.name])]);
  for (const job of entries) sources.set(job.source, job.company);
  if (scope && !sources.has(scope)) scope = '';
  const report = buildReport(entries, rate, period, scope);
  chartData = report;
  const { current: m, previous: p } = report;
  const peak = report.series.reduce(
    (highest, row) => (row.earned > (highest?.earned || 0) ? row : highest),
    null,
  );
  const annual = period.length === 4;
  const year = today().slice(0, 4);
  const years = [
    ...new Set([
      year,
      period.slice(0, 4),
      ...entries
        .flatMap((job) => [job.created, job.paidAt, completedDay(job)])
        .filter((date) => /^\d{4}-/.test(date || '') && date.slice(0, 4) <= year)
        .map((date) => date.slice(0, 4)),
    ]),
  ]
    .sort()
    .reverse();
  const indicators = [
    ['Ganhos gerados', m.earned, p.earned, brl, 'Valor das entregas e ajustes'],
    ['Recebimentos', m.received, p.received, brl, 'Pela data do pagamento'],
    ['A receber', m.outstanding, null, brl, 'Saldo das entregas do período'],
    [
      'Thumbs produzidas',
      m.thumbnails,
      p.thumbnails,
      integer.format,
      'Entregas e aprovações concluídas',
    ],
    [
      'Projetos concluídos',
      m.projects,
      p.projects,
      integer.format,
      'Projetos distintos com entregas',
    ],
    [
      'Entregas no prazo',
      m.onTime,
      null,
      (v) => v + '%',
      m.dated
        ? `${m.dated - m.late} de ${m.dated} com prazo registrado`
        : 'Sem entregas com prazo registrado',
    ],
  ];
  return `<section id="studio-report">
    <header class="panel report-header">
      <div class="report-heading"><div><h1>Relatórios gerenciais</h1><p class="report-muted">${esc(sources.get(scope) || 'Todas as empresas')} · ${esc(periodLabel(period))}</p></div>
      <div class="report-actions"><button type="button" class="secondary" data-report-export="pdf">Baixar PDF</button>
      <button type="button" class="secondary" data-report-export="xlsx">Baixar Excel</button>
      <button type="button" class="secondary" data-report-print>Imprimir</button></div></div>
      <div class="report-controls report-filters">
      <div class="report-switch" role="group" aria-label="Visão do relatório">
        <button type="button" data-report-frequency="month" aria-pressed="${!annual}">Mensal</button>
        <button type="button" data-report-frequency="year" aria-pressed="${annual}">Anual</button>
      </div>
      <label for="report-period">${annual ? 'Ano' : 'Mês'}${
        annual
          ? `<select id="report-period">${years.map((y) => `<option ${y === period ? 'selected' : ''}>${y}</option>`).join('')}</select>`
          : `<input id="report-period" type="month" value="${period}" min="1900-01" max="${today().slice(0, 7)}" required>`
      }</label>
      <label for="report-scope">Empresa<select id="report-scope"><option value="">Todas as empresas</option>${[
        ...sources,
      ]
        .map(
          ([id, name]) =>
            `<option value="${esc(id)}" ${id === scope ? 'selected' : ''}>${esc(name)}</option>`,
        )
        .join('')}</select></label>
      </div>
      <p class="report-context">Comparado com <strong>${esc(periodLabel(report.previousPeriod))}</strong>${report.isOpen ? ' no mesmo trecho do calendário' : ''}. PDF e Excel incluem os recortes mensal e anual.</p>
    </header>
    <div class="report-kpis">${indicators
      .map(([label, value, before, format, detail]) => {
        const [direction, text] = before === null ? [] : trend(value, before);
        return `<article class="panel report-kpi"><span>${label}</span><strong>${valueOrDash(value, format)}</strong>
        <div>${text ? `<span class="report-trend" data-direction="${direction}">${text}</span>` : ''}<small>${detail}</small></div></article>`;
      })
      .join('')}</div>
    <section class="panel report-card report-evolution">
      <div class="report-heading"><div><h2>${annual ? 'Evolução mensal' : 'Evolução diária'}</h2>
      <p class="report-muted">Selecione um ${annual ? 'mês' : 'dia'} para conferir os valores e a comparação.</p></div>
      <div class="report-switch" role="group" aria-label="Métrica do gráfico">${Object.entries(
        measures,
      )
        .map(
          ([id, measure]) =>
            `<button type="button" data-report-metric="${id}" aria-pressed="${id === metric}">${measure.title}</button>`,
        )
        .join('')}</div></div>
      <div data-chart-body>${chartBody(report)}</div>
      ${peak ? `<p class="report-context">Maior ganho do período em <strong>${esc(detailLabel(report, peak))}</strong> · ${brl(peak.earned)}</p>` : ''}
      <details class="report-details"><summary>Ver dados em tabela</summary><div class="report-table-scroll"><table class="report-table">
      <thead><tr><th>${annual ? 'Mês' : 'Dia'}</th><th>Ganhos gerados</th><th>Ganhos no período anterior</th><th>Recebimentos</th><th>Produzidas</th><th>Cadastradas</th></tr></thead>
      <tbody>${report.series
        .filter((r) => r.elapsed)
        .map(
          (r) =>
            `<tr><th scope="row">${unitLabel(report, r)}</th><td>${brl(r.earned)}</td><td>${r.comparable ? brl(r.previousEarned) : '—'}</td><td>${brl(r.received)}</td><td>${r.thumbnails}</td><td>${r.opened}</td></tr>`,
        )
        .join('')}</tbody></table></div></details>
    </section>
    ${comparison(report)}
    <section class="panel report-card report-forecast"><div><h2>Previsão de ganhos</h2><p class="report-muted">${esc(periodLabel(report.forecastPeriod))} · ${report.forecastSamples ? 'média de ' + report.forecastSamples + (report.forecastSamples === 1 ? ' período encerrado.' : ' períodos encerrados.') : 'histórico insuficiente.'}</p></div>
      <strong>${valueOrDash(report.forecast, brl)}</strong></section>
    <p class="report-context">Valores em reais pela cotação atual. Cada thumb sem projeto informado é contada como um projeto.</p>
  </section>`;
}

export function bindReports(api, render, toast, root = document) {
  const panel = root.querySelector('#studio-report');
  if (!panel) return;
  bindChart(panel, chartData);
  panel.querySelectorAll('[data-report-frequency]').forEach((button) => {
    button.onclick = () => {
      const year = period.slice(0, 4);
      const frequency = button.dataset.reportFrequency;
      period =
        frequency === 'year'
          ? year
          : selectedMonth.startsWith(year)
            ? selectedMonth
            : year + (year === today().slice(0, 4) ? today().slice(4, 7) : '-12');
      if (frequency === 'month') selectedMonth = period;
      render();
      root.querySelector('[data-report-frequency="' + frequency + '"]')?.focus();
    };
  });
  panel.querySelector('#report-period').onchange = (event) => {
    if (!event.target.value || !event.target.validity.valid) return;
    period = event.target.value;
    if (period.length === 7) selectedMonth = period;
    render();
    root.querySelector('#report-period')?.focus();
  };
  panel.querySelector('#report-scope').onchange = (event) => {
    scope = event.target.value;
    render();
    root.querySelector('#report-scope')?.focus();
  };
  panel.querySelector('[data-report-print]').onclick = () => window.print();
  panel.querySelectorAll('[data-report-export]').forEach((button) => {
    button.onclick = async () => {
      button.disabled = true;
      const format = button.dataset.reportExport;
      const params = new URLSearchParams({ period, scope, format });
      if (period.length === 4 && selectedMonth.startsWith(period))
        params.set('month', selectedMonth);
      try {
        const response = await api('reports/export?' + params);
        const url = URL.createObjectURL(await response.blob());
        const anchor = root.createElement('a');
        anchor.href = url;
        anchor.download = 'relatorio-' + period + '.' + format;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        toast(error.message || 'Não foi possível exportar o relatório.');
      } finally {
        button.disabled = false;
      }
    };
  });
}
