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
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTime = (t) => {
    if (!t) return '';
    const d = new Date(t);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  async function loadChildren() {
    const res = await api.get('/auth/children');
    const children = Array.isArray(res) ? res : (res.list || res.data || res.children || []);
    el.childSel.innerHTML = children.map((c) =>
      `<option value="${c.id}">${esc(c.nickname || c.username || '孩子')}（当前 ${c.points ?? '?'} 分）</option>`
    ).join('');
  }

  async function deduct() {
    const childId = parseInt(el.childSel.value, 10);
    const points = parseInt(el.pointsInput.value, 10);
    const reason = el.reasonInput.value.trim();
    if (!childId) return showToast('请选择孩子', 'error');
    if (!points || points <= 0) return showToast('请输入正确的扣除积分', 'error');
    const confirmed = await new Promise((resolve) => {
      showModal({
        title: '确认扣除',
        content: `<p style="text-align:center;font-size:16px;">确定扣除 <strong style="color:#E53935;">${points} 积分</strong> 吗？</p>
                  <p style="text-align:center;color:#888;margin-top:8px;">${reason ? esc(reason) : '扣除立即生效，孩子将收到通知'}</p>`,
        confirmText: '确认扣除',
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
    if (!confirmed) return;
    try {
      showLoading('扣除中...');
      const res = await api.post('/points/deduct', { child_id: childId, points, reason: reason || '家长扣除积分' });
      hideLoading();
      showToast(`已扣除 ${res.points || points} 积分，孩子已收到通知`, 'success');
      el.pointsInput.value = '';
      el.reasonInput.value = '';
      loadRecords();
      loadChildren();
    } catch (e) {
      hideLoading();
      showToast(e.message || '扣除失败', 'error');
    }
  }

  async function revert(id) {
    try {
      await api.post(`/points/deduct/${id}/revert`);
      showToast('已撤销扣除，积分已退回，孩子将收到通知', 'success');
      loadRecords();
    } catch (e) {
      showToast(e.message || '撤销失败', 'error');
    }
  }

  async function loadRecords() {
    try {
      const res = await api.get('/points/deduct-records');
      const records = res?.records || res?.data?.records || [];
      const isParent = auth.getUser()?.role === 'parent';
      if (!records.length) {
        el.list.innerHTML = '<div style="text-align:center;color:#999;padding:30px 0;">暂无扣除记录</div>';
        return;
      }
      el.list.innerHTML = records.map((r) => {
        const reverted = r.status === 'reverted';
        return `
          <div class="deduct-record">
            <span style="font-size:18px;flex-shrink:0;">${reverted ? '↩️' : '➖'}</span>
            <div style="flex:1;min-width:0;">
              <div style="font-size:13px;color:#333;word-break:break-all;">${reverted ? '已撤销：' : ''}${esc(r.reason || '积分扣除')}${isParent ? ` · ${esc(r.child_nickname || '')}` : ''}</div>
              <div style="font-size:11px;color:#999;margin-top:2px;">${fmtTime(r.created_at)}</div>
            </div>
            <div style="text-align:right;flex-shrink:0;">
              <div style="font-weight:800;color:${reverted ? '#2E7D32' : '#E53935'};font-size:15px;white-space:nowrap;">${reverted ? '+' : '-'}${r.points}分</div>
              <span style="display:inline-block;margin-top:2px;padding:1px 8px;border-radius:10px;font-size:11px;background:${reverted ? '#E8F7EE' : '#FDECEA'};color:${reverted ? '#1e7e34' : '#c62828'};">${reverted ? '已撤销' : '已扣除'}</span>
            </div>
            ${!reverted && isParent ? `<button class="btn-mini-danger" data-revert="${r.id}" style="background:#fff;border:1.5px solid #FF9800;color:#E65100;white-space:nowrap;">↩ 撤销</button>` : ''}
          </div>`;
      }).join('');
      el.list.querySelectorAll('[data-revert]').forEach((b) => b.addEventListener('click', () => revert(parseInt(b.dataset.revert, 10))));
    } catch (e) {
      el.list.innerHTML = `<div style="text-align:center;color:#c62828;padding:30px 0;">${esc(e.message || '加载失败')}</div>`;
    }
  }

  function init() {
    if (!auth.requireAuth()) return;
    renderNav();
    const user = auth.getUser();
    if (user && user.role === 'parent') {
      el.parentForm.style.display = 'block';
      el.tip.textContent = '家长可直接扣除孩子积分（无需审批），扣除后孩子会收到通知；可随时撤销退回。';
      loadChildren();
    } else {
      el.tip.textContent = '这里显示家长扣除你积分的历史记录';
    }
    if (el.btn) el.btn.addEventListener('click', deduct);
    loadRecords();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
