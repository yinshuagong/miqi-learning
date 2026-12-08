/**
 * 九尾狐宠物页 pet.js
 * 米奇学习大闯关
 *
 * 功能：
 * - 加载宠物状态，用 pet-sprite.js 渲染九尾狐（根据心情 state 不同动画）
 * - 喂食：选择食物→确认→调用 feed→更新状态
 * - 互动：调用 interact→播放动画→更新状态
 * - 商城：加载商品列表→购买→装备
 * - 装扮栏：已拥有的装扮，点击装备/卸下
 * - 积分余额显示、等级解锁提示、今日互动次数
 */


(function () {
  'use strict';

  // ---------- 全局状态 ----------
  /** 宠物状态数据 */
  let petData = null;
  /** 商品列表 */
  let shopItems = [];
  /** 已拥有的装扮（用于装扮栏） */
  let ownedItems = [];
  let deductChildren = [];
  let deductRecords = [];

  /** 商品类型对应的图标（按 pet_items.id 映射，后端无 icon 字段） */
  const ITEM_ICONS = {
    1: '🍎', 2: '🍄', 3: '🍰', 4: '🍬',
    5: '💧', 6: '🟣', 7: '🌟', 8: '🌈',
    9: '🎀', 10: '🎩', 11: '🧣', 12: '👑',
  };

  /** 心情值 → sprite state 映射 */
  function moodToState(mood, hunger) {
    if (hunger < 30) return 'sleeping';   // 饿了犯困
    if (mood >= 70) return 'happy';       // 心情好
    if (mood < 30) return 'sleeping';     // 心情低落
    return 'idle';
  }

  // ---------- DOM ----------
  const $ = (sel) => document.querySelector(sel);

  // ---------- 初始化 ----------
  document.addEventListener('DOMContentLoaded', init);

  function init() {
    if (!auth.requireAuth()) return;
    renderNav();
    // 家长看到「积分兑换」，孩子看到「我的宠物」（同一 URL）
    if (window.roleCopy) roleCopy.applyRoleCopy('pet');
    bindEvents();
    if (auth.isParent()) {
      // 家长模式：宠物喂养/商城为儿童功能，隐藏左侧操作区并直接进入"积分兑换"管理
      const container = document.querySelector('.pet-container');
      container.classList.add('parent-mode');
      document.getElementById('petParentHeader').hidden = false;
      const stage = document.querySelector('.pet-stage');
      if (stage) stage.hidden = true;
      // 家长 tab 顺序：积分兑换、积分扣除、商城、装扮栏（兑换优先，管理常用项在前）
      const tabsWrap = document.querySelector('.pet-tabs');
      if (tabsWrap) {
        tabsWrap.querySelectorAll('[data-tab="shop"], [data-tab="wardrobe"]').forEach((tab) => { tab.hidden = true; });
        const order = ['rewards', 'deduct'];
        order.forEach((name) => {
          const t = tabsWrap.querySelector(`.tab[data-tab="${name}"]`);
          if (t) tabsWrap.appendChild(t);
        });
      }
      switchTab('rewards');
      return;
    }
    loadPet();
    loadShop();
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    $('#btnFeed').addEventListener('click', showFeedModal);
    $('#btnInteract').addEventListener('click', doInteract);

    // 我的绑定码
    const btnBindCode = document.getElementById('btnMyBindCode');
    if (btnBindCode) btnBindCode.addEventListener('click', showMyBindCodeModal);

    // 标签切换
    document.querySelectorAll('.pet-tabs .tab').forEach((tab) => {
      tab.addEventListener('click', () => switchTab(tab.dataset.tab));
      tab.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const tabs = [...document.querySelectorAll('.pet-tabs .tab')];
        const index = tabs.indexOf(tab);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        switchTab(tabs[next].dataset.tab);
        tabs[next].focus();
      });
    });
  }

  // ---------- 我的绑定码弹窗（孩子端） ----------
  async function showMyBindCodeModal() {
    try {
      const res = await api.get('/auth/my-bind-code');
      const code = (res && res.bind_code) || '';
      const formHtml = `
        <div style="text-align:center;padding:8px 0;">
          <div style="font-size:13px;color:#666;margin-bottom:8px;">告诉爸爸妈妈这个绑定码，他们就能绑定你的账号啦</div>
          <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#1565C0;background:#E3F2FD;border-radius:12px;padding:12px 16px;font-family:monospace;display:inline-block;">${escapeHtml(code || '——')}</div>
        </div>`;
      if (window.ui && ui.showModal) {
        ui.showModal({
          title: '🔑 我的绑定码',
          content: formHtml,
          confirmText: '重新生成',
          cancelText: '关闭',
          onConfirm: async () => {
            try {
              const res2 = await api.post('/auth/my-bind-code/reset');
              const newCode = (res2 && res2.bind_code) || '';
              if (window.ui && ui.showToast) ui.showToast('绑定码已重新生成', 'success');
              showMyBindCodeModal();
            } catch (e) {
              if (window.ui && ui.showToast) ui.showToast('生成失败: ' + (e.message || ''), 'error');
            }
          },
        });
      }
    } catch (e) {
      if (window.ui && ui.showToast) ui.showToast('加载绑定码失败: ' + (e.message || ''), 'error');
    }
  }

  function switchTab(name) {
    document.querySelectorAll('.pet-tabs .tab').forEach((t) => {
      const selected = t.dataset.tab === name;
      t.classList.toggle('active', selected);
      t.setAttribute('aria-selected', String(selected));
      t.tabIndex = selected ? 0 : -1;
    });
    $('#panelShop').classList.toggle('hidden', name !== 'shop');
    $('#panelWardrobe').classList.toggle('hidden', name !== 'wardrobe');
    $('#panelRewards').classList.toggle('hidden', name !== 'rewards');
    $('#panelDeduct').classList.toggle('hidden', name !== 'deduct');
    if (name === 'wardrobe') renderWardrobe();
    if (name === 'rewards') loadRewards();
    if (name === 'deduct') loadDeductRecords();
  }

  /** 加载积分扣除记录（家长：表单+记录+撤销；儿童：只读记录） */
  async function loadDeductRecords() {
    const panelEl = $('#deductPanel');
    const user = auth.getUser();
    const isParent = user && user.role === 'parent';
    try {
      panelEl.innerHTML = ''; // 清空旧记录（表单在 panelEl 外，不受影响）
      if (isParent) {
        // 家长：显示静态表单并填充孩子下拉
        // 注意：这里曾用 console.warn 静默吞掉异常，导致「积分扣除表单不可用」长期无人发现。
        // 表单渲染失败必须让用户看见，否则点了没反应是最难排查的故障。
        try {
          await renderDeductForm();
        } catch (e) {
          console.error('[pet] 扣积分表单渲染失败', e);
          if (window.ui && ui.showToast) ui.showToast('积分扣除表单加载失败，请刷新重试', 'error');
        }
        panelEl.insertAdjacentHTML('beforeend', '<h3 class="deduct-list-title">📋 扣除记录</h3>');
      } else {
        panelEl.innerHTML = '<p class="field-hint">这里显示家长扣除你积分的记录</p>';
      }
      const listWrap = document.createElement('div');
      listWrap.id = 'deductList';
      panelEl.appendChild(listWrap);
      const res = await api.get('/points/deduct-records');
      const records = res?.records || res?.data?.records || [];
      deductRecords = records;
      if (!records.length) {
        listWrap.innerHTML = '<div class="empty-tip">暂无扣除记录</div>';
        return;
      }
      listWrap.innerHTML = records.map((r) => {
        const reverted = r.status === 'reverted';
        return `
          <div class="deduct-record">
            <span class="deduct-icon" aria-hidden="true">${reverted ? '↩️' : '➖'}</span>
            <div class="deduct-desc">
              <div class="deduct-reason">${reverted ? '已撤销：' : ''}${escapeHtml(r.reason || '积分扣除')}${isParent ? ` · ${escapeHtml(r.child_nickname || '')}` : ''}</div>
              <div class="deduct-time">${new Date(r.created_at).toLocaleString('zh-CN')}</div>
            </div>
            <div class="deduct-amount ${reverted ? 'plus' : 'minus'}">
              <div>${reverted ? '+' : '-'}${r.points}分</div>
              <span class="deduct-status${reverted ? ' reverted' : ''}">${reverted ? '已撤销' : '已扣除'}</span>
            </div>
            ${!reverted && isParent ? `<button class="btn-mini-danger" type="button" data-revert="${r.id}">↩ 撤销</button>` : ''}
          </div>`;
      }).join('');
      listWrap.querySelectorAll('[data-revert]').forEach((b) => b.addEventListener('click', () => revertDeduction(parseInt(b.dataset.revert, 10))));
    } catch (e) {
      ui.showError(panelEl, e.message || '加载失败', loadDeductRecords);
    }
  }

  /** 家长：填充静态扣积分表单（孩子下拉选项），不动态创建 input（WebView IME 兼容） */
  async function renderDeductForm() {
    const user = auth.getUser();
    if (!user || user.role !== 'parent') return;
    const wrap = document.getElementById('ddFormWrap');
    if (!wrap) return;
    wrap.hidden = false;
    // 必须在重建 options 之前取旧值，否则「保留原选中项」永远失效
    const sel = document.getElementById('ddChildSel');
    const selectedId = sel ? sel.value : '';
    const res = await api.get('/auth/children');
    const children = Array.isArray(res) ? res : (res.list || res.data || res.children || []);
    deductChildren = children;
    if (sel) {
      sel.innerHTML = children.map((c) => `<option value="${c.id}" data-balance="${Number(c.points ?? 0)}">${escapeHtml(c.nickname || c.username || '孩子')}（${c.points ?? 0}分）</option>`).join('');
      if (selectedId && children.some((c) => String(c.id) === selectedId)) sel.value = selectedId;
    }
    const btn = document.getElementById('ddDeductBtn');
    if (btn && !btn.dataset.bound) {
      btn.dataset.bound = '1';
      btn.addEventListener('click', doDeduct);
    }
  }

  /** 家长：执行扣除 */
  async function doDeduct() {
    const childId = parseInt(document.getElementById('ddChildSel').value, 10);
    const points = Number(document.getElementById('ddPointsInput').value);
    const reason = document.getElementById('ddReasonInput').value.trim();
    const child = deductChildren.find((c) => Number(c.id) === childId);
    const currentBalance = Number(child?.points ?? NaN);
    if (!childId) return showToast('请选择孩子', 'error');
    if (!Number.isInteger(points) || points <= 0 || points > 10000) return showToast('请输入 1–10000 的整数积分', 'error');
    if (!Number.isFinite(currentBalance)) return showToast('孩子余额加载中，请稍后重试', 'error');
    if (points > currentBalance) return showToast(`余额不足：当前 ${currentBalance} 分，无法扣除 ${points} 分`, 'error');
    showModal({
      title: '确认扣除积分',
      content: `<p>孩子：<strong>${escapeHtml(child.nickname || child.username || '孩子')}</strong></p>
        <p>扣除 <strong>${points} 分</strong></p>
        <p>当前余额：${currentBalance} 分<br>扣后余额：${currentBalance - points} 分</p>
        <p>${escapeHtml(reason || '家长扣除积分')}。扣除立即生效，孩子将收到通知。</p>`,
      confirmText: '确认扣除',
      danger: true,
      onConfirm: async () => {
        try {
          showLoading('扣除中...');
          const res = await api.post('/points/deduct', { child_id: childId, points, reason: reason || '家长扣除积分' });
          const data = res?.data || res;
          hideLoading();
          showToast(`已扣除，当前余额 ${data.current ?? currentBalance - points}`, 'success');
          document.getElementById('ddPointsInput').value = '';
          document.getElementById('ddReasonInput').value = '';
          await loadDeductRecords();
        } catch (e) {
          hideLoading();
          showToast(e.message || '扣除失败', 'error');
        }
      },
    });
  }

  /** 家长：撤销扣除 */
  async function revertDeduction(id) {
    const record = deductRecords.find((r) => Number(r.id) === Number(id));
    showModal({
      title: '撤销积分扣除',
      content: `<p>确认撤销对「${escapeHtml(record?.child_nickname || '孩子')}」扣除的 <strong>${record?.points ?? ''} 分</strong> 吗？积分将立即退回。</p>`,
      confirmText: '确认撤销',
      danger: true,
      onConfirm: async () => {
        try {
          await api.post(`/points/deduct/${id}/revert`);
          showToast('已撤销扣除，积分已退回', 'success');
          await loadDeductRecords();
        } catch (e) {
          showToast(e.message || '撤销失败', 'error');
        }
      },
    });
  }

  // ---------- 加载宠物状态 ----------
  async function loadPet() {
    try {
      showLoading('加载宠物中...');
      const res = await api.get('/pet');
      petData = res.pet || res.data || res;
      // 后端返回 { pet, items, equipped, equipped_list }
      // equipped_list 是已装备装扮对象数组（多部位可共存）：
      //   [{ effect: { accessory: 'star_hat' } }, { effect: { accessory: 'bowtie' } }]
      const equippedList = res.equipped_list && res.equipped_list.length
        ? res.equipped_list
        : (res.equipped ? [res.equipped] : []);
      // 提取所有装饰类型（皮肤走 colorScheme，不进 accessories）
      petData.equipped_accessories = equippedList
        .map((e) => (e.effect && e.effect.accessory) || null)
        .filter(Boolean);
      // 兼容旧逻辑：单装扮
      const firstEquipped = equippedList[0] || null;
      if (firstEquipped) {
        const effect = firstEquipped.effect || {};
        petData.equipped_item = effect.accessory || effect.skin || null;
      } else {
        petData.equipped_item = null;
      }
      renderPet();
    } catch (error) {
      console.error('加载宠物失败:', error);
      showError($('#petSpriteWrap').parentElement, error.message || '加载宠物失败', loadPet);
    } finally {
      hideLoading();
    }
  }

  // ---------- 渲染宠物 ----------
  function renderPet() {
    if (!petData) return;

    const level = petData.level || 1;
    const exp = petData.exp || petData.experience || 0;
    const expMax = petData.exp_max || petData.exp_to_next || (level * 100);
    const hunger = petData.hunger ?? petData.satiety ?? 100;
    const mood = petData.mood ?? petData.happiness ?? 100;
    const points = petData.points ?? (auth.getUser() ? auth.getUser().points : 0) ?? 0;
    const interactToday = petData.interact_count_today ?? petData.today_interactions ?? 0;
    const interactMax = petData.interact_max || 3;
    const name = petData.name || '小九';
    const accessory = petData.equipped_item || petData.accessory || null;
    const colorScheme = petData.color_scheme || petData.color || 'orange';

    // 名称 + 等级
    $('#petName').textContent = name;
    $('#petLevel').textContent = `Lv.${level}`;

    // 积分
    $('#pointsValue').textContent = points;

    // 互动次数
    $('#interactCount').textContent = `今日互动 ${interactToday}/${interactMax}`;

    // 经验条
    $('#expValue').textContent = `${exp}/${expMax}`;
    $('#expBar').style.width = Math.min(100, (exp / expMax) * 100) + '%';

    // 饱食度
    $('#hungerValue').textContent = hunger;
    $('#hungerBar').style.width = Math.max(0, Math.min(100, hunger)) + '%';

    // 心情
    $('#moodValue').textContent = mood;
    $('#moodBar').style.width = Math.max(0, Math.min(100, mood)) + '%';

    // 渲染九尾狐 SVG（多部位装扮叠加）
    const state = moodToState(mood, hunger);
    const spriteWrap = $('#petSpriteWrap');
    const accessories = petData.equipped_accessories || [];
    spriteWrap.innerHTML = renderPetSprite(state, {
      colorScheme: colorScheme,
      accessories: accessories,
      accessory: petData.equipped_item,
      size: 240,
    });

    // 等级解锁提示
    renderLevelHint(level);

    // 互动按钮禁用状态
    $('#btnInteract').disabled = interactToday >= interactMax;
  }

  // 等级解锁提示
  function renderLevelHint(level) {
    const hintEl = $('#levelHint');
    // 简单的解锁规则：每 5 级解锁新内容
    const unlocks = {
      3: '🔓 Lv.3 解锁：紫色皮肤',
      5: '🔓 Lv.5 解锁：帽子装扮',
      8: '🔓 Lv.8 解锁：皇冠装扮',
      10: '🔓 Lv.10 解锁：蓝色皮肤',
    };
    if (unlocks[level]) {
      hintEl.style.display = '';
      hintEl.textContent = unlocks[level];
    } else {
      // 找到下一个解锁等级
      const next = Object.keys(unlocks).find((l) => Number(l) > level);
      if (next) {
        hintEl.style.display = '';
        hintEl.textContent = `距离 Lv.${next} 解锁「${unlocks[next].split('：')[1]}」还差 ${next - level} 级`;
      } else {
        hintEl.style.display = 'none';
      }
    }
  }

  // ---------- 喂食 ----------
  async function showFeedModal() {
    // 确保商城数据已加载（食物来自后端 /pet/items）
    if (!shopItems.some((i) => i.type === 'food')) {
      await loadShop().catch(() => {});
    }
    // 从商城商品中取食物（后端返回数字 id）
    const foods = shopItems.filter((i) => i.type === 'food');
    if (!foods.length) {
      showToast('商城暂无食物商品', 'error');
      return;
    }
    const foodHtml = foods.map((f) => `
      <div class="feed-option" data-food="${f.id}" style="display:flex;align-items:center;gap:10px;padding:10px;border:1.5px solid #E0E0E0;border-radius:8px;cursor:pointer;margin-bottom:8px;transition:all .2s;">
        <span style="font-size:1.75rem;">${ITEM_ICONS[f.id] || '🍎'}</span>
        <div>
          <div style="font-weight:600;">${escapeHtml(f.name)}</div>
          <div style="font-size:0.75rem;color:var(--color-text-light);">${escapeHtml(f.description || '')} · ⭐${f.price}</div>
        </div>
      </div>
    `).join('');

    showModal({
      title: '选择食物喂食',
      content: `<div id="foodList">${foodHtml}</div>
                <p style="font-size:0.75rem;color:var(--color-text-light);text-align:center;margin-top:8px;">点击食物即可喂食</p>`,
      confirmText: '关闭',
      showCancel: false,
      onConfirm: () => {},
    });

    // 绑定食物点击
    document.querySelectorAll('.feed-option').forEach((opt) => {
      opt.addEventListener('click', () => {
        const foodId = opt.dataset.food;
        closeModal();
        doFeed(foodId);
      });
      opt.addEventListener('mouseenter', () => {
        opt.style.borderColor = 'var(--color-primary-blue)';
        opt.style.background = 'var(--color-bg-blue)';
      });
      opt.addEventListener('mouseleave', () => {
        opt.style.borderColor = '#E0E0E0';
        opt.style.background = '';
      });
    });
  }

  async function doFeed(foodId) {
    try {
      showLoading('喂食中...');
      const res = await api.post('/pet/feed', { item_id: foodId });
      hideLoading();
      // 合并返回数据
      petData = { ...petData, ...(res.pet || res.data || res) };
      // 刷新积分显示（后端返回 remaining_points）
      if (res && typeof res.remaining_points === 'number') {
        $('#pointsValue').textContent = res.remaining_points;
        auth.updateUser({ points: res.remaining_points });
      }
      renderPet();
      // 播放跳跃动画
      playPetAnimation('jumping');
      showToast(res.message || '喂食成功，宠物很开心！', 'success');
    } catch (error) {
      hideLoading();
      showToast(error.message || '喂食失败', 'error');
      console.error('喂食失败:', error);
    }
  }

  // ---------- 互动 ----------
  async function doInteract() {
    try {
      $('#btnInteract').disabled = true;
      showLoading('互动中...');
      const res = await api.post('/pet/interact', {});
      hideLoading();
      petData = { ...petData, ...(res.pet || res.data || res) };
      renderPet();
      // 播放开心动画
      playPetAnimation('happy');
      const points = res.points_earned || 0;
      showToast(res.message || `互动成功！${points ? `获得 ${points} 积分` : ''}`, 'success');
    } catch (error) {
      hideLoading();
      showToast(error.message || '互动失败', 'error');
      console.error('互动失败:', error);
      $('#btnInteract').disabled = false;
    }
  }

  /** 临时播放动画，2秒后恢复 */
  function playPetAnimation(tempState) {
    const spriteWrap = $('#petSpriteWrap');
    if (!spriteWrap || !petData) return;
    const accessories = petData.equipped_accessories || [];
    const colorScheme = petData.color_scheme || petData.color || 'orange';
    spriteWrap.innerHTML = renderPetSprite(tempState, {
      colorScheme, accessories, size: 240,
    });
    setTimeout(() => {
      const mood = petData.mood ?? petData.happiness ?? 100;
      const hunger = petData.hunger ?? petData.satiety ?? 100;
      spriteWrap.innerHTML = renderPetSprite(moodToState(mood, hunger), {
        colorScheme, accessories, size: 240,
      });
    }, 2000);
  }

  // ---------- 商城 ----------
  async function loadShop() {
    try {
      const res = await api.get('/pet/items');
      shopItems = Array.isArray(res) ? res : (res.items || res.list || res.data || []);
      ownedItems = shopItems.filter((i) => i.is_owned || i.owned);
      renderShop();
    } catch (error) {
      console.error('加载商城失败:', error);
      showEmpty('#shopGrid', '商城暂无商品');
    }
  }

  function renderShop() {
    const grid = $('#shopGrid');
    if (!shopItems.length) {
      showEmpty(grid, '商城暂无商品');
      return;
    }

    grid.innerHTML = shopItems.map((item) => {
      const icon = ITEM_ICONS[item.id] || item.icon || '🎁';
      const owned = item.is_owned || item.owned;
      const equipped = item.is_equipped || item.equipped;
      const price = item.price ?? 0;

      let btnClass = 'shop-buy-btn';
      let btnText = '';
      let btnDisabled = '';
      if (equipped) {
        btnClass += ' equipped';
        btnText = '已装备';
        btnDisabled = 'disabled';
      } else if (owned) {
        // 已拥有但未装备：可点击装备
        btnClass += ' owned';
        btnText = '装备';
      } else {
        btnText = `购买 ${price}`;
      }

      return `
        <div class="shop-card" data-id="${item.id}">
          <div class="shop-img">${icon}</div>
          <div class="shop-name">${escapeHtml(item.name || '')}</div>
          <div class="shop-desc">${escapeHtml(item.description || '')}</div>
          <div class="shop-price">⭐ ${price}</div>
          <button class="${btnClass}" data-action="${equipped ? 'equipped' : owned ? 'owned' : 'buy'}" ${btnDisabled}>${btnText}</button>
        </div>
      `;
    }).join('');

    // 绑定购买按钮
    grid.querySelectorAll('[data-action="buy"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const card = btn.closest('.shop-card');
        purchaseItem(card.dataset.id);
      });
    });

    // 绑定已拥有按钮（点击装备）
    grid.querySelectorAll('[data-action="owned"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const card = btn.closest('.shop-card');
        toggleEquip(card.dataset.id);
      });
    });
  }

  async function purchaseItem(itemId) {
    const item = shopItems.find((i) => String(i.id) === String(itemId));
    if (!item) return;

    showModal({
      title: '确认购买',
      content: `<p style="text-align:center;">确定花费 <strong style="color:var(--color-accent-orange);">${item.price} 积分</strong> 购买「${escapeHtml(item.name)}」吗？</p>`,
      confirmText: '购买',
      onConfirm: async () => {
        try {
          showLoading('购买中...');
          await api.post(`/pet/items/${itemId}/purchase`);
          hideLoading();
          showToast('购买成功！', 'success');
          // 刷新商城和宠物状态
          loadShop();
          loadPet();
        } catch (error) {
          hideLoading();
          showToast(error.message || '购买失败', 'error');
          console.error('购买失败:', error);
        }
      },
    });
  }

  // ---------- 装扮栏 ----------
  function renderWardrobe() {
    const grid = $('#wardrobeGrid');
    // 已拥有的装扮（通常是 accessory 类型）
    const owned = shopItems.filter((i) => i.is_owned || i.owned);

    if (!owned.length) {
      showEmpty(grid, '还没有装扮，去商城看看吧～');
      return;
    }

    grid.innerHTML = owned.map((item) => {
      const icon = ITEM_ICONS[item.id] || item.icon || '🎁';
      const equipped = item.is_equipped || item.equipped;
      return `
        <div class="wardrobe-card ${equipped ? 'equipped' : ''}" data-id="${item.id}">
          <div class="wardrobe-img">${icon}</div>
          <div class="wardrobe-name">${escapeHtml(item.name || '')}</div>
          <span class="wardrobe-status ${equipped ? 'equipped' : 'unequipped'}">${equipped ? '已装备' : '点击装备'}</span>
        </div>
      `;
    }).join('');

    // 点击装备/卸下
    grid.querySelectorAll('.wardrobe-card').forEach((card) => {
      card.addEventListener('click', () => toggleEquip(card.dataset.id));
    });
  }

  async function toggleEquip(itemId) {
    try {
      showLoading('更换装扮中...');
      await api.post(`/pet/items/${itemId}/equip`);
      hideLoading();
      // 刷新商城（更新 equipped 状态）和宠物状态
      await loadShop();
      await loadPet();
      showToast('装扮已更新', 'success');
      renderWardrobe();
    } catch (error) {
      hideLoading();
      showToast(error.message || '装备失败', 'error');
      console.error('装备失败:', error);
    }
  }

  // ============================================================
  // 积分兑换奖励（家长自定义）
  // ============================================================

  /** 奖励列表 */
  let rewards = [];
  /** 兑换记录列表 */
  let redemptions = [];

  /**
   * 加载奖励列表（儿童=家长的奖励，家长=自己创建的）
   */
  async function loadRewards() {
    const grid = $('#rewardGrid');
    try {
      const res = await api.get('/rewards');
      rewards = Array.isArray(res) ? res : (res.list || res.rewards || []);
      renderRewards();
      // 家长显示管理工具栏
      const isParent = auth.isParent();
      $('#rewardsToolbar').hidden = !isParent;
      $('#redemptionList').classList.add('hidden');
      if (isParent) {
        $('#btnAddReward').onclick = showAddRewardModal;
        $('#btnViewRedemptions').onclick = toggleRedemptions;
      }
    } catch (error) {
      console.error('加载奖励失败:', error);
      grid.innerHTML = `<div class="empty-tip">${escapeHtml(error.message || '加载奖励失败')}</div>`;
    }
  }

  /**
   * 渲染奖励卡片
   */
  function renderRewards() {
    const grid = $('#rewardGrid');
    if (!rewards.length) {
      grid.innerHTML = '<div class="empty-tip">还没有积分兑换奖励～家长可以在「宠物页→积分兑换」添加</div>';
      return;
    }
    const isParent = auth.isParent();
    grid.innerHTML = rewards.map((r) => `
      <div class="reward-card" data-id="${r.id}">
        <div class="reward-icon">${r.icon || '🎁'}</div>
        <div class="reward-title">${escapeHtml(r.title)}</div>
        <div class="reward-desc">${r.description ? escapeHtml(r.description) : ''}</div>
        <div class="reward-points">⭐ ${r.points} 积分</div>
        ${isParent
          ? `<div class="reward-actions">
              <button class="btn-mini-primary" data-action="edit" data-id="${r.id}">编辑</button>
              <button class="btn-mini-danger" data-action="del" data-id="${r.id}">删除</button>
            </div>`
          : `<button class="btn-primary btn-sm reward-redeem-btn" data-id="${r.id}">兑换</button>`}
      </div>
    `).join('');

    grid.querySelectorAll('[data-action="edit"]').forEach((b) => b.addEventListener('click', () => showEditRewardModal(parseInt(b.dataset.id, 10))));
    grid.querySelectorAll('[data-action="del"]').forEach((b) => b.addEventListener('click', () => deleteReward(parseInt(b.dataset.id, 10))));
    grid.querySelectorAll('.reward-redeem-btn').forEach((b) => b.addEventListener('click', () => redeemReward(parseInt(b.dataset.id, 10))));
  }

  /**
   * 儿童兑换奖励
   */
  async function redeemReward(rewardId) {
    const reward = rewards.find((r) => r.id === rewardId);
    if (!reward) return;
    const confirmed = await new Promise((resolve) => {
      showModal({
        title: '确认兑换',
        content: `<p style="text-align:center;font-size:16px;">${escapeHtml(reward.icon || '🎁')} <strong>${escapeHtml(reward.title)}</strong></p>
                  <p style="text-align:center;color:#888;margin-top:8px;">将消耗 <strong style="color:#FF9800;">${reward.points} 积分</strong></p>`,
        confirmText: '确认兑换',
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
    if (!confirmed) return;
    try {
      showLoading('提交申请...');
      const res = await api.post(`/rewards/${rewardId}/redeem`);
      const data = res.data || res;
      hideLoading();
      showToast('✅ 兑换申请已提交，等待家长审核通过后扣除积分', 'success');
      // 刷新积分显示
      await loadPet();
      loadRewards();
    } catch (error) {
      hideLoading();
      showToast(error.message || '兑换失败', 'error');
    }
  }

  /**
   * 家长：显示添加奖励弹窗
   */
  function showAddRewardModal() {
    showRewardFormModal(null);
  }

  /**
   * 家长：显示编辑奖励弹窗
   */
  function showEditRewardModal(rewardId) {
    const reward = rewards.find((r) => r.id === rewardId);
    if (!reward) return;
    showRewardFormModal(reward);
  }

  /**
   * 家长：奖励表单弹窗（添加/编辑共用）
   * @param {Object|null} reward - 编辑时传入，新增传 null
   */
  const REWARD_EMOJIS = ['🎁','🍬','🍭','🍰','🍦','🍿','🧋','🍕','🍟','🍉','🥤','🧸','🎮','📺','🎬','📱','🚲','⚽','🎨','📚','✏️','🧩','🎈','🎀','⭐','🏆','🎯','📷','🎵','💻','💰','🪙','🏕️','🎡','🎢','🚀'];
  function showRewardFormModal(reward) {
    const isEdit = !!reward;
    const currentIcon = reward?.icon || '🎁';
    const emojiHtml = REWARD_EMOJIS.map((e) =>
      `<button type="button" class="emoji-option${e === currentIcon ? ' selected' : ''}" data-emoji="${e}">${e}</button>`
    ).join('');
    const formHtml = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div>
          <label style="font-size:13px;color:#666;">图标（点选 emoji）</label>
          <div class="emoji-grid" id="rewardEmojiGrid">${emojiHtml}</div>
          <input type="hidden" id="rewardIcon" value="${escapeHtml(currentIcon)}">
        </div>
        <div>
          <label style="font-size:13px;color:#666;">奖励名称 <span style="color:#E53935;">*</span></label>
          <input type="text" class="input-field" id="rewardTitle" value="${escapeHtml(reward?.title || '')}" maxlength="100" placeholder="如：看动画片30分钟">
        </div>
        <div>
          <label style="font-size:13px;color:#666;">所需积分 <span style="color:#E53935;">*</span></label>
          <input type="number" class="input-field" id="rewardPoints" value="${reward?.points || 20}" min="1" max="10000">
        </div>
        <div>
          <label style="font-size:13px;color:#666;">说明（选填）</label>
          <textarea class="input-field" id="rewardDesc" rows="2" maxlength="500" placeholder="奖励的具体条件或内容">${escapeHtml(reward?.description || '')}</textarea>
        </div>
      </div>
    `;
    showModal({
      title: isEdit ? '编辑奖励' : '添加奖励',
      content: formHtml,
      confirmText: isEdit ? '保存' : '添加',
      onConfirm: () => submitRewardForm(reward),
    });
    // 绑定 emoji 点选
    const grid = document.getElementById('rewardEmojiGrid');
    if (grid) {
      grid.querySelectorAll('.emoji-option').forEach((btn) => {
        btn.addEventListener('click', () => {
          grid.querySelectorAll('.emoji-option').forEach((b) => b.classList.remove('selected'));
          btn.classList.add('selected');
          document.getElementById('rewardIcon').value = btn.dataset.emoji;
        });
      });
    }
  }

  /**
   * 家长：提交奖励表单
   */
  async function submitRewardForm(reward) {
    const title = $('#rewardTitle').value.trim();
    const points = parseInt($('#rewardPoints').value, 10);
    const icon = $('#rewardIcon').value.trim() || '🎁';
    const description = $('#rewardDesc').value.trim();
    if (!title) {
      showToast('请填写奖励名称', 'error');
      return;
    }
    if (!points || points < 1) {
      showToast('请填写有效的积分', 'error');
      return;
    }
    try {
      showLoading('保存中...');
      if (reward) {
        await api.put(`/rewards/${reward.id}`, { title, points, icon, description });
      } else {
        await api.post('/rewards', { title, points, icon, description });
      }
      hideLoading();
      closeModal();
      showToast(reward ? '奖励已更新' : '奖励已添加', 'success');
      loadRewards();
    } catch (error) {
      hideLoading();
      showToast(error.message || '保存失败', 'error');
    }
  }

  /**
   * 家长：删除奖励
   */
  async function deleteReward(rewardId) {
    const reward = rewards.find((r) => r.id === rewardId);
    if (!reward) return;
    const ok = await new Promise((resolve) => {
      showModal({
        title: '删除奖励',
        content: `<p style="text-align:center;">确定删除「${escapeHtml(reward.title)}」吗？</p>`,
        confirmText: '删除',
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
    if (!ok) return;
    try {
      await api.del(`/rewards/${rewardId}`);
      showToast('奖励已删除', 'success');
      loadRewards();
    } catch (error) {
      showToast(error.message || '删除失败', 'error');
    }
  }

  /**
   * 家长：切换显示/隐藏兑换记录
   */
  async function toggleRedemptions() {
    const listEl = $('#redemptionList');
    if (!listEl.classList.contains('hidden')) {
      listEl.classList.add('hidden');
      return;
    }
    try {
      const res = await api.get('/rewards/redemptions');
      redemptions = Array.isArray(res) ? res : (res.list || res.records || res.redemptions || res.data?.redemptions || res.data || []);
      if (!redemptions.length) {
        listEl.innerHTML = '<div class="empty-tip">还没有孩子兑换记录</div>';
      } else {
        listEl.innerHTML = `
          <h2 class="ui-section-title">兑换记录</h2>
          ${redemptions.map((rd) => `
            <div class="redemption-item" data-id="${rd.id}">
              <span aria-hidden="true">${rd.reward_icon || '🎁'}</span>
              <div class="redemption-main">
                <div class="redemption-title">${escapeHtml(rd.child_nickname || '')} 兑换了「${escapeHtml(rd.reward_title || '')}」</div>
                <div class="redemption-meta">${rd.points_spent} 积分 · ${new Date(rd.redeemed_at).toLocaleString('zh-CN')}</div>
                ${rd.reviewer_name ? `<div class="redemption-meta">${rd.status === 'approved' || rd.status === 'rejected' ? '审核人' : '操作人'}：${escapeHtml(rd.reviewer_name)}${rd.reviewed_at ? ' · ' + new Date(rd.reviewed_at).toLocaleString('zh-CN') : ''}</div>` : ''}
              </div>
              <span class="status-badge status-${rd.status}">${rd.status === 'done' ? '已兑现' : rd.status === 'cancelled' ? '已取消' : rd.status === 'approved' ? '已通过（待兑现）' : rd.status === 'rejected' ? '已拒绝' : '待审核'}</span>
              ${rd.status === 'pending' ? `
                <div class="redemption-actions">
                  <button class="btn-primary" type="button" data-redemption-action="approve" data-id="${rd.id}">通过</button>
                  <button class="btn-danger" type="button" data-redemption-action="reject" data-id="${rd.id}">拒绝</button>
                </div>`
              : rd.status === 'approved' ? `
                <div class="redemption-actions"><button class="btn-primary" type="button" data-redemption-action="done" data-id="${rd.id}">兑现</button></div>` : ''}
            </div>
          `).join('')}
        `;
        listEl.querySelectorAll('[data-redemption-action]').forEach((btn) => {
          btn.addEventListener('click', () => updateRedemption(parseInt(btn.dataset.id, 10), btn.dataset.redemptionAction));
        });
      }
      listEl.classList.remove('hidden');
    } catch (error) {
      showToast(error.message || '加载兑换记录失败', 'error');
    }
  }

  /**
   * 家长：审核兑换（通过扣积分/拒绝）/ 标记兑现
   */
  async function updateRedemption(redemptionId, action) {
    const record = redemptions.find((r) => Number(r.id) === Number(redemptionId));
    const run = async () => {
      try {
        if (action === 'approve' || action === 'reject') {
          await api.post(`/rewards/redemptions/${redemptionId}/${action}`);
          showToast(action === 'approve' ? '已通过，积分已扣除，孩子将收到通知' : '已拒绝，孩子将收到通知', 'success');
        } else {
          await api.put(`/rewards/redemptions/${redemptionId}`, { status: 'done' });
          showToast('已标记兑现', 'success');
        }
        await toggleRedemptions();
      } catch (error) {
        showToast(error.message || '操作失败', 'error');
      }
    };
    if (action === 'reject') {
      showModal({
        title: '拒绝兑换申请',
        content: `<p>确认拒绝「${escapeHtml(record?.reward_title || '该奖励')}」的兑换申请吗？</p>`,
        confirmText: '确认拒绝',
        danger: true,
        onConfirm: run,
      });
    } else {
      await run();
    }
  }
})();
