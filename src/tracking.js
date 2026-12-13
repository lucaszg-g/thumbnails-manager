const refresh = document.querySelector('#refresh');
const message = document.querySelector('#message');
let main = document.querySelector('main');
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
document.addEventListener('click', (e) => {
  const opener = e.target.closest('[data-open]');
  if (opener) document.getElementById(opener.dataset.open)?.showModal();
  if (e.target.matches('dialog .close')) e.target.closest('dialog').close();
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
      document.title = 'Link indisponível';
      message.textContent = 'Este link expirou ou foi desativado.';
      refresh.hidden = true;
      clearInterval(timer);
      return;
    }
    if (!response.ok) throw Error();
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const next = page.querySelector('main[data-now]');
    if (!next) throw Error();
    const focused = document.activeElement;
    const focusId = focused.matches('summary') && focused.closest('details[id], article')?.id;
    for (const details of main.querySelectorAll('details[open]')) {
      const dest = details.id
        ? next.querySelector('#' + details.id)
        : next.querySelector('#' + details.closest('article').id + ' details');
      if (dest) dest.open = true;
    }
    const dialogId = main.querySelector('dialog[open]')?.id;
    document.title = page.title;
    main.replaceWith(next);
    if (dialogId) {
      next.querySelector('[data-open="' + dialogId + '"]')?.focus({ preventScroll: true });
      document.getElementById(dialogId)?.showModal();
    }
    main = next;
    synced = performance.now();
    countdown();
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
