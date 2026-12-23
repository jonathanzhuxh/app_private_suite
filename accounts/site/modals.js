import {
  SUGGESTED_GROUPS, TWO_FACTOR_OPTIONS,
  createItemId, generateDomainEmail, isValidDomainInput, normalizeDomain, todayIsoDate,
} from './model.js?v=5';

let modalController = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function buildSelectOptions(options, selectedValue, includeAllLabel = '') {
  const frag = document.createDocumentFragment();
  if (includeAllLabel) {
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = includeAllLabel;
    if (selectedValue === 'all') allOpt.selected = true;
    frag.append(allOpt);
  }
  for (const item of options) {
    const opt = document.createElement('option');
    opt.value = item.value;
    opt.textContent = item.label;
    if (selectedValue === item.value) opt.selected = true;
    frag.append(opt);
  }
  return frag;
}

function createField(labelText, control) {
  const label = el('label', 'acc-field');
  label.append(el('span', '', labelText), control);
  return label;
}

export function closeModal() {
  modalController?.abort();
  modalController = null;
  document.getElementById('acc-modal-backdrop')?.remove();
}

function createModalShell(titleText, titleId) {
  closeModal();
  modalController = new AbortController();

  const backdrop = el('div', 'acc-modal-backdrop');
  backdrop.id = 'acc-modal-backdrop';
  const modal = el('div', 'acc-modal');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', titleId);

  const head = el('div', 'acc-modal-head');
  const title = el('h2', '', titleText);
  title.id = titleId;
  const closeBtn = el('button', 'acc-icon-btn', '✕');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', '关闭');
  head.append(title, closeBtn);

  let pressedOnBackdrop = false;
  backdrop.addEventListener('pointerdown', (e) => {
    pressedOnBackdrop = e.target === backdrop;
  });
  backdrop.addEventListener('click', (e) => {
    const shouldClose = pressedOnBackdrop && e.target === backdrop;
    pressedOnBackdrop = false;
    if (shouldClose) closeModal();
  });
  closeBtn.addEventListener('click', closeModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  }, { signal: modalController.signal });

  return { backdrop, modal, head, signal: modalController.signal };
}

function renderModalError(alertBox, err, { onSyncBaseline, getCountText }) {
  alertBox.replaceChildren(document.createTextNode(err?.message || '保存失败，请检查网络后重试。'));
  if (err?.code === 'missing-token' || err?.code === 'auth-error') {
    const link = el('a', '', '前往系统设置配置回写令牌');
    link.href = '/settings/?tab=sync';
    alertBox.append(link);
  } else if (err?.code === 'conflict' && typeof onSyncBaseline === 'function') {
    const syncBtn = el('button', 'acc-btn small', '同步云端最新基线');
    syncBtn.type = 'button';
    syncBtn.addEventListener('click', async () => {
      syncBtn.disabled = true;
      await onSyncBaseline();
      const suffix = getCountText ? getCountText() : '';
      alertBox.textContent = `✓ 已同步云端最新基线${suffix}，可再次点击「保存并写回」。`;
    });
    alertBox.append(syncBtn);
  }
  alertBox.hidden = false;
}

export function openDomainModal({ defaultDomain, onSave, onSyncBaseline }) {
  const { backdrop, modal, head, signal } = createModalShell('修改默认私有域名', 'acc-domain-modal-title');

  const form = document.createElement('form');
  form.className = 'acc-form';
  const domainInput = document.createElement('input');
  domainInput.type = 'text';
  domainInput.required = true;
  domainInput.placeholder = '例如：jonathanzhuxh.com';
  domainInput.value = defaultDomain;

  const field = createField('默认私有域名（用于一键生成 *@域名 邮箱）', domainInput);
  field.append(el('p', 'acc-field-hint', '仅更新默认模板域名，不会自动修改已有账号的邮箱字段。'));

  const alertBox = el('div', 'acc-alert-banner');
  alertBox.hidden = true;
  form.append(field, alertBox);

  const foot = el('div', 'acc-modal-foot');
  const cancelBtn = el('button', 'acc-btn', '取消');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', closeModal);
  const saveBtn = el('button', 'acc-btn primary', '保存并写回');
  saveBtn.type = 'submit';
  foot.append(cancelBtn, saveBtn);
  form.append(foot);

  modal.append(head, form);
  backdrop.append(modal);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertBox.hidden = true;
    alertBox.replaceChildren();
    const raw = domainInput.value.trim();
    if (!isValidDomainInput(raw)) {
      alertBox.textContent = '请输入有效的域名格式（例如：jonathanzhuxh.com）。';
      alertBox.hidden = false;
      domainInput.focus();
      return;
    }
    const normalized = normalizeDomain(raw);
    saveBtn.disabled = true;
    cancelBtn.disabled = true;
    try {
      await onSave(normalized, signal);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      saveBtn.disabled = false;
      cancelBtn.disabled = false;
      renderModalError(alertBox, err, { onSyncBaseline });
    }
  });

  document.body.append(backdrop);
  domainInput.focus();
}

export function openItemModal({ existing = null, defaultDomain, existingGroups = [], getRegistryCount, onSave, onDelete, onSyncBaseline }) {
  const isEdit = Boolean(existing);
  const { backdrop, modal, head, signal } = createModalShell(
    isEdit ? '编辑账号' : '新增账号',
    'acc-item-modal-title',
  );

  const form = document.createElement('form');
  form.className = 'acc-form';

  const serviceInput = document.createElement('input');
  serviceInput.type = 'text';
  serviceInput.required = true;
  serviceInput.placeholder = '例如：GitHub、Cloudflare、Apple';
  serviceInput.value = existing?.service || '';

  const groupInput = document.createElement('input');
  groupInput.type = 'text';
  groupInput.placeholder = 'A / B / C / D / E 或自定义';
  groupInput.value = existing?.group || '';
  const groupListId = 'acc-group-datalist';
  groupInput.setAttribute('list', groupListId);

  const datalist = document.createElement('datalist');
  datalist.id = groupListId;
  const mergedGroups = [...new Set([...SUGGESTED_GROUPS, ...existingGroups])];
  for (const name of mergedGroups) {
    const opt = document.createElement('option');
    opt.value = name;
    datalist.append(opt);
  }

  const topRow = el('div', 'acc-form-row');
  const groupField = createField('分组（可选）', groupInput);
  groupField.append(datalist);
  topRow.append(createField('服务名称', serviceInput), groupField);

  const emailFieldWrap = el('div', 'acc-field');
  emailFieldWrap.append(el('span', '', '登录邮箱'));
  const emailRow = el('div', 'acc-email-input-row');
  const emailInput = document.createElement('input');
  emailInput.type = 'email';
  emailInput.autocomplete = 'off';
  emailInput.placeholder = `例如：github@${defaultDomain}`;
  emailInput.value = existing?.email || '';

  const genBtn = el('button', 'acc-btn', '生成');
  genBtn.type = 'button';
  genBtn.title = `按服务名生成 *@${defaultDomain}`;
  emailRow.append(emailInput, genBtn);
  emailFieldWrap.append(emailRow);

  const usernameInput = document.createElement('input');
  usernameInput.type = 'text';
  usernameInput.autocomplete = 'off';
  usernameInput.placeholder = '可选，例如 handle / ID';
  usernameInput.value = existing?.username || '';

  const nativeEmailInput = document.createElement('input');
  nativeEmailInput.type = 'email';
  nativeEmailInput.autocomplete = 'off';
  nativeEmailInput.placeholder = '可选，如 @icloud.com';
  nativeEmailInput.value = existing?.nativeEmail || '';

  const identityRow = el('div', 'acc-form-row');
  identityRow.append(createField('用户名（可选）', usernameInput), createField('原生邮箱（可选）', nativeEmailInput));

  const twoFactorSelect = document.createElement('select');
  twoFactorSelect.append(buildSelectOptions(TWO_FACTOR_OPTIONS, existing?.twoFactor || 'none'));

  const dateFieldWrap = el('div', 'acc-field');
  dateFieldWrap.append(el('span', '', '密码更新日期'));
  const dateRow = el('div', 'acc-email-input-row');
  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = existing?.passwordUpdatedAt || '';

  const todayBtn = el('button', 'acc-btn', '今天');
  todayBtn.type = 'button';
  todayBtn.title = '填入今天的日期';
  dateRow.append(dateInput, todayBtn);
  dateFieldWrap.append(dateRow);

  const securityRow = el('div', 'acc-form-row');
  securityRow.append(createField('两步验证', twoFactorSelect), dateFieldWrap);

  const alertBox = el('div', 'acc-alert-banner');
  alertBox.hidden = true;

  form.append(
    topRow,
    emailFieldWrap,
    identityRow,
    securityRow,
    alertBox,
  );

  const foot = el('div', 'acc-modal-foot');
  let delBtn = null;
  if (isEdit && typeof onDelete === 'function') {
    delBtn = el('button', 'acc-btn-ghost danger acc-modal-delete', '删除');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      alertBox.hidden = true;
      alertBox.replaceChildren();
      delBtn.disabled = true;
      saveBtn.disabled = true;
      cancelBtn.disabled = true;
      try {
        await onDelete(existing, signal);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        delBtn.disabled = false;
        saveBtn.disabled = false;
        cancelBtn.disabled = false;
        if (err?.message) {
          renderModalError(alertBox, err, {
            onSyncBaseline,
            getCountText: () => `（当前共 ${getRegistryCount()} 条）`,
          });
        }
      }
    });
    foot.append(delBtn);
  }
  const footRight = el('div', 'acc-modal-foot-right');
  const cancelBtn = el('button', 'acc-btn', '取消');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', closeModal);
  const saveBtn = el('button', 'acc-btn primary', '保存');
  saveBtn.type = 'submit';
  footRight.append(cancelBtn, saveBtn);
  foot.append(footRight);
  form.append(foot);

  modal.append(head, form);
  backdrop.append(modal);

  genBtn.addEventListener('click', () => {
    emailInput.value = generateDomainEmail(serviceInput.value, existing?.site || '', defaultDomain);
    emailInput.focus();
  });

  todayBtn.addEventListener('click', () => {
    dateInput.value = todayIsoDate();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertBox.hidden = true;
    alertBox.replaceChildren();

    const service = serviceInput.value.trim();
    if (!service) {
      alertBox.textContent = '请填写服务名称。';
      alertBox.hidden = false;
      serviceInput.focus();
      return;
    }

    const email = emailInput.value.trim();
    const passwordUpdatedAt = dateInput.value.trim();
    const isDomainEmail = email.toLowerCase().endsWith(`@${normalizeDomain(defaultDomain)}`);

    // Preserve legacy fields on existing items without cluttering the form
    const nextItem = {
      id: existing?.id || createItemId(service, ''),
      service,
      site: existing?.site || '',
      tier: existing?.tier || 'general',
      group: groupInput.value.trim(),
      username: usernameInput.value.trim(),
      email,
      nativeEmail: nativeEmailInput.value.trim(),
      emailType: isDomainEmail ? 'domain' : (existing?.emailType === 'relay' ? 'relay' : 'native'),
      auth: existing?.auth || 'password',
      twoFactor: twoFactorSelect.value,
      status: passwordUpdatedAt ? 'done' : (existing?.status === 'closed' ? 'closed' : 'todo'),
      passwordUpdatedAt,
      note: existing?.note || '',
    };

    saveBtn.disabled = true;
    cancelBtn.disabled = true;
    if (delBtn) delBtn.disabled = true;
    try {
      await onSave(nextItem, isEdit, signal);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      saveBtn.disabled = false;
      cancelBtn.disabled = false;
      if (delBtn) delBtn.disabled = false;
      renderModalError(alertBox, err, {
        onSyncBaseline,
        getCountText: () => `（当前共 ${getRegistryCount()} 条）`,
      });
    }
  });

  document.body.append(backdrop);
  serviceInput.focus();
}
