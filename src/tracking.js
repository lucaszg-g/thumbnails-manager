const refresh = document.querySelector('#refresh');
const message = document.querySelector('#message');
let main = document.querySelector('main');
let filter = 'all';
let synced = performance.now();
function countdown() {
  const now = Number(main.dataset.now) + performance.now() - synced;
  for (const el of main.querySelectorAll('[data-eta]')) {
    const mins = Math.ceil((Number(el.dataset.eta) - now) / 60000);
    const hours = Math.floor(mins / 60);
    el.textContent =
      mins <= 0
        ? 'Previsão em atualização'
        : `Em cerca de ${hours ? hours + 'h ' : ''}${mins % 60 || !hours ? (mins % 60) + ' min' : ''}`;
  }
}
function select(value) {
  const buttons = [...main.querySelectorAll('[data-filter]')];
  filter = buttons.some((b) => b.dataset.filter === value) ? value : 'all';
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.filter === filter));
  for (const el of main.querySelectorAll('[data-status]'))
    el.hidden = filter !== 'all' && filter !== el.dataset.status;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-filter]');
  if (b) select(b.dataset.filter);
  if (e.target.closest('.mine a')) select('all');
});
let updating = false;
async function update(checkOnly = false) {
  if (updating || refresh.hidden) return;
  if (!checkOnly) refresh.disabled = true;
  updating = true;
  try {
    const response = await fetch(location.pathname, {
      cache: 'no-store',
      headers: checkOnly ? { 'X-Queue-Version': main.dataset.version } : {},
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 204) {
      message.textContent = '';
      return;
    }
    if (response.status === 404) {
      main.replaceChildren();
      message.textContent = 'Este link expirou ou foi desativado.';
      refresh.hidden = true;
      clearInterval(timer);
      return;
    }
    if (!response.ok) throw Error();
    const next = new DOMParser()
      .parseFromString(await response.text(), 'text/html')
      .querySelector('main[data-now]');
    if (!next) throw Error();
    const focused = document.activeElement;
    const focusId = focused.closest('article')?.id;
    for (const details of main.querySelectorAll('details[open]')) {
      const dest = details.id
        ? next.querySelector('#' + details.id)
        : next.querySelector('#' + details.closest('article').id + ' details');
      if (dest) dest.open = true;
    }
    main.replaceWith(next);
    main = next;
    synced = performance.now();
    countdown();
    select(filter);
    if (focused.dataset.filter)
      main.querySelector(`[data-filter="${filter}"]`)?.focus({ preventScroll: true });
    if (focusId) main.querySelector('#' + focusId + ' summary')?.focus({ preventScroll: true });
    message.textContent = '';
  } catch {
    message.textContent = 'Não foi possível atualizar. Você está vendo a última consulta.';
  } finally {
    updating = false;
    refresh.disabled = false;
  }
}
refresh.onclick = () => update();
window.addEventListener('pageshow', (e) => {
  if (e.persisted) update();
});
window.addEventListener('online', () => update());
const timer = setInterval(() => {
  if (!document.hidden) update(performance.now() - synced < 60000);
}, 10000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) update();
});
countdown();
setInterval(countdown, 15000);
