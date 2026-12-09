(function () {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const state = {
    children: [],
    tasks: [],
    habits: [],
    rules: [],
    selectedChildId: null,
  };

  const KIND_NAMES = {
    task: '任务',
    habit: '习惯',
    review: '家长审核',
    review_result: '审核结果',
    custom: '自定义文字',
  };
  const STATUS_NAMES = {
    pending: '待投递',
    processing: '投递中',
    accepted: '已受理',
    failed: '投递失败',
    skipped: '已跳过',
    cancelled: '已取消',
  };
  const WEEKDAYS = [
    ['一', 2], ['二', 4], ['三', 8], ['四', 16],
    ['五', 32], ['六', 64], ['日', 1],
  ];

  const esc = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const formatTime = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour12: false,
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const sourceList = (kind) => (kind === 'task' ? state.tasks : state.habits);
  const sourceLabel = (rule) => {
    const list = sourceList(rule.kind);
    const source = list.find((item) => Number(item.id) === Number(rule.source_id));
    return source ? (source.title || source.name) : (rule.source_id ? `来源 #${rule.source_id}` : '');
  };

  const dayNames = (mask) => {
    const days = WEEKDAYS.filter(([, bit]) => (Number(mask) & bit) !== 0).map(([name]) => `周${name}`);
    if (days.length === 7) return '每天';
    return days.join('、') || '未设置';
  };

  const scheduleLabel = (rule) => rule.kind === 'review'
    ? `提交后 ${rule.delay_minutes} 分钟`
    : `${dayNames(rule.days_of_week)} ${String(rule.time_of_day || '').slice(0, 5)}`;

  const speakerLabel = (value) => ({
    touchscreen: '触屏小爱音箱',
    play: '小爱音箱 Play',
  }[value] || value);

  const speakerLabels = (value) => (
    (Array.isArray(value) ? value : [value]).map(speakerLabel).filter(Boolean).join('、')
  );

  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    if (!auth.requireAuth()) return;
    const user = auth.getUser();
    if (user && user.role !== 'parent') {
      if (auth.hasParentSession && auth.hasParentSession()) {
        auth.restoreParentSession();
      } else {
        window.location.href = 'daily-practice.html';
        return;
      }
    }
    renderNav();
    bindEvents();
    await loadBaseData();
    await Promise.all([loadRules(), loadRecords()]);
  }

  function bindEvents() {
    $('#btnNewRule').addEventListener('click', () => openForm());
    $('#btnCloseForm').addEventListener('click', closeForm);
    $('#btnCancelEdit').addEventListener('click', closeForm);
    $('#ruleForm').addEventListener('submit', saveRule);
    $('#ruleKind').addEventListener('change', syncFormKind);
    document.querySelectorAll('input[name="ruleSpeaker"]').forEach((input) => {
      input.addEventListener('change', syncSpeaker);
    });
    $('#childFilter').addEventListener('change', async () => {
      state.selectedChildId = Number($('#childFilter').value) || null;
      $('#ruleChild').value = $('#childFilter').value;
      await Promise.all([loadRules(), loadRecords()]);
    });
    $('#btnRefreshRecords').addEventListener('click', loadRecords);
  }

  async function loadBaseData() {
    try {
      const [status, childrenResult, tasks, habitsResult] = await Promise.all([
        api.get('/reminders/status'),
        api.get('/auth/children'),
        api.get('/tasks'),
        api.get('/habits'),
      ]);
      state.children = Array.isArray(childrenResult)
        ? childrenResult
        : (childrenResult.children || childrenResult.list || []);
      state.tasks = Array.isArray(tasks) ? tasks : (tasks.tasks || []);
      state.habits = habitsResult.habits || [];
      renderStatus(status);
      renderChildOptions();
    } catch (err) {
      $('#reminderStatus').className = 'reminder-status warning';
      $('#reminderStatus').textContent = `提醒服务暂不可用：${err.message}`;
      $('#btnNewRule').disabled = true;
      ui.showError($('#rulesList'), err.message || '提醒规则加载失败', loadBaseData);
      throw err;
    }
  }

  function renderStatus(status) {
    const element = $('#reminderStatus');
    if (!status.enabled) {
      element.className = 'reminder-status warning';
      element.textContent = '提醒服务尚未启用。规则可以保存，但不会投递；启用后每 60 秒扫描一次。';
    } else if (!status.configured) {
      element.className = 'reminder-status warning';
      element.textContent = '提醒服务已启用，但还未配置 Home Assistant Webhook，因此不会投递。';
    } else {
      element.className = 'reminder-status';
      element.textContent = `提醒服务已启用，按上海时区每 ${Math.round(status.interval_ms / 1000)} 秒扫描一次。`;
    }
  }

  function renderChildOptions() {
    const options = state.children.map((child) => `<option value="${child.id}">${esc(child.nickname || child.username)}</option>`).join('');
    $('#childFilter').innerHTML = options || '<option value="">暂无儿童</option>';
    $('#ruleChild').innerHTML = options || '<option value="">暂无儿童</option>';
    state.selectedChildId = state.children[0]?.id || null;
    if (state.selectedChildId) {
      $('#childFilter').value = String(state.selectedChildId);
      $('#ruleChild').value = String(state.selectedChildId);
    }
    $('#btnNewRule').disabled = !state.selectedChildId;
  }

  async function loadRules() {
    if (!state.selectedChildId) {
      $('#rulesList').setAttribute('aria-busy', 'false');
      ui.showEmpty($('#rulesList'), '请先绑定或创建儿童账号。');
      return;
    }
    $('#rulesList').setAttribute('aria-busy', 'true');
    $('#rulesList').innerHTML = '<div class="loading-state">正在加载提醒规则...</div>';
    try {
      const result = await api.get('/reminders/rules', { child_id: state.selectedChildId });
      state.rules = result.rules || [];
      $('#rulesList').setAttribute('aria-busy', 'false');
      renderRules();
    } catch (err) {
      $('#rulesList').setAttribute('aria-busy', 'false');
      ui.showError($('#rulesList'), err.message || '规则加载失败', loadRules);
    }
  }

  function renderRules() {
    if (!state.rules.length) {
      ui.showEmpty($('#rulesList'), '这个孩子还没有提醒规则，可点击“新建提醒”添加。', '新建提醒', () => openForm());
      return;
    }
    $('#rulesList').innerHTML = state.rules.map((rule) => {
      const source = sourceLabel(rule);
      return `<article class="reminder-item ${rule.enabled ? 'is-enabled' : 'is-disabled'}">
        <div class="reminder-item-header">
          <div>
            <h3 class="reminder-item-title">${esc(rule.title)}</h3>
            <div class="reminder-meta">
              <span>${KIND_NAMES[rule.kind] || rule.kind}</span>
              ${source ? `<span>${esc(source)}</span>` : ''}
              <span>${esc(scheduleLabel(rule))}</span>
              <span>${esc(speakerLabels(rule.speaker_targets || rule.speaker_target))}</span>
              <span>静默 ${String(rule.quiet_start).slice(0, 5)}–${String(rule.quiet_end).slice(0, 5)}</span>
            </div>
          </div>
          <span class="status-pill ${rule.enabled ? 'enabled' : 'disabled'}">${rule.enabled ? '已启用' : '已停用'}</span>
        </div>
        ${rule.message_template ? `<p class="reminder-message">${esc(rule.message_template)}</p>` : ''}
        <div class="reminder-actions">
          <button class="btn-secondary btn-sm" type="button" data-action="edit" data-id="${rule.id}">编辑</button>
          <button class="btn-secondary btn-sm" type="button" data-action="toggle" data-id="${rule.id}">${rule.enabled ? '停用' : '启用'}</button>
          <button class="btn-danger btn-sm" type="button" data-action="delete" data-id="${rule.id}">删除</button>
        </div>
      </article>`;
    }).join('');

    $('#rulesList').querySelectorAll('[data-action]').forEach((button) => {
      button.addEventListener('click', () => {
        const rule = state.rules.find((item) => Number(item.id) === Number(button.dataset.id));
        if (!rule) return;
        if (button.dataset.action === 'edit') openForm(rule);
        if (button.dataset.action === 'toggle') toggleRule(rule);
        if (button.dataset.action === 'delete') deleteRule(rule);
      });
    });
  }

  async function loadRecords() {
    if (!state.selectedChildId) {
      $('#instancesList').setAttribute('aria-busy', 'false');
      ui.showEmpty($('#instancesList'), '暂无投递记录。');
      return;
    }
    $('#instancesList').setAttribute('aria-busy', 'true');
    $('#instancesList').innerHTML = '<div class="loading-state">正在加载投递记录...</div>';
    try {
      const result = await api.get('/reminders/instances', { child_id: state.selectedChildId, limit: 30 });
      renderInstances(result.instances || []);
    } catch (err) {
      $('#instancesList').setAttribute('aria-busy', 'false');
      ui.showError($('#instancesList'), err.message || '记录加载失败', loadRecords);
    }
  }

  function renderInstances(instances) {
    if (!instances.length) {
      $('#instancesList').setAttribute('aria-busy', 'false');
      ui.showEmpty($('#instancesList'), '暂无投递记录。');
      return;
    }
    $('#instancesList').innerHTML = instances.map((item) => `<article class="reminder-item">
      <div class="reminder-item-header">
        <h3 class="reminder-item-title">${esc(item.message)}</h3>
        <span class="status-pill ${item.status}">${STATUS_NAMES[item.status] || item.status}</span>
      </div>
      <div class="reminder-meta">
        <span>${KIND_NAMES[item.kind] || item.kind}</span>
        <span>设备：${esc(speakerLabel(item.speaker_target))}</span>
        <span>计划：${esc(formatTime(item.scheduled_at))}</span>
        <span>尝试：${item.attempts} 次</span>
        ${item.accepted_at ? `<span>受理：${esc(formatTime(item.accepted_at))}</span>` : ''}
      </div>
      ${item.last_error ? `<p class="reminder-message">最近错误：${esc(item.last_error)}</p>` : ''}
    </article>`).join('');
  }

  function populateSources(kind, selectedId = null) {
    const select = $('#ruleSource');
    const list = sourceList(kind);
    const previous = selectedId || select.value;
    select.innerHTML = list.length
      ? list.map((item) => `<option value="${item.id}">${esc(item.title || item.name)}</option>`).join('')
      : '<option value="">暂无可用来源</option>';
    if (previous && !list.some((item) => Number(item.id) === Number(previous))) {
      select.insertAdjacentHTML('afterbegin', `<option value="${esc(previous)}">原关联来源 #${esc(previous)}</option>`);
    }
    if (previous) select.value = String(previous);
    $('#sourceHelp').textContent = kind === 'task'
      ? '任务完成或审核通过后，当天原提醒会自动取消。'
      : '习惯提醒每天到点播报，不受打卡状态影响。';
  }

  function syncFormKind() {
    const kind = $('#ruleKind').value;
    const recurring = kind !== 'review';
    $('#sourceGroup').hidden = !['task', 'habit'].includes(kind);
    $('#kindHelp').textContent = kind === 'review'
      ? '同一孩子仅启用一条审核提醒。孩子提交后提醒家长，家长通过或拒绝后提醒孩子；两类提醒分别等待 2 分钟合并，共用音箱和静默设置。'
      : '选择要设置的提醒类型。';
    $('#ruleSource').required = ['task', 'habit'].includes(kind);
    $('#timeGroup').hidden = !recurring;
    $('#ruleTime').required = recurring;
    $('#daysGroup').hidden = !recurring;
    if (['task', 'habit'].includes(kind)) populateSources(kind);
  }

  function syncSpeaker() {
    const custom = $('input[name="ruleSpeaker"][value="media_player.custom"]').checked;
    $('#entityGroup').hidden = !custom;
    $('#ruleEntity').required = custom;
    if (!custom) $('#ruleEntity').value = '';
  }

  function openForm(rule = null) {
    if (!state.selectedChildId) {
      ui.showToast('请先绑定或创建儿童账号', 'warning');
      return;
    }
    $('#ruleForm').reset();
    $('#ruleId').value = rule?.id || '';
    $('#ruleFormTitle').textContent = rule ? '编辑提醒' : '新建提醒';
    $('#ruleChild').value = String(rule?.child_id || state.selectedChildId);
    $('#ruleKind').value = rule?.kind || 'custom';
    $('#ruleTitle').value = rule?.title || '';
    $('#ruleMessage').value = rule?.message_template || '';
    $('#ruleTime').value = String(rule?.time_of_day || '19:00').slice(0, 5);
    $('#ruleDelay').value = rule?.delay_minutes ?? 0;
    $('#quietStart').value = String(rule?.quiet_start || '23:00').slice(0, 5);
    $('#quietEnd').value = String(rule?.quiet_end || '06:00').slice(0, 5);
    $('#ruleStarts').value = rule?.starts_on ? String(rule.starts_on).slice(0, 10) : '';
    $('#ruleEnds').value = rule?.ends_on ? String(rule.ends_on).slice(0, 10) : '';
    $('#ruleEnabled').checked = rule ? rule.enabled : true;
    const mask = rule?.days_of_week ?? 127;
    document.querySelectorAll('input[name="ruleDays"]').forEach((input) => {
      input.checked = (Number(mask) & Number(input.value)) !== 0;
    });
    const targets = Array.isArray(rule?.speaker_targets) && rule.speaker_targets.length
      ? rule.speaker_targets
      : [rule?.speaker_target || 'touchscreen'];
    const customTarget = targets.find((target) => target.startsWith('media_player.')) || '';
    document.querySelectorAll('input[name="ruleSpeaker"]').forEach((input) => {
      input.checked = input.value === 'media_player.custom'
        ? Boolean(customTarget)
        : targets.includes(input.value);
    });
    $('#ruleEntity').value = customTarget;
    syncFormKind();
    if (rule?.source_id) populateSources(rule.kind, rule.source_id);
    syncSpeaker();
    $('#ruleFormCard').hidden = false;
    $('#ruleFormCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function closeForm() {
    $('#ruleFormCard').hidden = true;
    $('#ruleForm').reset();
  }

  async function saveRule(event) {
    event.preventDefault();
    const kind = $('#ruleKind').value;
    const recurring = kind !== 'review';
    const days = [...document.querySelectorAll('input[name="ruleDays"]:checked')]
      .reduce((mask, input) => mask | Number(input.value), 0);
    if (recurring && !days) {
      ui.showToast('请至少选择一个重复日期', 'warning');
      return;
    }
    const customTarget = $('input[name="ruleSpeaker"][value="media_player.custom"]').checked
      ? $('#ruleEntity').value.trim()
      : '';
    const speakerTargets = [
      ...[...document.querySelectorAll('input[name="ruleSpeaker"]:checked')]
        .map((input) => input.value)
        .filter((value) => value !== 'media_player.custom'),
      ...(customTarget ? [customTarget] : []),
    ];
    if (!speakerTargets.length) {
      ui.showToast('请至少选择一个播报设备', 'warning');
      return;
    }
    if ($('input[name="ruleSpeaker"][value="media_player.custom"]').checked
      && !/^media_player\.[a-z0-9_]+$/.test(customTarget)) {
      ui.showToast('请输入有效的 Home Assistant 实体 ID', 'warning');
      return;
    }
    const payload = {
      child_id: Number($('#ruleChild').value),
      kind,
      source_id: ['task', 'habit'].includes(kind) ? Number($('#ruleSource').value) : null,
      title: $('#ruleTitle').value.trim(),
      message_template: $('#ruleMessage').value.trim() || null,
      time_of_day: $('#ruleTime').value,
      days_of_week: days,
      delay_minutes: Number($('#ruleDelay').value),
      speaker_targets: speakerTargets,
      speaker_target: speakerTargets[0],
      quiet_start: $('#quietStart').value,
      quiet_end: $('#quietEnd').value,
      starts_on: $('#ruleStarts').value || null,
      ends_on: $('#ruleEnds').value || null,
      enabled: $('#ruleEnabled').checked,
    };
    const id = $('#ruleId').value;
    const button = $('#btnSaveRule');
    button.disabled = true;
    try {
      if (id) await api.put(`/reminders/rules/${id}`, payload);
      else await api.post('/reminders/rules', payload);
      ui.showToast(id ? '提醒已更新' : '提醒已创建', 'success');
      closeForm();
      await loadRules();
    } catch (err) {
      ui.showToast(err.message || '保存失败', 'error');
    } finally {
      button.disabled = false;
    }
  }

  async function toggleRule(rule) {
    try {
      await api.put(`/reminders/rules/${rule.id}`, { enabled: !rule.enabled });
      await loadRules();
    } catch (err) {
      ui.showToast(err.message || '操作失败', 'error');
    }
  }

  async function deleteRule(rule) {
    ui.showModal({
      title: '删除提醒',
      content: `<p>确定删除提醒“${esc(rule.title)}”吗？相关投递记录也会删除。</p>`,
      confirmText: '确认删除',
      danger: true,
      onConfirm: async () => {
        try {
          await api.del(`/reminders/rules/${rule.id}`);
          ui.showToast('提醒已删除', 'success');
          await Promise.all([loadRules(), loadRecords()]);
        } catch (err) {
          ui.showToast(err.message || '删除失败', 'error');
        }
      },
    });
  }
})();
