import {
  AUTH_OPTIONS, EMAIL_TYPE_OPTIONS, STATUS_OPTIONS, TIER_OPTIONS, TWO_FACTOR_OPTIONS,
  createItemId, generateDomainEmail, isValidDomainInput, normalizeDomain,
} from './model.js?v=1';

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

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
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

export function openItemModal({ existing = null, defaultDomain, getRegistryCount, onSave, onDelete, onSyncBaseline }) {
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
  serviceInput.placeholder = '例如：GitHub、Cloudflare、Notion';
  serviceInput.value = existing?.service || '';

  const siteInput = document.createElement('input');
  siteInput.type = 'text';
  siteInput.placeholder = '例如：github.com';
  siteInput.value = existing?.site || '';

  const row1 = el('div', 'acc-form-row');
  row1.append(createField('服务名称', serviceInput), createField('站点域名', siteInput));

  const tierSelect = document.createElement('select');
  tierSelect.append(buildSelectOptions(TIER_OPTIONS, existing?.tier || 'general'));

  const emailTypeSelect = document.createElement('select');
  emailTypeSelect.append(buildSelectOptions(EMAIL_TYPE_OPTIONS, existing?.emailType || 'domain'));

  const row2 = el('div', 'acc-form-row');
  row2.append(createField('账号分级', tierSelect), createField('邮箱类型', emailTypeSelect));

  const tier0Warn = el(
    'div',
    'acc-warn-banner',
    '提示：根账号建议保留原生邮箱，避免因域名解析或邮件转发故障产生循环依赖。',
  );

  const emailFieldWrap = el('div', 'acc-field');
  emailFieldWrap.append(el('span', '', '账号邮箱'));
  const emailRow = el('div', 'acc-email-input-row');
  const emailInput = document.createElement('input');
  emailInput.type = 'email';
  emailInput.autocomplete = 'off';
  emailInput.placeholder = `例如：github@${defaultDomain}`;
  emailInput.value = existing?.email || '';

  const genBtn = el('button', 'acc-btn', '一键生成');
  genBtn.type = 'button';
  genBtn.title = `按服务名或域名生成 *@${defaultDomain}`;
  emailRow.append(emailInput, genBtn);
  emailFieldWrap.append(emailRow);
  const emailHint = el('p', 'acc-field-hint', `私有域名默认格式：<slug>@${defaultDomain}`);
  emailFieldWrap.append(emailHint);

  const authSelect = document.createElement('select');
  authSelect.append(buildSelectOptions(AUTH_OPTIONS, existing?.auth || 'password'));

  const twoFactorSelect = document.createElement('select');
  twoFactorSelect.append(buildSelectOptions(TWO_FACTOR_OPTIONS, existing?.twoFactor || 'none'));

  const row3 = el('div', 'acc-form-row');
  row3.append(createField('登录方式', authSelect), createField('两步验证 (2FA)', twoFactorSelect));

  const statusSelect = document.createElement('select');
  statusSelect.append(buildSelectOptions(STATUS_OPTIONS, existing?.status || 'todo'));

  const noteInput = document.createElement('textarea');
  noteInput.rows = 2;
  noteInput.placeholder = '记录迁移要点、绑定方式或恢复备注（切勿填写密码）';
  noteInput.value = existing?.note || '';

  const alertBox = el('div', 'acc-alert-banner');
  alertBox.hidden = true;

  form.append(
    row1,
    row2,
    tier0Warn,
    emailFieldWrap,
    row3,
    createField('迁移状态', statusSelect),
    createField('备注（勿填密码）', noteInput),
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

  function syncDynamicHints() {
    const isDomain = emailTypeSelect.value === 'domain';
    const isTier0 = tierSelect.value === 'tier0';
    genBtn.hidden = !isDomain;
    emailHint.hidden = !isDomain;
    tier0Warn.hidden = !(isTier0 && isDomain);
  }

  syncDynamicHints();
  tierSelect.addEventListener('change', syncDynamicHints);
  emailTypeSelect.addEventListener('change', syncDynamicHints);

  genBtn.addEventListener('click', () => {
    emailInput.value = generateDomainEmail(serviceInput.value, siteInput.value, defaultDomain);
    emailInput.focus();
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

    const nextItem = {
      id: existing?.id || createItemId(service, siteInput.value.trim()),
      service,
      site: siteInput.value.trim(),
      tier: tierSelect.value,
      email: emailInput.value.trim(),
      emailType: emailTypeSelect.value,
      auth: authSelect.value,
      twoFactor: twoFactorSelect.value,
      status: statusSelect.value,
      note: noteInput.value.trim(),
    };

    saveBtn.disabled = true;
    cancelBtn.disabled = true;
    try {
      await onSave(nextItem, isEdit, signal);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      saveBtn.disabled = false;
      cancelBtn.disabled = false;
      renderModalError(alertBox, err, {
        onSyncBaseline,
        getCountText: () => `（当前共 ${getRegistryCount()} 条）`,
      });
    }
  });

  document.body.append(backdrop);
  serviceInput.focus();
}
