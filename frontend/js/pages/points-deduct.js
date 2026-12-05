// 积分扣除页：家长直接扣除孩子积分（无需审批，可撤销，扣除后通知孩子）
(() => {
  const el = {
    parentForm: document.getElementById('parentDeductForm'),
    tip: document.getElementById('pageTip'),
    childSel: document.getElementById('ddChild'),
    pointsInput: document.getElementById('ddPoints'),
    reasonInput: document.getElementById('ddReason'),
    btn: document.getElementById('ddBtn'),
    list: document.getElementById('ddList'),
  };
  const state = { children: [], records: [] };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTime = (t) => {
    if (!t) return '';
    const d = new Date(t);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  async function loadChildren() {
    const res = await api.get('/auth/children');
    const children = Array.isArray(res) ? res : (res.list || res.data || res.children || []);
    const selectedId = el.childSel.value;
    state.children = children;
    el.childSel.innerHTML = children.map((c) =>
      `<option value="${c.id}" data-balance="${Number(c.points ?? 0)}">${esc(c.nickname || c.username || '孩子')}（当前 ${c.points ?? 0} 分）</option>`
    ).join('');
    if (children.some((c) => String(c.id) === selectedId)) el.childSel.value = selectedId;
  }

  async function deduct() {
    const childId = parseInt(el.childSel.value, 10);
    const points = Number(el.pointsInput.value);
    const reason = el.reasonInput.value.trim();
    const child = state.children.find((c) => Number(c.id) === childId);
    const currentBalance = Number(child?.points ?? NaN);
    if (!childId) return ui.showToast('请选择孩子', 'error');
    if (!Number.isInteger(points) || points <= 0 || points > 10000) return ui.showToast('请输入 1–10000 的整数积分', 'error');
    if (!Number.isFinite(currentBalance)) return ui.showToast('孩子余额加载中，请稍后重试', 'error');
    if (points > currentBalance) return ui.showToast(`余额不足：当前 ${currentBalance} 分，无法扣除 ${points} 分`, 'error');
    ui.showModal({
      title: '确认扣除积分',
      content: `<div class="deduct-confirm">
        <p>孩子：<strong>${esc(child.nickname || child.username || '孩子')}</strong></p>
        <p class="deduct-confirm-amount">扣除 ${points} 分</p>
        <div class="deduct-confirm-balance">当前余额：${currentBalance} 分<br>扣后余额：${currentBalance - points} 分</div>
        <p class="deduct-confirm-reason">${esc(reason || '家长扣除积分')}。扣除立即生效，孩子将收到通知。</p>
      </div>`,
      confirmText: '确认扣除',
      danger: true,
      onConfirm: async () => {
        el.btn.disabled = true;
        try {
          ui.showLoading('扣除中...');
          const res = await api.post('/points/deduct', { child_id: childId, points, reason: reason || '家长扣除积分' });
          const data = res?.data || res;
          ui.hideLoading();
          ui.showToast(`已扣除 ${data.points || points} 积分，当前余额 ${data.current ?? currentBalance - points}`, 'success');
          el.pointsInput.value = '';
          el.reasonInput.value = '';
          await Promise.all([loadRecords(), loadChildren()]);
        } catch (e) {
          ui.hideLoading();
          ui.showToast(e.message || '扣除失败', 'error');
        } finally {
          el.btn.disabled = false;
        }
      },
    });
  }

  async function revert(record) {
    ui.showModal({
      title: '撤销积分扣除',
      content: `<p>确认撤销对「${esc(record.child_nickname || '孩子')}」扣除的 <strong>${record.points} 分</strong> 吗？积分将立即退回。</p>`,
      confirmText: '确认撤销',
      danger: true,
      onConfirm: async () => {
        try {
          await api.post(`/points/deduct/${record.id}/revert`);
          ui.showToast('已撤销扣除，积分已退回，孩子将收到通知', 'success');
          await Promise.all([loadRecords(), loadChildren()]);
        } catch (e) {
          ui.showToast(e.message || '撤销失败', 'error');
        }
      },
    });
  }

  async function loadRecords() {
    try {
      const res = await api.get('/points/deduct-records');
      const records = res?.records || res?.data?.records || [];
      state.records = records;
      const isParent = auth.getUser()?.role === 'parent';
      if (!records.length) {
        ui.showEmpty(el.list, '暂无扣除记录');
        return;
      }
      el.list.innerHTML = records.map((r) => {
        const reverted = r.status === 'reverted';
        return `
          <div class="deduct-record">
            <span class="deduct-icon" aria-hidden="true">${reverted ? '↩️' : '➖'}</span>
            <div class="deduct-desc">
              <div class="deduct-reason">${reverted ? '已撤销：' : ''}${esc(r.reason || '积分扣除')}${isParent ? ` · ${esc(r.child_nickname || '')}` : ''}</div>
              <div class="deduct-time">${fmtTime(r.created_at)}</div>
            </div>
            <div class="deduct-amount ${reverted ? 'plus' : 'minus'}">
              <div>${reverted ? '+' : '-'}${r.points}分</div>
              <span class="deduct-status${reverted ? ' reverted' : ''}">${reverted ? '已撤销' : '已扣除'}</span>
            </div>
            ${!reverted && isParent ? `<button class="btn-danger" type="button" data-revert="${r.id}">撤销</button>` : ''}
          </div>`;
      }).join('');
    } catch (e) {
      ui.showError(el.list, e.message || '扣除记录加载失败', loadRecords);
    }
  }

  function init() {
    if (!auth.requireAuth()) return;
    renderNav({ container: '#nav-container' });
    const user = auth.getUser();
    if (user && user.role === 'parent') {
      el.parentForm.hidden = false;
      el.tip.textContent = '家长可直接扣除孩子积分（无需审批），扣除后孩子会收到通知；可随时撤销退回。';
      loadChildren().catch((e) => ui.showToast(e.message || '孩子列表加载失败', 'error'));
    } else {
      el.tip.textContent = '这里显示家长扣除你积分的历史记录';
    }
    if (el.btn) el.btn.addEventListener('click', deduct);
    el.list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-revert]');
      if (!btn) return;
      const record = state.records.find((item) => Number(item.id) === Number(btn.dataset.revert));
      if (record) revert(record);
    });
    loadRecords();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
