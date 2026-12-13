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
  if (e.target.closest('dialog .close')) e.target.closest('dialog').close();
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

const appearance = document.querySelector('#appearance');
document.querySelector('#settings').onclick = () => appearance.showModal();
const picker = appearance.querySelector('#accent');
const defaults = { mode: 'dark', color: '#bdb7ff' };
const storageKey = 'thumbs-tracking-appearance';
const colors = {
  Lavanda: defaults.color,
  Atlântico: '#729eff',
  Mata: '#85d5ab',
  Sakura: '#f597c1',
  Cítrica: '#fdce66',
  Cerâmica: '#ed9e7f',
};
for (const [name, hex] of Object.entries(colors)) {
  const button = document.createElement('button');
  button.dataset.color = hex;
  button.title = name;
  button.setAttribute('aria-label', name);
  button.style.backgroundColor = hex;
  appearance.querySelector('.swatches').append(button);
}
// Keep accent text readable even for extreme custom colors.
function readable(hex, light) {
  const rgb = hex
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16));
  for (let i = 0; i <= 20; i++) {
    const adjusted = rgb.map((v) => Math.round(v + (((light ? 0 : 255) - v) * i) / 20));
    const [r, g, b] = adjusted.map((v) =>
      v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4,
    );
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (light ? luminance <= 0.115 : luminance >= 0.43) return 'rgb(' + adjusted.join(',') + ')';
  }
}
let prefs;
function applyAppearance({ mode, color }, persist = true) {
  const light = mode === 'light';
  prefs = {
    mode: light ? 'light' : 'dark',
    color: /^#[a-f0-9]{6}$/i.test(color) ? color : defaults.color,
  };
  const root = document.documentElement;
  root.dataset.theme = prefs.mode;
  root.style.setProperty('--accent', readable(prefs.color, light));
  document.querySelector('meta[name="theme-color"]').content = light ? '#f5f6fc' : '#10121f';
  picker.value = prefs.color;
  for (const btn of appearance.querySelectorAll('[data-mode],[data-color]'))
    btn.setAttribute(
      'aria-pressed',
      String(btn.dataset.mode === prefs.mode || btn.dataset.color === prefs.color),
    );
  if (persist) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(prefs));
    } catch {
      /* Private browsing */
    }
  }
}
let stored;
try {
  stored = JSON.parse(localStorage.getItem(storageKey));
} catch {
  /* Storage unavailable */
}
applyAppearance(stored || defaults, false);
appearance.addEventListener('click', (event) => {
  const btn = event.target.closest('button');
  if (btn?.dataset.mode) applyAppearance({ ...prefs, mode: btn.dataset.mode });
  if (btn?.dataset.color) applyAppearance({ ...prefs, color: btn.dataset.color });
  if (btn?.id === 'restore') applyAppearance(defaults);
});
picker.oninput = () => applyAppearance({ ...prefs, color: picker.value });
