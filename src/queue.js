import { esc, icon, modalHeader, originMark } from './ui.js';

const format = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
});

const date = (value) => (value ? format.format(value) : 'Sem prazo');
const titles = { briefing: 'Na fila', production: 'Em produção', review: 'Em revisão' };
const ownerName = (id, name) => name + ' · ' + (id?.startsWith('own:') ? 'Cliente' : 'Empresa');
const owners = (rows) => new Map(rows.map((r) => [r.owner, ownerName(r.owner, r.group)]));
const option = (key, name) => `<option value="${esc(key)}">${esc(name)}</option>`;
function renderList(state, mark) {
  const { rows, settings, typical } = state;
  const manual = JSON.parse(settings.positions).length > 0;
  const pending = rows.filter((r) => r.status === 'briefing');
  const active = rows.filter((r) => r.status === 'production');
  const order = {
    deadline: 'Prazo mais próximo',
    created: 'Ordem de entrada',
    priority: 'Prioridade alta e prazo',
  };
  const card = (name, value, detail) =>
    `<div><small>${name}</small><strong>${esc(value)}</strong><small>${esc(detail)}</small></div>`;
  return `<section class="panel q-summary">
 ${card('Em produção', active.length, active[0]?.title || 'Nenhuma em andamento')}
 ${card('Na fila', pending.length, pending.length ? 'Próxima · ' + pending[0].group : 'Fila livre')}
 ${card('Tempo médio', typical / 60 + ' h', 'Por thumbnail')}
 ${card('Fim previsto', rows.some((r) => r.eta) ? date(rows.findLast((r) => r.eta).eta) : '—', 'Sem pausas · Brasília')}</section>
 <details class="panel q-sort">
 <summary><strong>${manual ? 'Ordem manual' : order[settings.mode]}</strong><span>${manual ? 'Novas entradas no fim' : settings.alternate ? 'Alternância entre clientes e empresas' : 'Sem alternância'}</span><b>Configurar ordem</b></summary>
 <form id="queue-options">
 <label class="field">Priorizar<select name="mode">${Object.entries(order)
   .map(([v, l]) => option(v, l))
   .join('')}</select></label>
 <label class="q-check"><input type="checkbox" name="alternate" ${settings.alternate ? 'checked' : ''}> Alternar clientes e empresas</label>
 <button class="primary">Aplicar ordem automática</button></form>
 <p>A produção vem primeiro. Com alternância, cada grupo recebe uma vez por rodada. Aplicar a ordem automática substitui os ajustes manuais.</p>
 </details>
 <div class="q-filters"><label class="field"><input type="search" id="q-search" placeholder="Buscar thumbnail ou cliente" aria-label="Buscar thumbnail ou cliente"></label>
 <label class="field"><select id="q-filter" aria-label="Filtrar por cliente ou empresa"><option value="">Todos os clientes e empresas</option>${[...owners(rows)].map(([id, name]) => option(id, name)).join('')}</select></label></div>
 <div class="panel q-list">${rows
   .map((r, i) => {
     const n = pending.indexOf(r);
     const arrow = (step, label, disabled) =>
       `<button type="button" class="secondary" data-step="${step}" ${disabled ? 'disabled' : ''} title="${label}" aria-label="${label} · ${esc(r.title)}">${step === 1 ? '↓' : '↑'}</button>`;
     return `<article class="queue-item" data-index="${i}">
 <div class="q-position">${n >= 0 && pending.length > 1 ? `<button type="button" class="q-grip" title="Arraste para reordenar" aria-label="Mover ${esc(r.title)} na fila" aria-keyshortcuts="ArrowUp ArrowDown"><svg viewBox="0 0 16 24" aria-hidden="true"><path d="M5 5h.01M11 5h.01M5 12h.01M11 12h.01M5 19h.01M11 19h.01" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/></svg></button>` : ''}<span class="q-rank">${r.eta ? i + 1 : '–'}</span></div>
 <div class="q-name"><small>${mark(r.owner, r.group)}${esc(r.group)}${r.owner.startsWith('own:') ? '' : ' · Empresa'}${r.priority ? ' · Alta prioridade' : ''}</small><h3>${esc(r.title)}</h3></div>
 <span class="q-status ${r.status}">${titles[r.status]}</span>
 <div class="q-dates"><strong>${r.eta ? 'Previsão ' + date(r.eta) : 'Aguardando revisão'}</strong><small>${r.due ? 'Prazo ' + date(r.due) : 'Sem prazo'}</small></div>
 <div class="q-actions">${n < 0 ? '' : arrow(-1, 'Subir na fila', n === 0) + arrow(1, 'Descer na fila', n === pending.length - 1)}
 <button class="secondary" data-share aria-label="Compartilhar ${esc(r.title)}" title="Compartilhar">${icon('share')}</button></div>
 </article>`;
   })
   .join('')}
 <p id="q-empty" ${rows.length ? 'hidden' : ''}>Nenhum trabalho encontrado. Confira os filtros ou atualize a fila.</p></div>
 <p>Arraste pelos seis pontos ou use as setas para mudar a ordem. A previsão considera 1 hora por thumbnail e desconta o tempo já trabalhado. Revisões ficam fora do cálculo.</p>`;
}
function renderLinks(links, mark) {
  return `<p>Quem tiver o link verá a fila anônima. Os títulos dos trabalhos destacados só aparecem nos links em que você autorizou a exibição.</p>
 ${['localhost', '127.0.0.1'].includes(location.hostname) ? '<p class="notice">Links locais funcionam apenas neste computador.</p>' : ''}
 <div class="panel q-list">${
   links
     .map(
       (
         l,
       ) => `<article class="q-link"><div class="q-name"><small>${mark(l.owner, l.name)}${esc(ownerName(l.owner, l.name))}${l.client ? ' · ' + esc(l.client) : ''}</small><h3>${esc(l.title)}</h3>
 <small>${l.until_job ? 'Até entregar · ' + esc(l.untilTitle || 'Indisponível') : l.expires ? 'Expira em ' + date(l.expires) + ' · Brasília' : 'Sem vencimento'} · ${l.show_titles ? 'Títulos visíveis' : 'Títulos ocultos'}${l.show_others ? ' · Outros clientes e títulos visíveis' : ''}</small>
 <label class="q-check"><input type="checkbox" data-client-link="${l.token}" ${l.show_client ? 'checked' : ''}> Mostrar nomes nos detalhes das thumbnails${l.show_titles && !l.owner?.startsWith('own:') ? ' e links de imagens públicas' : ''}</label>
 <label class="q-check"><input type="checkbox" data-notice-link="${l.token}" ${l.show_notice ? 'checked' : ''}> Mostrar avisos de disponibilidade</label></div>
 <span class="q-status ${l.available && !l.disabled ? 'production' : ''}">${!l.available ? 'Indisponível' : l.disabled ? 'Desativado' : 'Ativo'}</span>
 <div class="q-actions">${!l.disabled && l.available ? `<a href="/api/acompanhar/${l.token}" target="_blank" rel="noopener noreferrer">Abrir</a><button class="secondary" data-copy="${l.token}">Copiar link</button>` : ''}
 ${l.available ? `<button class="secondary" data-toggle="${l.token}">${l.disabled ? 'Reativar' : 'Desativar'}</button>` : ''}
 <button class="textbutton danger" data-revoke="${l.token}">Excluir</button></div></article>`,
     )
     .join('') ||
   '<p>Você ainda não criou links. Selecione “Novo link” para compartilhar a fila.</p>'
 }</div>`;
}
function shareDialog(rows, row, load, mark) {
  const modal = document.querySelector('#modal');
  modal.innerHTML = `${modalHeader('Novo link de acompanhamento', 'share')}
 <form id="queue-share">
 <label class="field"><span id="owner-label">Cliente ou empresa</span><select name="owner" required>${[...owners(rows)].map(([id, name]) => option(id, name)).join('')}</select></label>
 <label class="field">Destacar na fila<select name="job"></select></label>
 <label class="field">Validade<select name="validity"><option value="time">Por um período</option><option value="done">Até a entrega de uma thumbnail</option><option value="manual">Até eu desativar</option></select></label>
 <div class="q-duration"><label class="field">Duração<input type="number" min="1" value="7" required name="amount"></label><label class="field">Unidade<select name="unit"><option value="1440">Dias</option><option value="60">Horas</option><option value="1">Minutos</option></select></label></div>
 <label class="field" hidden>Encerrar quando entregar<select name="until"></select></label>
 <label class="q-check"><input type="checkbox" name="showClient" checked> Mostrar nomes nos detalhes das thumbnails</label>
 <label class="q-check"><input type="checkbox" name="showTitles"> Mostrar títulos e links de imagens públicas das thumbnails em destaque</label>
 <label class="q-check"><input type="checkbox" name="showOthers"> Mostrar os nomes dos outros clientes e empresas e os títulos dos demais trabalhos na fila</label>
 <label class="q-check"><input type="checkbox" name="showNotice"> Mostrar avisos de disponibilidade neste link</label>
 <p>O cabeçalho sempre identifica o cliente ou a empresa do link. Quem tiver o link poderá acompanhar os trabalhos selecionados. Para o grupo inteiro, isso inclui novas thumbnails e as cinco últimas entregas. A opção de mostrar os demais trabalhos vale para a fila atual e futura e para qualquer pessoa com o link.</p>
 <p role="alert"></p><div class="formactions"><button type="button" class="secondary" data-close>Cancelar</button><button class="primary">Criar link</button></div></form>`;
  const form = modal.querySelector('form');
  const { owner, job, validity, amount, unit, until } = form.elements;
  const options = () =>
    rows
      .filter((r) => r.owner === owner.value)
      .map((r) => option(r.key, r.title))
      .join('');
  const sync = () => {
    const timed = validity.value === 'time';
    amount.disabled = unit.disabled = !timed;
    amount.max = String(525600 / Number(unit.value));
    form.querySelector('.q-duration').hidden = !timed;
    until.disabled = validity.value !== 'done';
    until.parentElement.hidden = until.disabled;
    until.innerHTML = job.value ? option(job.value, job.selectedOptions[0].textContent) : options();
  };
  owner.onchange = () => {
    form.elements.showNotice.checked = ['workview', 'ohero'].includes(owner.value);
    form.querySelector('#owner-label').innerHTML =
      mark(owner.value, rows.find((r) => r.owner === owner.value)?.group) + 'Cliente ou empresa';
    job.innerHTML = option('', 'Todas as thumbnails') + options();
    sync();
  };
  if (row) owner.value = row.owner;
  owner.onchange();
  if (row) job.value = row.key;
  job.onchange = unit.onchange = validity.onchange = sync;
  sync();
  modal.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => modal.close()));
  form.onsubmit = async (event) => {
    event.preventDefault();
    const submit = form.querySelector('.primary');
    submit.disabled = true;
    const result = await load({
      type: 'share',
      owner: owner.value,
      key: job.value || null,
      showClient: form.elements.showClient.checked,
      showTitles: form.elements.showTitles.checked,
      showOthers: form.elements.showOthers.checked,
      showNotice: form.elements.showNotice.checked,
      minutes: amount.disabled ? null : Number(amount.value) * Number(unit.value),
      until: until.disabled ? null : until.value,
    });
    if (result) modal.close();
    else
      form.querySelector('[role=alert]').textContent =
        'Não foi possível criar o link. Atualize a fila e tente de novo.';
    submit.disabled = false;
  };
  modal.showModal();
}

function bindReorder(list, rows, load) {
  const keyOf = (el) => rows[el.dataset.index].key;
  list.onkeydown = async (e) => {
    if (!e.target.matches('.q-grip') || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const row = e.target.closest('.queue-item');
    const step = e.key === 'ArrowUp' ? -1 : 1;
    if (row.querySelector(`[data-step="${step}"]`).disabled) return;
    const next = Number(row.dataset.index) + step;
    if (await load({ type: 'move', key: keyOf(row), step }))
      document.querySelector(`.queue-item[data-index="${next}"] .q-grip`)?.focus();
  };
  list.onpointerdown = (e) => {
    const grip = e.target.closest('.q-grip');
    if (!grip || !e.isPrimary || e.button !== 0 || list.classList.contains('q-sorting')) return;
    const items = [...list.querySelectorAll('.q-grip')].map((b) => b.closest('.queue-item'));
    const row = grip.closest('.queue-item');
    const from = items.indexOf(row);
    const ranks = items.map((el) => el.querySelector('.q-rank'));
    const first = Number(ranks[0].textContent);
    // Keep the original coordinates while the neighbours animate into the gap.
    const boxes = items.map((el) => el.getBoundingClientRect());
    const origin = boxes[from],
      scroll = window.scrollY;
    const min = boxes[0].top - origin.top,
      max = boxes.at(-1).bottom - origin.bottom;
    let y = e.clientY,
      to = from,
      frame,
      dragging = false;
    const events = new AbortController();
    const listen = (name, handler) =>
      window.addEventListener(name, handler, { signal: events.signal });
    function preview(next) {
      to = next;
      items.forEach((el, i) => {
        const shift = i < from && i >= to ? 1 : i > from && i <= to ? -1 : 0;
        if (el !== row) el.style.transform = shift ? `translateY(${shift * origin.height}px)` : '';
        ranks[i].textContent = String(first + (el === row ? to : i + shift));
      });
    }
    function update() {
      const offset = Math.max(min, Math.min(max, y - e.clientY + window.scrollY - scroll));
      row.style.transform = `translateY(${offset}px)`;
      const center = origin.top + origin.height / 2 + offset;
      let next = from;
      while (next > 0 && center < boxes[next].top) next--;
      while (next < items.length - 1 && center > boxes[next].bottom) next++;
      if (next !== to) preview(next);
    }
    function tick() {
      if (!list.isConnected) return finish(false);
      const edge = 64;
      const top =
        window.innerWidth <= 760
          ? document.querySelector('.sidebar')?.getBoundingClientRect().bottom || 0
          : 0;
      const delta =
        y < top + edge
          ? Math.max(-16, (y - top - edge) / 4)
          : Math.min(16, Math.max(0, (y - window.innerHeight + edge) / 4));
      if (delta) {
        window.scrollBy({ top: delta, behavior: 'instant' });
        update();
      }
      frame = requestAnimationFrame(tick);
    }
    async function finish(save) {
      events.abort();
      cancelAnimationFrame(frame);
      if (grip.hasPointerCapture(e.pointerId)) grip.releasePointerCapture(e.pointerId);
      if (!dragging) return;
      if (save && from !== to && list.isConnected) {
        row.style.transform = `translateY(${to > from ? boxes[to].bottom - origin.bottom : boxes[to].top - origin.top}px)`;
        if (await load({ type: 'move', key: keyOf(row), target: keyOf(items[to]) })) return;
      }
      preview(from);
      row.style.transform = '';
      row.classList.remove('q-lifted');
      list.classList.remove('q-sorting');
    }
    grip.setPointerCapture(e.pointerId);
    listen('pointermove', (event) => {
      if (event.pointerId !== e.pointerId) return;
      y = event.clientY;
      if (!dragging) {
        if (Math.abs(y - e.clientY) < 4) return;
        dragging = true;
        list.classList.add('q-sorting');
        row.classList.add('q-lifted');
        frame = requestAnimationFrame(tick);
      }
      update();
    });
    listen('pointerup', (event) => {
      if (event.pointerId === e.pointerId) finish(true);
    });
    for (const name of ['pointercancel', 'lostpointercapture'])
      listen(name, (event) => {
        if (event.pointerId === e.pointerId) finish(false);
      });
    listen('blur', () => finish(false));
    listen('resize', () => finish(false));
    listen('keydown', (event) => {
      if (event.key === 'Escape') finish(false);
    });
  };
}

const noticeOptions = [
  ['Não iniciei', 'Ainda não iniciei a produção de hoje.'],
  ['Pausa', 'Estou em uma pausa. Volto em breve.'],
  ['Almoço', 'Estou em horário de almoço.'],
  ['Academia', 'Estou na academia. Retomo a produção na volta.'],
  ['Personalizado', ''],
];
const recipients = (links) => links.filter((l) => l.available && !l.disabled && l.show_notice);
function noticeBar({ notice, links }) {
  const count = recipients(links).length;
  return `<section class="panel q-availability ${notice ? 'on' : ''}">
 <div><small>${notice ? 'Aviso ativo' : 'Disponibilidade'} · ${count} ${count === 1 ? 'link habilitado' : 'links habilitados'}</small>
 <strong>${notice ? esc(notice.text) : 'Sem aviso'}</strong>
 ${notice ? `<small>${notice.until ? 'Até ' + date(notice.until) + ' · Brasília' : 'Até você encerrar'}</small>` : ''}</div>
 <div class="q-actions">${notice ? '<button class="textbutton" data-end-notice>Encerrar</button>' : ''}<button class="secondary" data-notice>${notice ? 'Editar aviso' : 'Criar aviso'}</button></div></section>`;
}
function noticeDialog({ notice, links }, load) {
  const modal = document.querySelector('#modal');
  const audience = recipients(links);
  modal.innerHTML = `${modalHeader('Aviso de disponibilidade', 'edit')}
 <form id="queue-notice">
 <div class="q-presets">${noticeOptions.map(([name], i) => `<button type="button" class="secondary" data-preset="${i}">${name}</button>`).join('')}</div>
 <label class="field">Mensagem para quem acompanha a fila<textarea rows="3" name="text" maxlength="240" required placeholder="Escreva seu aviso…">${esc(notice?.text || '')}</textarea></label>
 <label class="field">Exibir por<select name="duration">${[15, 30, 60, 90, 120, 180, 240, 0].map((n) => option(n, !n ? 'Até eu encerrar' : n % 60 ? n + ' min' : n / 60 + ' h')).join('')}</select></label>
 <p>${audience.length ? 'Visível nos links ativos de ' + esc([...new Set(audience.map((l) => ownerName(l.owner, l.name)))].join(', ')) + '.' : 'Nenhum link ativo com avisos habilitados.'} Você pode mudar quem vê o aviso na aba Links.</p>
 <p>O aviso não pausa cronômetros nem muda a previsão da fila.</p>
 <p role="alert"></p>
 <div class="formactions"><button type="button" class="secondary" data-close>Cancelar</button><button class="primary">${notice ? 'Salvar aviso' : 'Ativar aviso'}</button></div></form>`;
  const form = modal.querySelector('form');
  const { text, duration } = form.elements;
  duration.value = notice ? '0' : '30';
  if (notice?.until) {
    duration.add(new Option('Manter até ' + date(notice.until), 'keep'));
    duration.value = 'keep';
  }
  const buttons = form.querySelectorAll('[data-preset]');
  const sync = () => {
    text.setCustomValidity(text.value.trim() ? '' : 'Escreva uma mensagem.');
    const choice = noticeOptions.findIndex(([, v]) => text.value === v);
    buttons.forEach((b, i) =>
      b.setAttribute('aria-pressed', i === (choice < 0 ? noticeOptions.length - 1 : choice)),
    );
  };
  let custom = notice?.text || '';
  text.oninput = () => {
    custom = text.value;
    sync();
  };
  buttons.forEach(
    (b, i) =>
      (b.onclick = () => {
        text.value = noticeOptions[i][1] || custom;
        sync();
        if (!noticeOptions[i][1]) text.focus();
      }),
  );
  sync();
  modal.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => modal.close()));
  form.onsubmit = async (e) => {
    e.preventDefault();
    const submit = form.querySelector('.primary');
    submit.disabled = true;
    if (
      await load({
        type: 'notice',
        text: text.value,
        duration: duration.value === 'keep' ? 'keep' : Number(duration.value),
      })
    )
      modal.close();
    else
      form.querySelector('[role=alert]').textContent =
        'Não foi possível salvar o aviso. Confira a duração e tente novamente.';
    submit.disabled = false;
  };
  modal.showModal();
}

export function createNoticePopup(host, api, toast, locked, inQueue, openQueue) {
  const doc = host.ownerDocument,
    win = doc.defaultView;
  let current = null,
    expires,
    request = 0,
    lastCheck = 0,
    ending = false;
  const clock = new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
  host.innerHTML = `<button type="button" class="availability-head" aria-controls="availability-body" aria-expanded="true">
 <span class="availability-dot"></span><strong>Aviso ativo</strong><small></small><span class="availability-chevron" aria-hidden="true">⌄</span></button>
 <div id="availability-body"><p role="status"></p>
 <div><button type="button" class="textbutton" data-open-queue>Fila de produção ${icon('arrow')}</button>
 <button type="button" class="primary" data-stop-notice>Encerrar aviso</button></div></div>`;
  const head = host.querySelector('.availability-head'),
    body = host.querySelector('#availability-body');
  const stop = host.querySelector('[data-stop-notice]');
  function collapse(value) {
    body.hidden = value;
    head.setAttribute('aria-expanded', String(!value));
    head.title = value ? 'Mostrar aviso' : 'Minimizar aviso';
  }
  function paint() {
    host.hidden = locked() || inQueue() || !current;
  }
  function receive(notice) {
    request++;
    lastCheck = Date.now();
    if (locked() || (notice?.until && notice.until <= lastCheck)) notice = null;
    if (current?.since !== notice?.since) {
      win.clearTimeout(expires);
      current = notice;
      collapse(false);
      body.querySelector('p').textContent = notice?.text || '';
      head.querySelector('small').textContent = notice
        ? notice.until
          ? 'Até ' + clock.format(notice.until) + ' · Brasília'
          : 'Até encerrar'
        : '';
      if (notice?.until)
        expires = win.setTimeout(() => receive(null), notice.until - lastCheck + 50);
    }
    paint();
  }
  async function sync(force = false) {
    if (locked()) {
      receive(null);
      lastCheck = 0;
      return;
    }
    paint();
    if (inQueue() || ending || doc.hidden || (!force && Date.now() - lastCheck < 15000)) return;
    lastCheck = Date.now();
    const id = ++request;
    try {
      const { notice } = await (await api('queue/notice', { timeoutMs: 10000 })).json();
      if (id === request) receive(notice);
    } catch (error) {
      if (id === request && error.status === 401) receive(null);
    }
  }
  head.onclick = () => collapse(!body.hidden);
  host.querySelector('[data-open-queue]').onclick = () => {
    openQueue();
    win.scrollTo(0, 0);
  };
  stop.onclick = async () => {
    if (!current || ending || locked()) return;
    ending = stop.disabled = true;
    request++;
    try {
      const result = await (
        await api('queue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'notice', text: '', duration: 0, since: current.since }),
        })
      ).json();
      receive(result.notice);
      toast('Aviso encerrado.');
    } catch (e) {
      toast(e.message);
    } finally {
      ending = stop.disabled = false;
      if (current) void sync(true);
    }
  };
  win.setInterval(() => sync(true), 15000);
  doc.addEventListener('visibilitychange', () => sync(true));
  win.addEventListener('online', () => sync(true));
  return { sync, receive };
}

let noticeTimer;
let showLinks = false;
export function bindQueue(api, toast, clients = [], receiveNotice) {
  const colors = new Map(clients.map((c) => ['own:' + c.id, c.color]));
  const mark = (id, name) => originMark(id, name, colors.get(id));
  const root = document.querySelector('#production-queue');
  let state,
    busy = false,
    linksView = showLinks,
    search = '',
    group = '';
  function filterRows() {
    let count = 0;
    for (const el of root.querySelectorAll('[data-index]')) {
      const r = state.rows[el.dataset.index];
      el.hidden = Boolean(
        (group && group !== r.owner) ||
        ![r.title, r.group].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
      );
      if (!el.hidden) count++;
      el.querySelectorAll('[data-step],.q-grip').forEach((b) => {
        b.hidden = Boolean(group || search);
      });
    }
    root.querySelector('#q-empty').hidden = count > 0;
  }
  function draw() {
    showLinks = linksView;
    const { links, rows, settings } = state;
    root.innerHTML = `<div class="q-bar"><div class="view-switch"><button data-view-queue class="${linksView ? '' : 'active'}">Fila (${rows.length})</button><button data-links class="${linksView ? 'active' : ''}">Links (${links.length})</button></div>
 <div class="q-actions"><button class="secondary" data-refresh>Atualizar</button><button class="primary" data-share ${rows.length ? '' : 'disabled'}>${icon('plus')} Novo link</button></div></div>
 ${noticeBar(state)}
 ${state.stale ? '<p class="notice">Uma empresa está com dados desatualizados.</p>' : ''}
 ${linksView ? renderLinks(links, mark) : renderList(state, mark)}`;
    clearTimeout(noticeTimer);
    if (state.notice?.until) {
      const bar = root.querySelector('.q-availability');
      noticeTimer = setTimeout(
        () => {
          if (!bar.isConnected || state.notice?.until > Date.now()) return;
          state.notice = null;
          bar.outerHTML = noticeBar(state);
        },
        Math.max(0, state.notice.until - Date.now() + 100),
      );
    }
    if (linksView) return;
    bindReorder(root.querySelector('.q-list'), rows, load);
    const form = root.querySelector('#queue-options');
    form.elements.mode.value = settings.mode;
    form.onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(form);
      load({
        type: 'auto',
        mode: f.get('mode'),
        alternate: f.has('alternate'),
      });
    };
    const input = root.querySelector('#q-search'),
      select = root.querySelector('#q-filter');
    input.value = search;
    if (!owners(rows).has(group)) group = '';
    select.value = group;
    input.oninput = () => {
      search = input.value;
      filterRows();
    };
    select.onchange = () => {
      group = select.value;
      filterRows();
    };
    filterRows();
  }
  async function load(action) {
    if (busy) return false;
    busy = true;
    root.inert = true;
    try {
      state = await (
        await api(
          'queue',
          action
            ? {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...action, revision: state.settings.revision }),
              }
            : {},
        )
      ).json();
      if (root.isConnected || action?.type === 'notice') receiveNotice?.(state.notice);
      if (action?.type === 'share') linksView = true;
      draw();
      if (action?.type === 'share') toast('Link criado.');
      return true;
    } catch (e) {
      if (!state)
        root.innerHTML = '<button class="secondary" data-refresh>Tentar novamente</button>';
      toast(e.message);
      return false;
    } finally {
      root.inert = false;
      busy = false;
    }
  }
  root.onchange = async (event) => {
    const input = event.target;
    if (input.dataset.clientLink) {
      const saved = await load({
        type: 'clientVisibility',
        token: input.dataset.clientLink,
        showClient: input.checked,
      });
      if (!saved) input.checked = !input.checked;
    } else if (input.dataset.noticeLink) {
      const saved = await load({
        type: 'visibility',
        token: input.dataset.noticeLink,
        showNotice: input.checked,
      });
      if (!saved) input.checked = !input.checked;
    }
  };
  root.onclick = async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const d = button.dataset;
    const item = button.closest('.queue-item');
    const row = item ? state.rows[item.dataset.index] : null;
    if ('notice' in d) noticeDialog(state, load);
    if ('endNotice' in d)
      load({ type: 'notice', text: '', duration: 0, since: state.notice?.since });
    if ('refresh' in d) load();
    if ('links' in d || 'viewQueue' in d) {
      linksView = 'links' in d;
      draw();
    }
    if (d.step) load({ type: 'move', key: row.key, step: Number(d.step) });
    if ('share' in d) shareDialog(state.rows, row, load, mark);
    if (d.toggle)
      load({
        type: 'toggle',
        token: d.toggle,
        disabled: !state.links.find((l) => l.token === d.toggle).disabled,
      });
    if (d.revoke && confirm('Excluir definitivamente o link?'))
      load({ type: 'revoke', token: d.revoke });
    if (d.copy) {
      const url = location.origin + '/api/acompanhar/' + d.copy;
      try {
        await navigator.clipboard.writeText(url);
        toast('Link copiado.');
      } catch {
        prompt('Copie o link de acompanhamento', url);
      }
    }
  };
  load();
}
