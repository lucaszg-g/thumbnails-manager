import { esc, money, initials, statuses, duration, originMark } from './ui.js';
import {
  deadlineState,
  dueTimestamp,
  elapsed,
  stageElapsed,
  priceBreakdown,
  totals,
  workflowState,
} from './model.js';

export function statusControl(job) {
  return /* HTML */ `<select
    class="status-control ${job.status}"
    data-status="${esc(job.id)}"
    aria-label="Status de ${esc(job.title)}"
  >
    ${Object.entries(statuses)
      .map(
        ([key, label]) =>
          /* HTML */ `<option value="${key}" ${job.status === key ? 'selected' : ''}>
            ${label}
          </option>`,
      )
      .join('')}
  </select>`;
}

export function dueBadge(job) {
  const state = deadlineState(job);
  return /* HTML */ `<span
    class="due-pill"
    data-due="${esc(job.id)}"
    data-tone="${state.tone}"
    title="${esc(new Date(dueTimestamp(job)).toLocaleString('pt-BR'))}"
    >◷ ${state.label}</span
  >`;
}

export function renderHero(jobs, companyJobs = []) {
  const active = jobs.filter((j) => j.status !== 'delivered');
  const late = active.filter((j) => deadlineState(j).tone === 'late').length;
  const soon = active.filter((j) => deadlineState(j).tone === 'urgent').length;
  const tracked = [...jobs, ...companyJobs];
  const complete = tracked.filter((j) => j.status === 'delivered').length;
  const percent = tracked.length ? Math.round((complete / tracked.length) * 100) : 0;
  return /* HTML */ `<section class="studio-hero">
    <div>
      <h2>Seu estúdio<span>.</span></h2>
      <p>Acompanhe suas entregas, organize os próximos prazos e retome seus trabalhos.</p>
      <div class="hero-actions">
        <button class="primary" data-action="new-job">＋ Criar thumbnail <kbd>N</kbd></button
        ><button class="secondary hero-link" data-page="jobs">Abrir quadro</button>
      </div>
    </div>
    <div class="hero-dashboard">
      <div class="hero-progress">
        <span>ENTREGAS CONCLUÍDAS</span><strong>${percent}<small>%</small></strong>
        <div class="progress-track"><i style="width:${percent}%"></i></div>
        <small>${complete} de ${tracked.length} trabalhos entregues · próprios e de empresas</small>
      </div>
      <div class="hero-counters">
        <button data-focus="late"><strong>${late}</strong><span>atrasadas</span></button
        ><button data-focus="soon"><strong>${soon}</strong><span>nas próximas 24h</span></button
        ><button data-page="jobs">
          <strong>${active.length}</strong><span>em andamento</span>
        </button>
      </div>
    </div>
  </section>`;
}

export function viewSwitcher(view) {
  return /* HTML */ `<div class="work-viewbar">
    <div>
      <span class="eyebrow">SEU FLUXO CRIATIVO</span>
      <p>Arraste seus cartões para mudar a etapa. Os das empresas são atualizados pelo portal.</p>
    </div>
    <div class="view-switch" role="group" aria-label="Visualização de trabalhos">
      <button data-view="board" class="${view === 'board' ? 'active' : ''}">▥ Quadro</button
      ><button data-view="list" class="${view === 'list' ? 'active' : ''}">☷ Lista</button>
    </div>
  </div>`;
}
export function renderPaymentSummary(jobs) {
  const waiting = jobs.filter((job) => job.status === 'delivered' && !job.paid);
  const usd = totals(waiting, 'USD').pending,
    brl = totals(waiting, 'BRL').pending;
  return /* HTML */ `<button class="payment-summary" data-focus="awaiting">
    <span class="payment-summary-icon">↗</span
    ><span
      ><strong>Aguardando pagamento</strong
      ><small
        >${waiting.length} ${waiting.length === 1 ? 'thumb entregue' : 'thumbs entregues'} ·
        atualizado automaticamente ao entregar ou receber</small
      ></span
    ><span class="payment-summary-value"
      ><b>${money(usd, 'USD')}</b><small>+ ${money(brl, 'BRL')}</small></span
    ><span aria-hidden="true">→</span>
  </button>`;
}

export function renderBoard(jobs, clients, options) {
  const filters = [
    ['all', 'Todos'],
    ['late', 'Atrasadas'],
    ['soon', 'Próximas 24h'],
    ['high', 'Prioridade'],
    ['pending', 'A receber'],
    ['awaiting', 'Entregues a receber'],
  ];
  return /* HTML */ `<section class="board-space">
    <div class="board-tools">
      <div class="tabs">
        ${filters.map(([value, label]) => /* HTML */ `<button data-filter="${value}" class="${options.filter === value ? 'active' : ''}">${label}</button>`).join('')}
      </div>
      <div class="board-search">
        <label class="search"
          ><input
            id="search"
            type="search"
            aria-label="Buscar trabalho ou cliente"
            placeholder="Buscar na fila…"
            value="${esc(options.query)}" /></label
        ><select id="client-filter" aria-label="Filtrar por cliente">
          <option value="">Todos os clientes</option>
          ${clients.map((c) => /* HTML */ `<option value="${esc(c.id)}" ${options.clientFilter === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="kanban">
      ${Object.entries(statuses)
        .map(([status, label]) => {
          const items = jobs
            .filter((j) => j.status === status)
            .sort(
              (a, b) =>
                Number(b.priority === 'high') - Number(a.priority === 'high') ||
                dueTimestamp(a) - dueTimestamp(b),
            );
          return /* HTML */ `<section
            class="kanban-column"
            data-drop-status="${status}"
            aria-label="${label}"
          >
            <header>
              <span class="column-dot ${status}"></span>
              <h2>${label}</h2>
              <span class="column-count">${items.length}</span>
            </header>
            <div class="kanban-stack">
              ${
                items
                  .map((job) => {
                    if (job.readOnly) {
                      const deadline = job.deadline ? deadlineState(job).label : 'Sem prazo';
                      return `<article class="job-card company-card">
                      <div class="job-card-top"><span class="card-client">${originMark(job.source)}${esc(job.company)}</span><span class="company-lock" title="Alterações apenas no portal da empresa">Somente leitura</span></div>
                      ${job.thumbnail ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(job.thumbnail)}" alt="">` : ''}
                      <h3 class="job-card-title">${esc(job.title)}</h3>
                      <small>${esc(job.client)}</small>
                      <div class="company-state">${esc(job.portalStatus)}</div>
                      <div class="card-price"><strong>${money(job.value, job.currency)}</strong><small>${job.paid ? 'Recebido' : job.paymentStatus === 'partial' ? 'Pagamento parcial' : 'A receber'}</small></div>
                      <div class="card-deadline">${deadline}</div></article>`;
                    }
                    const client = clients.find((c) => c.id === job.clientId);
                    const price = priceBreakdown(job);
                    const automatic = workflowState(job);
                    return /* HTML */ `<article
                      class="job-card"
                      draggable="true"
                      data-drag-job="${esc(job.id)}"
                    >
                      <div class="job-card-top">
                        <span class="card-client"
                          ><i style="background:${client.color}">${esc(initials(client.name))}</i
                          >${esc(client.name)}</span
                        ><button
                          class="priority-button ${job.priority === 'high' ? 'selected' : ''}"
                          data-priority="${esc(job.id)}"
                          aria-label="${job.priority === 'high' ? 'Remover' : 'Marcar'} prioridade de ${esc(job.title)}"
                          title="Alternar prioridade"
                        >
                          ⚑
                        </button>
                      </div>
                      <button class="job-card-title" data-edit="${esc(job.id)}">
                        ${esc(job.title)}
                      </button>
                      <span
                        class="auto-state"
                        data-auto-state="${esc(job.id)}"
                        data-tone="${automatic.tone}"
                        >${automatic.label}</span
                      >
                      <div class="card-price">
                        <strong>${money(job.value, job.currency || 'USD')}</strong
                        >${price.extras ? /* HTML */ `<small>Inclui ${money(price.extras, job.currency || 'USD')} em adicionais</small>` : /* HTML */ `<small>Valor do trabalho</small>`}
                      </div>
                      <div class="card-deadline">
                        ${dueBadge(job)}<button
                          class="iconbtn"
                          data-postpone="${esc(job.id)}"
                          title="Adiar prazo em 24 horas"
                          aria-label="Adiar ${esc(job.title)} em 24 horas"
                        >
                          +24h
                        </button>
                      </div>
                      ${statusControl(job)}
                      <div class="card-bottom">
                        ${renderTimers(job)}<button class="textbutton" data-assets="${esc(job.id)}">
                          ↗ ${(job.files || []).length + (job.links || []).length}</button
                        ><button
                          class="badge ${job.paid ? 'paid' : 'pending'}"
                          data-paid="${esc(job.id)}"
                        >
                          ${job.paid ? '✓ Pago' : 'A receber'}
                        </button>
                      </div>
                      <div class="card-more">
                        <button data-duplicate="${esc(job.id)}">Duplicar</button
                        ><button data-copy-brief="${esc(job.id)}">Copiar briefing</button>
                      </div>
                    </article>`;
                  })
                  .join('') ||
                '<div class="column-empty"><span>＋</span><p>Nenhum trabalho nesta etapa</p><small>Solte um cartão aqui</small></div>'
              }
            </div>
          </section>`;
        })
        .join('')}
    </div>
    ${!jobs.length ? '<p class="board-empty-hint">Crie uma thumbnail ou ajuste os filtros para começar.</p>' : ''}
  </section>`;
}

export function renderActivity(jobs, now = new Date(), expanded = false) {
  const labels = {
    created: 'Thumb criada',
    production: 'Thumb iniciada',
    review: 'Thumb em revisão',
    approved: 'Thumb aprovada',
    delivered: 'Thumb entregue',
    late: 'Thumb atrasada',
    briefing: 'Status alterado para briefing',
    assignee: 'Responsável alterado',
    rejected: 'Revisão solicitada',
  };
  const activity = jobs
    .filter((job) => job.kind !== 'adjustment')
    .flatMap((job) => {
      const history = job.statusHistory || [];
      const events = [
        { type: 'created', at: job.createdAt || job.created },
        ...history.map(({ status, at }) => ({ type: status, at })),
        ...(job.activityHistory || []),
      ];
      if (
        job.source !== 'own' &&
        job.status === 'delivered' &&
        job.completedAt &&
        !events.some((event) => event.type === 'approved' || event.type === 'delivered')
      )
        events.push({
          type: job.source === 'workview' ? 'approved' : 'delivered',
          at: job.completedAt,
        });
      const due = dueTimestamp(job);
      const completion = Date.parse(
        job.completedAt || history.findLast((h) => h.status === 'delivered')?.at || job.created,
      );
      if (
        Number.isFinite(due) &&
        due <= now.getTime() &&
        (job.status !== 'delivered' || completion > due) &&
        !events.some((event) => event.type === 'late' && Date.parse(event.at) === due)
      )
        events.push({ type: 'late', at: new Date(due).toISOString() });
      return events
        .filter((event) => Number.isFinite(Date.parse(event.at)))
        .map((event) => ({ event, job }));
    })
    .sort((a, b) => Date.parse(b.event.at) - Date.parse(a.event.at));
  const rows = (items) =>
    items
      .map(({ event, job }) => {
        const body = `<span class="column-dot ${esc(event.type)}"></span>
      <div><strong>${esc(job.title)}</strong><small>${originMark(job.source, job.client)}${esc(job.company && job.source !== 'own' ? job.company : job.client)} · ${esc(labels[event.type])}${event.type === 'assignee' ? ' · ' + esc(event.detail || 'Sem responsável') : ''}</small>
      <time datetime="${esc(event.at)}">${esc(
        event.at.length === 10
          ? event.at.split('-').reverse().join('/')
          : new Date(event.at).toLocaleString('pt-BR', {
              day: '2-digit',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'America/Sao_Paulo',
            }),
      )}</time></div>`;
        return job.source === 'own'
          ? `<button class="activity-item" data-activity-edit="${esc(job.id)}">${body}</button>`
          : `<div class="activity-item">${body}</div>`;
      })
      .join('');
  return `<section class="panel activity-panel"><div class="panelhead"><div>
    <h2>O estúdio está em movimento</h2><p>Movimentações nas thumbnails do estúdio</p></div></div>
    <div class="activity-grid">${rows(activity.slice(0, 6)) || '<p>Nenhuma movimentação registrada.</p>'}</div>
    ${
      activity.length > 6
        ? `<details ${expanded ? 'open' : ''}><summary>Ver histórico</summary>
      <div class="activity-grid">${rows(activity.slice(6))}</div></details>`
        : ''
    }
  </section>`;
}

export function renderTimers(job) {
  return `<div class="stage-timers">${['production', 'review']
    .map((stage) => {
      const active = (job.status === 'review' ? 'review' : 'production') === stage;
      const running = active && job.timerStartedAt;
      const label = stage === 'production' ? 'Produ\u00e7\u00e3o' : 'Revis\u00e3o';
      return `<button class="timerbutton ${running ? 'running' : ''}" data-timer="${esc(job.id)}"
      ${!active || job.status === 'delivered' ? 'disabled' : ''}
      aria-label="${running ? 'Pausar' : 'Iniciar'} ${label} de ${esc(job.title)}">
      ${running ? '\u2161' : '\u25b7'} ${label}
      <span data-clock="${esc(job.id)}" data-clock-stage="${stage}">${duration(stageElapsed(job, stage))}</span>
    </button>`;
    })
    .join('')}</div>`;
}
