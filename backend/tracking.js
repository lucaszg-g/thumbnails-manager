import { esc } from '../src/ui.js';

const stages = {
  briefing: ['Na fila', 'M4 6h16M4 12h16M4 18h16'],
  production: ['Em produção', 'M4 20l4-1 13-13-4-4L4 15zM14 5l4 4'],
  review: ['Em revisão', 'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0'],
  delivered: ['Entregue', 'M4 12l5 5L20 6'],
};
const icon = (path) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const format = (options) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', ...options }).format;
const hour = format({ hour: '2-digit', minute: '2-digit' }),
  day = format({ day: '2-digit', month: '2-digit' });
const fullDate = format({ day: '2-digit', month: '2-digit', year: 'numeric' });
function portalDate(value) {
  if (typeof value !== 'string' || !value) return '';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const time = Date.parse(dateOnly ? value + 'T12:00:00-03:00' : value);
  if (!Number.isFinite(time)) return '';
  return dateOnly ? fullDate(time) : fullDate(time) + ' às ' + hour(time);
}
const clock = format({ hour: '2-digit', minute: '2-digit', second: '2-digit' });
const stamp = (time, now) => `${day(time) === day(now) ? 'Hoje' : day(time)} às ${hour(time)}`;
const pill = (status, approved = false) =>
  `<span class="pill ${status}">${icon(stages[status][1])}${approved ? 'Aprovada' : stages[status][0]}</span>`;
async function alias(token, key) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token + '|' + key));
  return Array.from(new Uint8Array(digest, 0, 3), (v) => v.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}
function priorityGuide(settings) {
  const manual = JSON.parse(settings.positions).length > 0;
  const rules = {
    deadline: 'O prazo mais próximo vem primeiro. Em caso de empate, vale a ordem de entrada.',
    created:
      'Quem entrou primeiro na fila tem preferência. Em caso de empate, vale o prazo mais próximo.',
    priority:
      'Thumbnails marcadas com prioridade alta vêm primeiro. Depois, valem o prazo mais próximo e a ordem de entrada.',
  };
  return `<aside class="guide">
    <details id="priority-guide">
      <summary>Leia-me · Como funciona a prioridade da fila?</summary>
      <p><strong>Produção em andamento.</strong> Os trabalhos já iniciados vêm primeiro, com preferência para quem está com o cronômetro ativo.</p>
      <p><strong>${manual ? 'Ordem manual' : 'Ordem automática'}.</strong> ${manual ? 'A sequência foi ajustada pelo estúdio. Novas thumbnails entram no fim da fila até a próxima reorganização.' : rules[settings.mode]}</p>
      ${!manual && settings.alternate ? '<p><strong>Alternância.</strong> Cada cliente ou empresa recebe uma thumbnail por rodada. Por isso, um trabalho que entrou depois pode aparecer antes do seu.</p>' : ''}
      <p><strong>Previsão.</strong> Contamos 1 hora por thumbnail e descontamos o tempo já trabalhado. Revisões e entregas concluídas não ocupam vagas na fila. Pausas ou mudanças de prioridade podem alterar os horários.</p>
    </details>
    <p><strong>Precisa de mais prioridade?</strong> É só me chamar pelo Discord e informar qual thumbnail você precisa adiantar e para quando.</p>
  </aside>`;
}
export async function trackingPage(rows, mine, now, stale, link, settings) {
  const changed = settings.changed_at;
  const updated = changed ? 'Última atualização da fila' : 'Última consulta';
  const when = changed || now;
  const nonce = crypto.randomUUID();
  const names = new Map(),
    ids = new Map();
  await Promise.all(
    mine.map(async (r) => {
      const id = await alias(link.token, r.key);
      ids.set(r, id);
      names.set(r, link.show_titles && r.title ? esc(r.title) : `Thumbnail #${id}`);
    }),
  );
  const active = mine.filter((r) => r.eta);
  const featured =
    active.find((r) => r.status === 'production') || (link.job && !active.length && mine[0]);
  const current = !featured && active.length && rows.find((r) => r.status === 'production');
  const waiting = active.filter((r) => r !== featured);
  const reviews = mine.filter((r) => r.status === 'review' && r !== featured);
  const delivered = mine.filter((r) => r.status === 'delivered' && r !== featured);
  const position = (r) => `${rows.indexOf(r) + 1}ª posição`;
  function info(r) {
    if (r.eta) return `${position(r)}${r.started ? ' · Iniciada ' + stamp(r.started, now) : ''}`;
    if (r.status === 'review') return 'Aguardando revisão';
    return r.completed ? stamp(r.completed, now) : 'Trabalho concluído';
  }
  function timing(r) {
    if (!r.eta) return '';
    return `<div class="timing"><small>Previsão ${day(r.eta) === day(now) ? 'para hoje' : 'para ' + day(r.eta)}</small><strong>${hour(r.eta)}</strong><span data-eta="${r.eta}"></span></div>`;
  }
  function progress(r) {
    const index = Object.keys(stages).indexOf(r.status);
    return `<div class="progress" aria-hidden="true">${['Fila', 'Produção', 'Revisão', 'Entrega'].map((text, i) => `<span class="${i < index || index === 3 ? 'done' : i === index ? 'current' : ''}"><i></i>${text}</span>`).join('')}</div>`;
  }
  const client = (r) => (r.client ? `<small class="client">${esc(r.client)}</small>` : '');
  const trigger = (r, prefix = '') =>
    `<button class="inspect" data-open="detail-${ids.get(r)}" aria-haspopup="dialog">${prefix}${names.get(r)} <span aria-hidden="true">↗</span></button>`;
  function companyDetails(r) {
    if (!r.companyJob) return '';
    const requested = portalDate(r.requested);
    const deadline = portalDate(r.deadline);
    return `
      ${requested ? `<div><dt>Criação</dt><dd>${requested}</dd></div>` : ''}
      <div class="deadline"><dt>Prazo de entrega</dt><dd>${deadline || 'Sem prazo definido'}</dd></div>`;
  }
  const dialogs = mine
    .map(
      (r) => `<dialog id="detail-${ids.get(r)}" aria-labelledby="name-${ids.get(r)}">
    <div class="dialog-bar">
      ${pill(r.status, r.approved)}
      <button class="close" aria-label="Fechar detalhes">${icon('M5 5l14 14M19 5L5 19')}</button>
    </div>
    <h2 id="name-${ids.get(r)}">${names.get(r)}</h2>
    <dl>
      ${link.name ? `<div><dt>${r.companyJob ? 'Empresa' : 'Cliente'}</dt><dd>${esc(link.name)}</dd></div>` : ''}
      ${r.client ? `<div><dt>Cliente</dt><dd>${esc(r.client)}</dd></div>` : ''}
      <div><dt>${r.eta ? 'Fila' : r.status === 'review' ? 'Situação' : 'Entrega'}</dt><dd>${info(r)}</dd></div>
      ${companyDetails(r)}
    </dl>
    ${timing(r)}
    ${r.companyJob ? '<small class="zone">Horário de Brasília</small>' : ''}
    ${r.image ? `<a href="${esc(r.image)}" target="_blank" rel="noopener noreferrer">Abrir imagem original ↗</a>` : ''}
  </dialog>`,
    )
    .join('');
  function card(r) {
    return `<article id="item-${ids.get(r)}" data-status="${r.status}" class="work ${r.status} featured">
 <div class="overview"><div>${pill(r.status, r.approved)}${client(r)}<h2>${trigger(r)}</h2><p>${info(r)}</p></div>${timing(r)}</div>
 ${progress(r)}
 ${r.eta ? `<details><summary>Como estimamos o horário</summary><p>A média é de 1 hora por thumbnail. A previsão inclui a fila à frente e desconta o tempo trabalhado. Pausas e revisões podem mudar o horário.</p></details>` : ''}</article>`;
  }
  const groups = new Map();
  const other = (r) =>
    link.show_others === 1
      ? `${esc(r.group || 'Avulso')} · ${esc(r.title || 'Sem título')}`
      : `Grupo ${groups.get(r.owner)}`;
  const queue = rows
    .map((r, i) => {
      if (!groups.has(r.owner)) groups.set(r.owner, groups.size + 1);
      return `<li class="${names.has(r) ? 'mine' : ''}"><span class="rank">${r.eta ? i + 1 : '–'}</span>
 <div>${names.has(r) ? trigger(r, 'Sua thumbnail · ') : other(r)}${client(r)}${pill(r.status)}</div>
 <b>${r.eta ? `${day(r.eta) === day(now) ? '' : day(r.eta) + ' · '}${hour(r.eta)}` : ''}</b></li>`;
    })
    .join('');
  function section(id, label, items, preview = '') {
    if (!items.length) return '';
    const list = items
      .map(
        (r) => `<li id="item-${ids.get(r)}" data-status="${r.status}">
      <span class="rank">${r.eta ? rows.indexOf(r) + 1 : icon(stages[r.status][1])}</span>
      <div>${trigger(r)}${client(r)}${pill(r.status, r.approved)}</div>
      <b>${r.eta ? stamp(r.eta, now) : r.status === 'delivered' ? info(r) : ''}</b></li>`,
      )
      .join('');
    return `<details class="fold" id="${id}"><summary>${preview}<span class="label">${label} <b>${items.length}</b></span></summary><ol>${list}</ol></details>`;
  }
  const next = waiting.find((r) => r.status === 'briefing');
  const preview = `<span class="upcoming"><span><small>Próxima na fila${next ? ' · ' + position(next) : ''}</small>${next ? pill(next.status) : ''}<strong>${next ? names.get(next) : 'Não há próxima thumbnail'}</strong></span>${next ? '<span><small>Previsão</small>' + stamp(next.eta, now) + '</span>' : ''}</span>`;
  const last = delivered[0];
  const recent = last
    ? `<span class="upcoming"><span>${pill(last.status, last.approved)}<strong>${names.get(last)}</strong></span><span>${info(last)}</span></span>`
    : '';
  const empty = (text) => `<div class="fold empty">${text}</div>`;
  const identity = [link.name, link.job && mine[0]?.client].filter(Boolean).join(' · ');
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <meta name="theme-color" content="#111321"><title>${identity ? esc(identity) + ' · ' : ''}Suas thumbnails · Thumbs Studio</title>
 <link rel="stylesheet" href="/src/tracking.css"><script defer nonce="${nonce}" src="/src/tracking.js"></script></head>
 <body><header><div class="brand">thumbs<span>.</span><small>STUDIO</small></div>
 <button id="settings" aria-label="Configurar aparência" title="Aparência" aria-haspopup="dialog">${icon('M4 6h5m4 0h7M4 12h10m4 0h2M4 18h2m4 0h10M9 4h4v4H9zM14 10h4v4h-4zM6 16h4v4H6z')}</button>
 <button id="refresh" aria-label="Atualizar acompanhamento">${icon('M20 10a8 8 0 1 0 0 5M20 4v6h-6')} Atualizar</button></header>
 <div id="message" role="status"></div>
 <main data-now="${now}" data-version="${link.version}"><div class="heading"><div>${link.name ? `<small class="eyebrow">Acompanhamento de</small><h1>${esc(identity)}</h1>` : `<h1>${link.job ? 'Sua thumbnail' : 'Suas thumbnails'}</h1>`}</div><small class="updated"><span>${updated} <time datetime="${new Date(when).toISOString()}">${day(when) === day(now) ? '' : day(when) + ' '}às ${clock(when)}</time></span></small></div>
 ${link.notice ? `<aside class="availability" role="status">${icon('M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 7v5l3 2')}<div><small>Aviso do estúdio · ${stamp(link.notice_at, now)}${link.notice_until ? ' · Até ' + hour(link.notice_until) + ' (Brasília)' : ''}</small><strong>${esc(link.notice)}</strong></div></aside>` : ''}
 ${stale ? '<p class="warning">Uma das empresas está com dados desatualizados. Os horários podem mudar.</p>' : ''}
 ${featured ? card(featured) : current ? `<article class="work featured production"><div class="overview"><div>${pill(current.status)}<h2>${other(current)}</h2><p>Agora no estúdio</p></div>${timing(current)}</div>${progress(current)}</article>` : '<article class="work featured"><h2>Nenhuma thumbnail em produção</h2></article>'}
 <div class="pair">
 ${section('pending', 'Ver fila completa', waiting, preview) || empty(preview)}
 ${section('deliveries', 'Últimas entregas', delivered, recent) || empty(featured?.status === 'delivered' ? '<small>Entregas</small><strong>1 thumbnail entregue</strong>' : '<small>Entregas</small><strong>Nenhuma entrega ainda</strong>')}
 </div>
 ${section('reviews', pill('review'), reviews)}
 <section class="studio" id="studio"><h2>Fila do estúdio <span>${rows.length}</span></h2>
 ${rows.length ? `<p>Seus trabalhos estão destacados.${link.show_others ? '' : ' Cada grupo representa outro cliente ou empresa.'}</p><ol>${queue}</ol>` : '<p>A fila está vazia.</p>'}</section>
 ${priorityGuide(settings)}
 <footer>Horário de Brasília · Verificação automática a cada 10 segundos</footer>${dialogs}</main>
 <dialog id="appearance" aria-labelledby="appearance-title">
 <div class="dialog-bar"><h2 id="appearance-title">Aparência</h2><button class="close" aria-label="Fechar configurações">${icon('M5 5l14 14M19 5L5 19')}</button></div>
 <fieldset><legend>Tema</legend>
 <button data-mode="light">☀ Claro</button><button data-mode="dark">☾ Escuro</button></fieldset>
 <fieldset><legend>Cor de destaque</legend><div class="swatches"></div>
 <label>Personalizada<input type="color" id="accent"></label></fieldset>
 <button id="restore">Restaurar padrão</button>
 </dialog></body></html>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Content-Security-Policy': `default-src 'none'; style-src 'self'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    },
  });
}
