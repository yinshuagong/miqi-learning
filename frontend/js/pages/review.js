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
      if (state.status === 'reward') {
        // 兑换申请：调兑换记录接口，前端按状态过滤
        const res = await api.get('/rewards/redemptions');
        const all = res?.data || res || [];
        state.reviews = all.filter((r) => r.status === state.rewardStatus || !state.rewardStatus);
        const pending = all.filter((r) => r.status === 'pending').length;
        el.count.textContent = `待审核 ${pending}`;
        render();
        return;
      }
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
        ${state.status === 'pending' ? '没有待审核的记录，孩子完成任务后会出现在这里' : state.status === 'reward' ? '暂无兑换记录' : '该状态下暂无记录'}
      </div>`;
      return;
    }
    if (state.status === 'reward') {
      renderRewards();
      return;
    }
    el.list.innerHTML = state.reviews.map((r) => {
      const kind = KIND_META[r.kind] || KIND_META.task;
      const st = STATUS_META[r.status] || STATUS_META.pending;
      const actions = r.status === 'pending'
        ? `<div style="display:flex;gap:6px;flex-shrink:0;">
             <button class="btn-mini-primary" data-act="approve" data-kind="${r.kind}" data-id="${r.id}" style="border:2px solid #4CAF50;background:#fff;color:#2E7D32;">通过</button>
             <button class="btn-mini-danger" data-act="reject" data-kind="${r.kind}" data-id="${r.id}" style="border:2px solid #E53935;background:#fff;color:#C62828;">拒绝</button>
           </div>`
        : (r.status === 'approved'
          ? `<button class="btn-mini-danger" data-act="revert" data-kind="${r.kind}" data-id="${r.id}" style="border:1.5px solid #FF9800;background:#fff;color:#E65100;white-space:nowrap;" title="撤销审核：状态回到待审核，积分扣回">↩ 撤销</button>`
          : '');
      return `
        <div class="card" style="padding:9px 12px;margin-bottom:8px;display:flex;align-items:center;gap:10px;">
          <div style="font-size:20px;flex-shrink:0;">${kind.icon}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.name)}</div>
            <div style="font-size:12px;color:#999;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${esc(r.child_name || '孩子')} · ${fmtTime(r.created_at)} 提交
            </div>
            ${r.status !== 'pending' ? `
            <div style="font-size:12px;color:#8a94a6;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${esc(r.reviewer_name || '历史记录')} 审核${r.reviewed_at ? ` · ${fmtTime(r.reviewed_at)}` : ''}
            </div>` : ''}
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div style="font-weight:700;color:#FF8A65;font-size:14px;white-space:nowrap;">+${r.points || r.points_earned || 0}分</div>
            <span style="display:inline-block;margin-top:2px;padding:1px 8px;border-radius:10px;font-size:11px;background:${st.bg};color:${st.color};">${st.label}</span>
          </div>
          ${actions}
        </div>
      `;
    }).join('');
  }

  /** 渲染兑换申请列表（奖励兑换审核） */
  function renderRewards() {
    const REWARD_STATUS_META = {
      pending: { label: '⏳ 待审核', color: '#8a6d3b', bg: '#FFF3CD' },
      approved: { label: '✅ 已通过(待兑现)', color: '#1e7e34', bg: '#E8F8E8' },
      rejected: { label: '❌ 已拒绝', color: '#c62828', bg: '#FDECEA' },
      done: { label: '✅ 已兑现', color: '#1e7e34', bg: '#E8F8E8' },
      cancelled: { label: '❌ 已取消', color: '#999', bg: '#F5F5F5' },
    };
    el.list.innerHTML = state.reviews.map((rd) => {
      const st = REWARD_STATUS_META[rd.status] || REWARD_STATUS_META.pending;
      let actions = '';
      if (rd.status === 'pending') {
        actions = `<div style="display:flex;gap:6px;flex-shrink:0;">
          <button class="btn-mini-primary" data-act="approve" data-kind="reward" data-id="${rd.id}" style="border:2px solid #4CAF50;background:#fff;color:#2E7D32;">通过</button>
          <button class="btn-mini-danger" data-act="reject" data-kind="reward" data-id="${rd.id}" style="border:2px solid #E53935;background:#fff;color:#C62828;">拒绝</button>
        </div>`;
      } else if (rd.status === 'approved') {
        actions = `<button class="btn-mini-success" data-act="done" data-kind="reward" data-id="${rd.id}">兑现</button>`;
      }
      return `
        <div class="card" style="padding:9px 12px;margin-bottom:8px;display:flex;align-items:center;gap:10px;">
          <div style="font-size:20px;flex-shrink:0;">${rd.reward_icon || '🎁'}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(rd.reward_title || '奖励')}</div>
            <div style="font-size:12px;color:#999;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${esc(rd.child_nickname || '孩子')} · ${fmtTime(rd.redeemed_at)} 提交兑换
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div style="font-weight:700;color:#FF8A65;font-size:14px;white-space:nowrap;">-${rd.points_spent || 0}分</div>
            <span style="display:inline-block;margin-top:2px;padding:1px 8px;border-radius:10px;font-size:11px;background:${st.bg};color:${st.color};">${st.label}</span>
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
      if (kind === 'reward') {
        // 兑换审核：通过/拒绝 → POST；兑现 → PUT
        if (action === 'approve' || action === 'reject') {
          await api.post(`/rewards/redemptions/${id}/${action}`);
        } else {
          await api.put(`/rewards/redemptions/${id}`, { status: 'done' });
        }
        const msg = action === 'approve' ? '已通过，积分已扣除，孩子将收到通知'
          : action === 'reject' ? '已拒绝，孩子将收到通知'
          : '已标记兑现';
        showToast(msg, 'success');
      } else {
        await api.post(`/reviews/${kind}/${id}/${action}`);
        const msg = action === 'approve' ? '已通过，积分已发放'
          : action === 'reject' ? '已拒绝'
          : '已撤销审核，积分已扣回，孩子将收到通知';
        showToast(msg, 'success');
      }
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
