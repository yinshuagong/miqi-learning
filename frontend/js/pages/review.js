// 审核中心 - 家长审核孩子的任务完成/习惯打卡
(() => {
  const el = {
    list: document.getElementById('reviewList'),
    count: document.getElementById('pendingCount'),
    tabs: document.querySelectorAll('#reviewTabs .category-tab'),
  };
  const state = { status: 'pending', reviews: [] };

  const KIND_META = {
    task: { label: '任务', icon: '📋' },
    habit: { label: '习惯', icon: '🏃' },
  };
  const STATUS_META = {
    pending: { label: '待审核', color: '#8a6d3b', bg: '#FFF3CD' },
    approved: { label: '已通过', color: '#1e7e34', bg: '#E8F8E8' },
    rejected: { label: '已拒绝', color: '#c62828', bg: '#FDECEA' },
  };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function fmtTime(t) {
    if (!t) return '';
    const d = new Date(t);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  async function loadReviews() {
    try {
      const res = await api.get('/reviews', { status: state.status });
      state.reviews = res?.reviews || res?.data?.reviews || [];
      const pending = res?.pending ?? (res?.data?.pending ?? 0);
      el.count.textContent = `待审核 ${pending}`;
      render();
    } catch (e) {
      el.list.innerHTML = `<p style="text-align:center;color:#c62828;padding:40px;">${esc(e.message || '加载失败')}</p>`;
    }
  }

  function render() {
    if (state.reviews.length === 0) {
      el.list.innerHTML = `<div style="text-align:center;color:#999;padding:60px 0;">
        <div style="font-size:48px;margin-bottom:12px;">📭</div>
        ${state.status === 'pending' ? '没有待审核的记录，孩子完成任务后会出现在这里' : '该状态下暂无记录'}
      </div>`;
      return;
    }
    el.list.innerHTML = state.reviews.map((r) => {
      const kind = KIND_META[r.kind] || KIND_META.task;
      const st = STATUS_META[r.status] || STATUS_META.pending;
      const actions = r.status === 'pending'
        ? `<div style="display:flex;gap:8px;">
             <button class="btn-mini-primary" data-act="approve" data-kind="${r.kind}" data-id="${r.id}">✅ 通过</button>
             <button class="btn-mini-danger" data-act="reject" data-kind="${r.kind}" data-id="${r.id}">❌ 拒绝</button>
           </div>`
        : '';
      return `
        <div class="card" style="padding:14px 16px;margin-bottom:12px;display:flex;align-items:center;gap:12px;">
          <div style="font-size:26px;">${kind.icon}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-weight:600;">${esc(r.name)}</div>
            <div style="font-size:12px;color:#999;margin-top:2px;">
              ${esc(r.child_name || '孩子')} · ${r.kind === 'task' ? esc(r.completed_date || '') : esc(r.checkin_date || '')} · ${fmtTime(r.created_at)}
            </div>
          </div>
          <div style="text-align:right;">
            <div style="font-weight:700;color:#FF8A65;white-space:nowrap;">+${r.points || r.points_earned || 0} 分</div>
            <span style="display:inline-block;margin-top:4px;padding:2px 8px;border-radius:10px;font-size:12px;background:${st.bg};color:${st.color};">${st.label}</span>
          </div>
          ${actions}
        </div>
      `;
    }).join('');
  }

  async function act(kind, id, action) {
    try {
      const btn = document.querySelector(`[data-act="${action}"][data-kind="${kind}"][data-id="${id}"]`);
      if (btn) btn.disabled = true;
      await api.post(`/reviews/${kind}/${id}/${action}`);
      showToast(action === 'approve' ? '已通过，积分已发放' : '已拒绝', 'success');
      loadReviews();
    } catch (e) {
      showToast(e.message || '操作失败', 'error');
    }
  }

  el.list.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const { act: action, kind, id } = btn.dataset;
    act(kind, parseInt(id, 10), action);
  });

  el.tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      el.tabs.forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      state.status = tab.dataset.status;
      loadReviews();
    });
  });

  function init() {
    if (!auth.requireAuth()) return;
    if (!auth.isParent()) {
      location.href = 'daily-practice.html';
      return;
    }
    renderNav({ container: '#nav-container' });
    loadReviews();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
