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
    task: '📋', habit: '🏃', badge: '🏅', reward: '🎁', daily: '✏️', food: '🍎', shop: '🛍️', revert: '↩️', other: '⭐',
  };

  function fmtTime(t) {
    if (!t) return '';
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  async function loadLedger(childId) {
    // 原来没有加载态：请求期间列表是空的，和「真没有记录」看起来一样
    ui.showLoadingState(el.list, '正在加载积分记录…');
    try {
      const params = state.isParent && childId ? { child_id: childId } : {};
      const res = await api.get('/points/ledger', params);
      const data = res?.data || res || {};
      const entries = data.entries || [];
      el.total.textContent = data.total_points ?? 0;
      render(entries);
    } catch (e) {
      ui.showError(el.list, e.message || '积分记录加载失败', () => loadLedger(childId));
    }
  }

  function render(entries) {
    if (entries.length === 0) {
      ui.showEmpty(el.list, state.isParent ? '这个孩子还没有积分记录' : '还没有积分记录，完成学习任务就有积分啦');
      return;
    }

    // 按日期分组（YYYY-MM-DD），保持倒序
    const groups = [];
    const map = new Map();
    for (const e of entries) {
      const d = new Date(e.created_at);
      const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!map.has(dateKey)) {
        map.set(dateKey, { key: dateKey, items: [] });
        groups.push(map.get(dateKey));
      }
      map.get(dateKey).items.push(e);
    }

    const fmt = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    el.list.innerHTML = groups.map((g, gi) => {
      // 当天收支汇总
      let plus = 0, minus = 0;
      g.items.forEach((e) => { if (e.change_amount >= 0) plus += e.change_amount; else minus += Math.abs(e.change_amount); });
      const sumHtml = `<span class="plus">+${plus}</span><span aria-hidden="true">/</span><span class="minus">-${minus}</span>`;
      const itemsHtml = g.items.map((e) => {
        const icon = SOURCE_ICON[e.source_type] || SOURCE_ICON.other;
        const sourceClass = /^[a-z_]+$/.test(e.source_type || '') ? e.source_type : 'other';
        const plusFlag = e.change_amount >= 0;
        return `
          <div class="ledger-item">
            <div class="ledger-icon source-${sourceClass}" aria-hidden="true">${icon}</div>
            <div class="ledger-desc">
              <div class="t">${fmt(e.description || (plusFlag ? '获得积分' : '消耗积分'))}</div>
              <div class="tm">${fmtTime(e.created_at)} · 余额 ${e.balance_after}</div>
            </div>
            <div class="ledger-amt ${plusFlag ? 'amt-plus' : 'amt-minus'}">${plusFlag ? '+' : ''}${e.change_amount}</div>
          </div>
        `;
      }).join('');
      const collapsed = gi !== 0;
      const panelId = `ledger-${g.key}`;
      return `
        <div class="ledger-group${collapsed ? ' collapsed' : ''}" data-date="${g.key}">
          <button class="ledger-date" type="button" aria-expanded="${String(!collapsed)}" aria-controls="${panelId}">
            <span class="date-arrow" aria-hidden="true">▼</span>
            <span class="date-text">${g.key}</span>
            <span class="date-sum">${sumHtml}</span>
          </button>
          <div class="ledger-items" id="${panelId}">${itemsHtml}</div>
        </div>`;
    }).join('');
  }

  el.list.addEventListener('click', (e) => {
    const header = e.target.closest('.ledger-date');
    if (!header) return;
    const group = header.closest('.ledger-group');
    if (!group) return;
    const collapsed = group.classList.toggle('collapsed');
    header.setAttribute('aria-expanded', String(!collapsed));
  });

  async function loadChildren() {
    try {
      const res = await api.get('/auth/children');
      state.children = Array.isArray(res) ? res : (res?.children || res?.data || []);
      if (state.children.length > 1) {
        el.childSelect.hidden = false;
        // label 之前没跟着 select 隐藏，儿童端也会看到「查看孩子」，还会被读屏念出来
        const label = document.getElementById('childSelectLabel');
        if (label) label.hidden = false;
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
    // 家长看到「孩子的积分明细」，孩子看到「积分明细」（同一 URL）
    if (window.roleCopy) roleCopy.applyRoleCopy('points');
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
