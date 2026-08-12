// 积分明细 - 儿童看自己，家长选孩子查看
(() => {
  const el = {
    list: document.getElementById('ledgerList'),
    total: document.getElementById('totalPoints'),
    childSelect: document.getElementById('childSelect'),
  };
  const state = { isParent: false, children: [], currentChild: null };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const SOURCE_ICON = {
    task: ['📋', '#E8F4FD'],
    habit: ['🏃', '#E8F8E8'],
    badge: ['🏅', '#FFF3CD'],
    reward: ['🎁', '#FDECEA'],
    daily: ['✏️', '#E8F4FD'],
    food: ['🍎', '#FFF8E1'],
    shop: ['🛍️', '#EDE7F6'],
    other: ['⭐', '#F0F0F0'],
  };

  function fmtTime(t) {
    if (!t) return '';
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  async function loadLedger(childId) {
    try {
      const params = state.isParent && childId ? { child_id: childId } : {};
      const res = await api.get('/points/ledger', params);
      const data = res?.data || res || {};
      const entries = data.entries || [];
      el.total.textContent = data.total_points ?? 0;
      render(entries);
    } catch (e) {
      el.list.innerHTML = `<p style="text-align:center;color:#c62828;padding:30px;">${esc(e.message || '加载失败')}</p>`;
    }
  }

  function render(entries) {
    if (entries.length === 0) {
      el.list.innerHTML = `<div style="text-align:center;color:#999;padding:50px 0;">
        <div style="font-size:42px;margin-bottom:10px;">📊</div>
        还没有积分记录，完成学习任务就有积分啦
      </div>`;
      return;
    }
    el.list.innerHTML = entries.map((e) => {
      const [icon, bg] = SOURCE_ICON[e.source_type] || SOURCE_ICON.other;
      const plus = e.change_amount >= 0;
      return `
        <div class="ledger-item">
          <div class="ledger-icon" style="background:${bg};">${icon}</div>
          <div class="ledger-desc">
            <div class="t">${esc(e.description || (plus ? '获得积分' : '消耗积分'))}</div>
            <div class="tm">${fmtTime(e.created_at)} · 余额 ${e.balance_after}</div>
          </div>
          <div class="ledger-amt ${plus ? 'amt-plus' : 'amt-minus'}">${plus ? '+' : ''}${e.change_amount}</div>
        </div>
      `;
    }).join('');
  }

  async function loadChildren() {
    try {
      const res = await api.get('/auth/children');
      state.children = Array.isArray(res) ? res : (res?.children || res?.data || []);
      if (state.children.length > 1) {
        el.childSelect.style.display = 'block';
        el.childSelect.innerHTML = state.children.map((c) => `<option value="${c.id}">${esc(c.nickname || c.username)}</option>`).join('');
        el.childSelect.addEventListener('change', () => loadLedger(parseInt(el.childSelect.value, 10)));
        loadLedger(state.children[0].id);
      } else {
        loadLedger(state.children[0]?.id);
      }
    } catch (e) {
      loadLedger(null);
    }
  }

  function init() {
    if (!auth.requireAuth()) return;
    state.isParent = auth.isParent();
    renderNav({ container: '#nav-container' });
    if (state.isParent) {
      loadChildren();
    } else {
      loadLedger(null);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
