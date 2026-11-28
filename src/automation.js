import { esc } from './ui.js';
import { periodLabel } from './report-data.js';
import { alertTypes } from './alert-data.js';

const modes = { general: 'Geral', companies: 'Por empresa', both: 'Ambos' };

export function renderAutomation() {
  return '<section class="panel settings" id="studio-automation"><h2>Notificações e relatórios por e-mail</h2><p role="status">Carregando configurações…</p></section>';
}

export function bindAutomation(api, toast, root = document) {
  const panel = root.querySelector('#studio-automation');
  if (!panel) return;
  const request = (path, method, data) =>
    api(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  (async () => {
    const settings = await (await api('automation')).json();
    if (!panel.isConnected) return;
    const { alerts, mailReady, mailSchedule, pushKey } = settings;
    const deliveryStatus = {
      accepted: 'Aceito pelo provedor',
      rejected: 'Recusado pelo provedor',
      unavailable: 'Provedor temporariamente indisponível',
      uncertain: 'Aguardando confirmação',
      review: 'Requer verificação no provedor',
    };
    const nextDate = mailSchedule.next.split('-').reverse().join('/');
    const dispatchHistory = mailSchedule.deliveries
      .slice(0, 20)
      .map(
        (row) =>
          `<tr><th scope="row">${esc(row.recipient)}</th><td>${esc(periodLabel(row.event))}</td>
      <td>${deliveryStatus[row.sent ? 'accepted' : row.result] || 'Processando'}</td>
      <td>${new Date(row.attempt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</td></tr>`,
      )
      .join('');
    panel.innerHTML = `<h2>Notificações do estúdio</h2>
      <form id="automation-form">
        <fieldset><legend>Tipos de notificação</legend><div class="automation-options">
        ${Object.entries(alertTypes)
          .map(
            ([key, label]) =>
              `<label><input type="checkbox" name="${key}" ${alerts.types[key] ? 'checked' : ''}> ${label}</label>`,
          )
          .join('')}
        </div></fieldset>
        <div class="report-controls">
          <label>A partir de<input type="time" name="start" value="${esc(alerts.start)}" required></label>
          <label>Até<input type="time" name="end" value="${esc(alerts.end)}" required></label>
          <label>Meta mensal de thumbs<input type="number" name="goalCount" min="0" max="100000" step="1" value="${alerts.goal}" required></label>
        </div>
        <p>Horário de Brasília. Horários iguais permitem alertas o dia inteiro. Meta zero desativa o acompanhamento da meta.</p>
        <p role="status" data-push-status>${pushKey ? 'Ative o push em cada dispositivo que deve receber alertas.' : 'O servidor aguarda a configuração das chaves de Web Push.'}</p>
        <div class="report-controls"><button class="secondary" type="button" data-push="enable" ${pushKey ? '' : 'disabled'}>Ativar push neste aparelho</button>
        <button class="secondary" type="button" data-push="disable">Desativar neste aparelho</button></div>
        <div class="automation-mail">
        <h2>Envio mensal por e-mail</h2>
        <p class="automation-mail-state" data-ready="${mailReady}">${mailReady ? 'Remetente configurado' : 'Envio pausado · remetente pendente'}</p>
        <p>${
          mailReady
            ? `Próximo fechamento programado para <strong>${nextDate} às ${mailSchedule.time}</strong> (Brasília).`
            : 'Configure RESEND_API_KEY e REPORT_FROM_EMAIL no servidor para ativar o envio. Você já pode cadastrar os destinatários.'
        }</p>
        <p>O servidor envia o PDF com o mês encerrado e o acumulado anual a partir das ${mailSchedule.time} do dia 1. Destinatários ativos recebem a opção escolhida abaixo.</p>
        ${mailSchedule.due && mailReady ? `<p>Envios do fechamento de ${esc(periodLabel(mailSchedule.period))} ainda podem ser processados nesta semana.</p>` : ''}
        </div>
        <div data-recipients></div>
        <div class="report-controls"><button class="secondary" type="button" data-add-recipient>Adicionar destinatário</button>
        <button class="primary" type="submit">Salvar configurações</button></div>
      </form>
      <details class="report-details"><summary>Histórico de envios</summary>
      ${
        dispatchHistory
          ? `<div class="report-table-scroll"><table class="report-table"><thead><tr><th>Destinatário</th><th>Fechamento</th><th>Situação</th><th>Última tentativa</th></tr></thead><tbody>${dispatchHistory}</tbody></table></div>`
          : '<p>Nenhuma tentativa de envio registrada para os destinatários ativos.</p>'
      }</details>`;
    const form = panel.querySelector('form');
    const markDirty = () => {
      form.dataset.dirty = '';
    };
    form.oninput = markDirty;
    const list = form.querySelector('[data-recipients]');
    const add = ({ email = '', active = true, mode = 'both' } = {}) => {
      const row = document.createElement('div');
      row.className = 'report-controls automation-recipient';
      row.innerHTML = `<label>E-mail<input type="email" data-email value="${esc(email)}" maxlength="254" required></label>
        <label>Relatórios<select>${Object.entries(modes)
          .map(
            ([value, label]) =>
              `<option value="${value}" ${mode === value ? 'selected' : ''}>${label}</option>`,
          )
          .join('')}</select></label>
        <label class="automation-active"><input type="checkbox" ${active ? 'checked' : ''}> Ativo</label>
        <button type="button" class="secondary">Remover</button>`;
      row.querySelector('button').onclick = () => {
        row.remove();
        markDirty();
      };
      list.append(row);
      return row;
    };
    settings.recipients.forEach(add);
    form.querySelector('[data-add-recipient]').onclick = () => {
      if (list.children.length >= 50) return toast('Limite de 50 destinatários atingido.');
      add().querySelector('input').focus();
      markDirty();
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      const fields = new FormData(form);
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      try {
        await request('automation', 'PUT', {
          alerts: {
            types: Object.fromEntries(Object.keys(alertTypes).map((key) => [key, fields.has(key)])),
            start: fields.get('start'),
            end: fields.get('end'),
            goal: Number(fields.get('goalCount')),
          },
          recipients: Array.from(list.children, (row) => ({
            email: row.querySelector('[data-email]').value.trim(),
            active: row.querySelector('[type="checkbox"]').checked,
            mode: row.querySelector('select').value,
          })),
        });
        delete form.dataset.dirty;
        toast('Configurações salvas.');
      } catch (error) {
        toast(error.message);
      } finally {
        button.disabled = false;
      }
    };
    const status = form.querySelector('[data-push-status]');
    const buttons = [...form.querySelectorAll('[data-push]')];
    for (const button of buttons)
      button.onclick = async () => {
        buttons.forEach((item) => {
          item.disabled = true;
        });
        const enable = button.dataset.push === 'enable';
        try {
          if (!navigator.serviceWorker || !globalThis.PushManager)
            throw Error('Este aparelho não oferece Web Push neste endereço.');
          const registration = await navigator.serviceWorker.getRegistration();
          if (!registration)
            throw Error('Recarregue o app para concluir a instalação do serviço de push.');
          let subscription = await registration.pushManager.getSubscription();
          if (enable) {
            subscription ||= await registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: pushKey,
            });
            await request('automation/device', 'POST', subscription.toJSON());
            status.textContent = 'Push ativo neste aparelho.';
          } else {
            if (subscription) {
              await request('automation/device', 'DELETE', { endpoint: subscription.endpoint });
              await subscription.unsubscribe();
            }
            status.textContent = 'Push desativado neste aparelho.';
          }
        } catch (error) {
          toast(error.message);
        } finally {
          buttons.forEach((item) => {
            item.disabled = item.dataset.push === 'enable' && !pushKey;
          });
        }
      };
  })().catch(() => {
    const status = panel.querySelector('[role="status"]');
    if (status)
      status.textContent = 'Configurações indisponíveis. Verifique sua conexão e recarregue.';
  });
}
