// 审核中心 - 家长审核孩子的任务完成/习惯打卡
(() => {
  const el = {
    list: document.getElementById('reviewList'),
    count: document.getElementById('pendingCount'),
    tabs: [...document.querySelectorAll('#reviewTabs .review-tab')],
    toolbar: document.getElementById('reviewToolbar'),
    selectAll: document.getElementById('selectAllReviews'),
    batchApprove: document.getElementById('batchApprove'),
    batchReject: document.getElementById('batchReject'),
    batchStatus: document.getElementById('batchStatus'),
  };
  const state = { status: 'pending', reviews: [], selected: new Set(), loading: false, requestId: 0, batchSummary: '' };

  const KIND_META = { task: { label: '任务', icon: '📋' }, habit: { label: '习惯', icon: '🏃' } };
  const STATUS_META = {
    pending: { label: '待审核', className: 'ui-status-warning' },
    approved: { label: '已通过', className: 'ui-status-success' },
    rejected: { label: '已拒绝', className: 'ui-status-danger' },
    cancelled: { label: '已撤销', className: '' },
  };
  const REWARD_STATUS_META = {
    pending: { label: '待审核', className: 'ui-status-warning' },
    approved: { label: '已通过（待兑现）', className: 'ui-status-success' },
    rejected: { label: '已拒绝', className: 'ui-status-danger' },
    done: { label: '已兑现', className: 'ui-status-success' },
    cancelled: { label: '已取消', className: '' },
  };
  // 任务与习惯来自两张表，id 各自自增会撞号；勾选状态必须用「类型:id」复合键
  const selectKey = (r) => `${r.kind}:${r.id}`;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTime = (t) => {
    if (!t) return '';
    const d = new Date(t);
    return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  async function loadReviews() {
    const requestId = ++state.requestId;
    state.loading = true;
    state.selected.clear();
    state.batchSummary = '';
    el.list.setAttribute('aria-busy', 'true');
    // 首屏原本是整屏空白，家长不知道是在加载还是没有待审核
    ui.showLoadingState(el.list, '正在加载审核记录…');
    updateToolbar();
    try {
      let pending = 0;
      if (state.status === 'reward') {
        const res = await api.get('/rewards/redemptions');
        const all = res?.data || res || [];
        state.reviews = all;
        pending = all.filter((r) => r.status === 'pending').length;
      } else {
        const res = await api.get('/reviews', { status: state.status });
        state.reviews = res?.reviews || res?.data?.reviews || [];
        pending = res?.pending ?? (res?.data?.pending ?? 0);
      }
      if (requestId !== state.requestId) return;
      el.count.textContent = `待审核 ${pending}`;
      render();
    } catch (e) {
      if (requestId !== state.requestId) return;
      el.list.innerHTML = '';
      ui.showError(el.list, e.message || '审核记录加载失败', loadReviews);
    } finally {
      if (requestId === state.requestId) {
        state.loading = false;
        el.list.setAttribute('aria-busy', 'false');
        updateToolbar();
      }
    }
  }

  function render() {
    if (!state.reviews.length) {
      const messages = {
        pending: '没有待审核的记录，孩子完成任务后会出现在这里',
        approved: '暂无已通过的记录',
        rejected: '暂无已拒绝的记录',
        cancelled: '暂无已撤销的记录',
        reward: '暂无兑换记录',
      };
      ui.showEmpty(el.list, messages[state.status] || '暂无记录');
      updateToolbar();
      return;
    }
    el.list.innerHTML = state.status === 'reward'
      ? state.reviews.map(renderReward).join('')
      : state.reviews.map(renderReview).join('');
    updateToolbar();
  }

  function renderReview(r) {
    const kind = KIND_META[r.kind] || KIND_META.task;
    const st = STATUS_META[r.status] || STATUS_META.pending;
    const isPending = r.status === 'pending';
    const checked = state.selected.has(selectKey(r));
    let actions = '';
    if (isPending) {
      actions = `<button class="btn-primary" type="button" data-act="approve" data-kind="${esc(r.kind)}" data-id="${esc(r.id)}">通过</button>
        <button class="btn-danger" type="button" data-act="reject" data-kind="${esc(r.kind)}" data-id="${esc(r.id)}">拒绝</button>`;
    } else if (r.status === 'approved') {
      actions = '<button class="btn-danger" type="button" data-act="revert" data-kind="' + esc(r.kind) + '" data-id="' + esc(r.id) + '">撤销审核</button>';
    }
    const handler = r.reviewer_name || r.handled_by_name || r.handled_by || '';
    const handledAt = r.reviewed_at || r.handled_at || '';
    const history = r.status === 'cancelled'
      ? `儿童撤销${r.updated_at || r.created_at ? ` · ${fmtTime(r.updated_at || r.created_at)}` : ''}`
      : `${handler ? `${esc(handler)} 审核` : '历史记录'}${handledAt ? ` · ${fmtTime(handledAt)}` : ''}`;
    return `
      <article class="card review-card${isPending ? ' is-pending' : ''}">
        <div class="review-card-main">
          ${isPending ? `<label class="review-select"><input class="review-check" type="checkbox" data-select-id="${esc(selectKey(r))}" aria-label="选择 ${esc(r.name || kind.label)}" ${checked ? 'checked' : ''}></label>` : ''}
          <span class="review-icon" aria-hidden="true">${kind.icon}</span>
          <div class="review-content">
            <h2 class="review-name">${esc(r.name)}</h2>
            <p class="review-meta">${esc(r.child_name || '孩子')} · ${kind.label} · ${fmtTime(r.created_at)} 提交</p>
            ${!isPending ? `<p class="review-meta">${history}</p>` : ''}
          </div>
        </div>
        <div class="review-summary">
          <span class="review-points">+${r.points || r.points_earned || 0} 分</span>
          <span class="ui-status ${st.className}">${st.label}</span>
        </div>
        ${actions ? `<div class="review-actions">${actions}</div>` : ''}
      </article>`;
  }

  function renderReward(rd) {
    const st = REWARD_STATUS_META[rd.status] || REWARD_STATUS_META.pending;
    let actions = '';
    if (rd.status === 'pending') {
      actions = `<button class="btn-primary" type="button" data-act="approve" data-kind="reward" data-id="${esc(rd.id)}">通过</button>
        <button class="btn-danger" type="button" data-act="reject" data-kind="reward" data-id="${esc(rd.id)}">拒绝</button>`;
    } else if (rd.status === 'approved') {
      actions = `<button class="btn-primary" type="button" data-act="done" data-kind="reward" data-id="${esc(rd.id)}">标记兑现</button>`;
    }
    return `
      <article class="card review-card${rd.status === 'pending' ? ' is-pending' : ''}">
        <div class="review-card-main">
          <span class="review-icon" aria-hidden="true">${esc(rd.reward_icon || '🎁')}</span>
          <div class="review-content">
            <h2 class="review-name">${esc(rd.reward_title || '奖励')}</h2>
            <p class="review-meta">${esc(rd.child_nickname || '孩子')} · ${fmtTime(rd.redeemed_at)} 提交兑换</p>
            ${rd.reviewer_name || rd.handled_by_name ? `<p class="review-meta">处理人：${esc(rd.reviewer_name || rd.handled_by_name)}${rd.reviewed_at || rd.handled_at ? ` · ${fmtTime(rd.reviewed_at || rd.handled_at)}` : ''}</p>` : ''}
          </div>
        </div>
        <div class="review-summary">
          <span class="review-points">-${rd.points_spent || 0} 分</span>
          <span class="ui-status ${st.className}">${st.label}</span>
        </div>
        ${actions ? `<div class="review-actions">${actions}</div>` : ''}
      </article>`;
  }

  function updateToolbar() {
    const visible = state.status === 'pending' && state.reviews.length > 0;
    el.toolbar.hidden = !visible;
    const selectable = state.reviews.filter((r) => r.status === 'pending');
    const keys = new Set(selectable.map(selectKey));
    [...state.selected].forEach((key) => { if (!keys.has(key)) state.selected.delete(key); });
    const selectedCount = state.selected.size;
    const total = selectable.length;
    el.selectAll.checked = total > 0 && selectedCount === total;
    el.selectAll.indeterminate = selectedCount > 0 && selectedCount < total;
    el.selectAll.disabled = state.loading;
    el.batchApprove.disabled = state.loading || selectedCount === 0;
    el.batchReject.disabled = state.loading || selectedCount === 0;
    el.batchStatus.textContent = state.loading ? '正在加载…' : (state.batchSummary || `已选择 ${selectedCount}/${total} 条`);
  }

  async function act(kind, id, action) {
    const btn = document.querySelector(`[data-act="${action}"][data-kind="${kind}"][data-id="${id}"]`);
    if (btn) btn.disabled = true;
    try {
      if (kind === 'reward') {
        if (action === 'approve' || action === 'reject') await api.post(`/rewards/redemptions/${id}/${action}`);
        else await api.put(`/rewards/redemptions/${id}`, { status: 'done' });
      } else {
        await api.post(`/reviews/${kind}/${id}/${action}`);
      }
      const msg = action === 'approve' ? '审核通过成功' : action === 'reject' ? '已拒绝' : action === 'done' ? '已标记兑现' : '已撤销审核';
      ui.showToast(msg, 'success');
      await loadReviews();
    } catch (e) {
      if (btn) btn.disabled = false;
      ui.showToast(e.message || '操作失败', 'error');
    }
  }

  function confirmAction(kind, id, action, name) {
    if (action === 'approve' || action === 'done') return act(kind, id, action);
    const isReject = action === 'reject';
    ui.showModal({
      title: isReject ? '确认拒绝' : '确认撤销审核',
      content: `<p>${isReject ? `确认拒绝「${esc(name || '该记录')}」？` : '撤销后记录将回到待审核状态，已发放积分会扣回。'}</p>`,
      confirmText: isReject ? '确认拒绝' : '确认撤销',
      danger: true,
      onConfirm: () => act(kind, id, action),
    });
  }

  async function batchAction(action) {
    const selected = state.reviews.filter((r) => state.selected.has(selectKey(r)));
    if (!selected.length) return;
    const isReject = action === 'reject';
    const run = async () => {
      el.batchApprove.disabled = true;
      el.batchReject.disabled = true;
      el.selectAll.disabled = true;
      let success = 0;
      const failures = [];
      for (let i = 0; i < selected.length; i += 1) {
        const item = selected[i];
        el.batchStatus.textContent = `正在${isReject ? '拒绝' : '通过'} ${i + 1}/${selected.length}…`;
        try {
          await api.post(`/reviews/${item.kind}/${item.id}/${action}`);
          success += 1;
        } catch (e) {
          failures.push(`${item.name || '未命名记录'}：${e.message || '操作失败'}`);
        }
      }
      const label = isReject ? '批量拒绝' : '批量通过';
      const summary = `${label}完成：成功 ${success} 条，失败 ${failures.length} 条`;
      ui.showToast(failures.length ? `${summary}，请查看失败原因` : summary, failures.length ? 'error' : 'success');
      await loadReviews();
      state.batchSummary = failures.length ? `${summary}。${failures.join('；')}` : summary;
      el.batchStatus.textContent = state.batchSummary;
    };
    if (isReject) {
      ui.showModal({
        title: '确认批量拒绝',
        content: `<p>将逐条拒绝已选择的 ${selected.length} 条任务/习惯记录，是否继续？</p>`,
        confirmText: '确认拒绝',
        danger: true,
        onConfirm: run,
      });
    } else {
      await run();
    }
  }

  el.list.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    const { act: action, kind, id } = btn.dataset;
    const item = state.reviews.find((r) => String(r.id) === id
      && (kind === 'reward' ? state.status === 'reward' : r.kind === kind));
    confirmAction(kind, parseInt(id, 10), action, item?.name || item?.reward_title);
  });
  el.list.addEventListener('change', (e) => {
    const checkbox = e.target.closest('[data-select-id]');
    if (!checkbox) return;
    if (checkbox.checked) state.selected.add(checkbox.dataset.selectId);
    else state.selected.delete(checkbox.dataset.selectId);
    state.batchSummary = '';
    updateToolbar();
  });
  el.selectAll.addEventListener('change', () => {
    state.selected = el.selectAll.checked
      ? new Set(state.reviews.filter((r) => r.status === 'pending').map(selectKey))
      : new Set();
    state.batchSummary = '';
    el.list.querySelectorAll('[data-select-id]').forEach((box) => { box.checked = el.selectAll.checked; });
    updateToolbar();
  });
  el.batchApprove.addEventListener('click', () => batchAction('approve'));
  el.batchReject.addEventListener('click', () => batchAction('reject'));
  el.tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      el.tabs.forEach((t) => t.setAttribute('aria-pressed', String(t === tab)));
      state.status = tab.dataset.status;
      state.batchSummary = '';
      loadReviews();
    });
  });

  function init() {
    if (!auth.requireAuth()) return;
    if (!auth.isParent()) { location.href = 'daily-practice.html'; return; }
    renderNav({ container: '#nav-container' });
    loadReviews();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
