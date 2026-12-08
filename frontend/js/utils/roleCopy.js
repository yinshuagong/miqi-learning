/**
 * 角色文案层 roleCopy.js
 * 米奇学习大闯关 - 同一页面在家长/儿童两种视角下的标题与副标题
 *
 * 背景：tasks / habits / pet / wrong-questions / points 这几个页面家长与孩子共用
 * 同一个 URL、同一个 <title>、同一个 <h1>。家长打开任务页看到的是
 * 「先完成今天的任务，提交后等待家长审核」，孩子打开宠物页看到的是
 * 「管理兑换奖励、审核申请，或查看和调整孩子积分」——两边都在读对方的说明书。
 * 全项目此前没有任何一处给 document.title 赋值，也没有面包屑，用户无法从页面上
 * 判断自己当前处在哪个视角。
 *
 * 做法：只替换文案，不动结构。HTML 里的 h1 保持原样（含 svg 图标），
 * 由这里按角色换掉文字节点。没有改 class、没有改 DOM 树，UI 回归用例不受影响。
 *
 * 用法：页面 JS 在 renderNav() 之后调用 applyRoleCopy('tasks')。
 * 只替换 h1 的文本节点，不能整体 innerHTML——h1 内有 <svg aria-hidden> 图标。
 */

const ROLE_COPY = {
  tasks: {
    child: {
      title: '任务清单',
      h1: '任务清单',
      sub: '先完成今天的任务，提交后等待家长审核。',
    },
    parent: {
      title: '任务管理',
      h1: '任务管理',
      sub: '给孩子布置学习任务，设置完成后的积分奖励。',
    },
  },
  habits: {
    child: {
      title: '好习惯养成',
      h1: '好习惯养成',
      sub: '今天也向前一步，完成打卡后等待家长审核。',
    },
    parent: {
      title: '习惯管理',
      h1: '习惯管理',
      sub: '给孩子设定习惯和连续奖励，审核每天打卡。',
    },
  },
  pet: {
    child: {
      title: '我的宠物',
      h1: '我的宠物',
      sub: '用攒下的积分给小奇换点好东西，看它一天天长大。',
    },
    parent: {
      title: '积分兑换',
      h1: '积分兑换',
      sub: '审核孩子的兑换申请，也可以直接查看和调整积分。',
    },
  },
  'wrong-questions': {
    child: {
      title: '错题记录',
      h1: '错题记录',
      sub: '到期的错题排在前面，先复习再挑战新题。',
    },
    parent: {
      title: '错题统计',
      h1: '错题统计',
      sub: '看孩子最近错在哪里，可按孩子、学科和日期筛选。',
    },
  },
  points: {
    child: {
      title: '积分明细',
      h1: '积分明细',
      sub: '每一笔积分，都能看到来龙去脉。',
    },
    parent: {
      title: '孩子的积分明细',
      h1: '孩子的积分明细',
      sub: '选择孩子，查看每一笔积分的来源与扣除。',
    },
  },
  // points-deduct 不需要登记：它的副标题是计算属性（家长/孩子看到不同提示），
  // 且与「撤销按钮是否显示」耦合，已由 points-deduct.js 的 init 自行设置。
};

/** h1 里有 svg 图标，只能替换文字节点，最后一个非空文字节点即为标题文字 */
function _replaceTitleText(el, value) {
  for (let i = el.childNodes.length - 1; i >= 0; i -= 1) {
    const node = el.childNodes[i];
    if (node.nodeType === 3 && node.nodeValue.trim()) {
      node.nodeValue = ` ${value} `;
      return;
    }
  }
  el.appendChild(document.createTextNode(` ${value} `));
}

/**
 * 按当前登录角色应用页面文案
 * @param {string} pageId - ROLE_COPY 的键，如 'tasks'
 * @returns {boolean} 是否命中并应用
 */
function applyRoleCopy(pageId) {
  const copy = ROLE_COPY[pageId];
  if (!copy) return false;
  const user = (window.auth && auth.getUser) ? auth.getUser() : null;
  const role = user && user.role === 'parent' ? 'parent' : 'child';
  const text = copy[role];
  if (!text) return false;

  document.title = `${text.title} - 米奇学习大闯关`;

  const h1 = document.querySelector('.ui-page-title');
  if (h1 && text.h1) _replaceTitleText(h1, text.h1);

  // 只认 <p>：points.html 里「查看孩子」的 label 也复用了 .ui-page-subtitle
  const sub = document.querySelector('p.ui-page-subtitle');
  if (sub && text.sub) sub.textContent = text.sub;

  return true;
}

// 暴露到全局
window.roleCopy = { applyRoleCopy, ROLE_COPY };
