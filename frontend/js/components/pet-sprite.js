/**
 * 九尾狐 SVG 宠物精灵组件 pet-sprite.js
 * 米奇学习大闯关 - 可爱风格九尾狐宠物
 *
 * 功能：
 * - renderPetSprite(state, options) 返回 SVG 字符串
 * - state: 'idle' | 'happy' | 'sleeping' | 'jumping'
 * - 纯 SVG 绘制九尾狐轮廓，九条尾巴用 path 绘制
 * - CSS 动画：眨眼、跳跃、开心摇摆、尾巴摇摆
 * - 皮肤颜色通过参数传入
 * - 装饰物（领结、帽子等）叠加渲染
 */

/* eslint-disable */

/**
 * 默认皮肤颜色方案
 */
const PET_COLOR_SCHEMES = {
  // 经典橙色九尾狐
  orange: {
    body: '#FF8A65',       // 身体主色
    bodyDark: '#E65100',   // 身体深色（阴影）
    belly: '#FFF3E0',      // 肚子浅色
    ear: '#FF7043',        // 耳朵内色
    tail: '#FFAB91',       // 尾巴主色
    tailTip: '#FFFFFF',    // 尾巴尖
  },
  // 雪白九尾狐
  white: {
    body: '#ECEFF1',
    bodyDark: '#B0BEC5',
    belly: '#FFFFFF',
    ear: '#FFCDD2',
    tail: '#F5F5F5',
    tailTip: '#E1F5FE',
  },
  // 紫色九尾狐
  purple: {
    body: '#B39DDB',
    bodyDark: '#7E57C2',
    belly: '#F3E5F5',
    ear: '#9575CD',
    tail: '#D1C4E9',
    tailTip: '#FFFFFF',
  },
  // 粉色九尾狐
  pink: {
    body: '#F8BBD0',
    bodyDark: '#EC407A',
    belly: '#FCE4EC',
    ear: '#F48FB1',
    tail: '#FCE4EC',
    tailTip: '#FFFFFF',
  },
  // 蓝色九尾狐
  blue: {
    body: '#81D4FA',
    bodyDark: '#0288D1',
    belly: '#E1F5FE',
    ear: '#4FC3F7',
    tail: '#B3E5FC',
    tailTip: '#FFFFFF',
  },
};

/**
 * 装饰物渲染
 * @param {string} accessory - 装饰物类型
 * @returns {string} SVG 字符串
 */
function _renderAccessory(accessory) {
  switch (accessory) {
    case 'bowtie':
      // 领结
      return `
        <g transform="translate(100, 140)">
          <path d="M0,0 L-15,-8 L-15,8 Z" fill="#FF6B6B"/>
          <path d="M0,0 L15,-8 L15,8 Z" fill="#FF6B6B"/>
          <circle cx="0" cy="0" r="5" fill="#E53935"/>
        </g>
      `;
    case 'hat':
      // 帽子
      return `
        <g transform="translate(100, 55)">
          <ellipse cx="0" cy="0" rx="30" ry="5" fill="#37474F"/>
          <path d="M-20,0 L-15,-25 L15,-25 L20,0 Z" fill="#5DC7F5"/>
          <circle cx="0" cy="-25" r="4" fill="#FFD54F"/>
        </g>
      `;
    case 'crown':
      // 皇冠
      return `
        <g transform="translate(100, 55)">
          <path d="M-25,0 L-25,-15 L-12,-8 L0,-20 L12,-8 L25,-15 L25,0 Z"
                fill="#FFD54F" stroke="#FF8F00" stroke-width="2"/>
          <circle cx="0" cy="-18" r="3" fill="#FF6B6B"/>
          <circle cx="-15" cy="-10" r="2" fill="#5DC7F5"/>
          <circle cx="15" cy="-10" r="2" fill="#5DC7F5"/>
        </g>
      `;
    case 'star_hat':
      // 星星帽
      return `
        <g transform="translate(100, 60)">
          <path d="M-26,2 L-20,-18 L-6,-14 L2,-28 L10,-14 L24,-18 L30,2 Z"
                fill="#5C6BC0" stroke="#3949AB" stroke-width="1.5"/>
          <path d="M-26,2 Q0,10 30,2 L30,2 L-26,2 Z" fill="#3949AB"/>
          <circle cx="2" cy="-14" r="3" fill="#FFD54F"/>
          <circle cx="-14" cy="-6" r="2" fill="#FFF59D"/>
          <circle cx="18" cy="-6" r="2" fill="#FFF59D"/>
        </g>
      `;
    case 'cape':
      // 披风
      return `
        <g transform="translate(100, 120)">
          <path d="M-32,-5 Q-42,40 -28,68 L28,68 Q42,40 32,-5 Z"
                fill="#7E57C2" opacity="0.9"/>
          <path d="M-32,-5 Q-38,30 -28,55" stroke="#5E35B1" stroke-width="2" fill="none"/>
          <path d="M32,-5 Q38,30 28,55" stroke="#5E35B1" stroke-width="2" fill="none"/>
          <circle cx="-30" cy="-4" r="3.5" fill="#FFD54F"/>
          <circle cx="30" cy="-4" r="3.5" fill="#FFD54F"/>
        </g>
      `;
    case 'glasses':
      // 眼镜
      return `
        <g transform="translate(100, 105)">
          <circle cx="-12" cy="0" r="10" fill="none" stroke="#37474F" stroke-width="2"/>
          <circle cx="12" cy="0" r="10" fill="none" stroke="#37474F" stroke-width="2"/>
          <line x1="-2" y1="0" x2="2" y2="0" stroke="#37474F" stroke-width="2"/>
        </g>
      `;
    case 'scarf':
      // 围巾
      return `
        <g transform="translate(100, 140)">
          <path d="M-25,0 Q0,10 25,0 L25,12 Q0,20 -25,12 Z" fill="#7DDBA8"/>
          <path d="M15,8 L20,25 L12,22 Z" fill="#7DDBA8"/>
        </g>
      `;
    default:
      return '';
  }
}

/**
 * 绘制九条尾巴
 * @param {Object} colors - 颜色方案
 * @param {string} state - 宠物状态
 * @returns {string} SVG 字符串
 */
function _renderTails(colors, state) {
  // 尾巴动画类
  const animClass = state === 'happy' ? ' pet-tail' : '';

  // 九条尾巴的位置和弧度参数，呈扇形展开
  const tails = [
    { x: 40, y: 160, cx1: 10, cy1: 130, cx2: -10, cy2: 90, ex: 5, ey: 80, scale: 0.8 },
    { x: 35, y: 165, cx1: 5, cy1: 135, cx2: -15, cy2: 85, ex: -5, ey: 70, scale: 0.85 },
    { x: 30, y: 170, cx1: 0, cy1: 140, cx2: -20, cy2: 80, ex: -10, ey: 55, scale: 0.9 },
    { x: 28, y: 175, cx1: -2, cy1: 145, cx2: -22, cy2: 75, ex: -12, ey: 45, scale: 1.0 },
    { x: 26, y: 180, cx1: -4, cy1: 150, cx2: -24, cy2: 70, ex: -14, ey: 35, scale: 1.1 },
    { x: 28, y: 185, cx1: -2, cy1: 155, cx2: -22, cy2: 80, ex: -10, ey: 50, scale: 1.0 },
    { x: 32, y: 188, cx1: 2, cy1: 158, cx2: -18, cy2: 90, ex: -5, ey: 65, scale: 0.9 },
    { x: 36, y: 190, cx1: 6, cy1: 160, cx2: -14, cy2: 100, ex: 0, ey: 80, scale: 0.85 },
    { x: 42, y: 192, cx1: 12, cy1: 162, cx2: -8, cy2: 110, ex: 8, ey: 95, scale: 0.8 },
  ];

  return tails.map((t, i) => {
    // 每条尾巴略有不同的延迟，营造波浪效果
    const delay = (i * 0.15).toFixed(2);
    const style = `animation-delay: ${delay}s;`;

    // 主尾巴形状（贝塞尔曲线）
    const path = `
      M ${t.x} ${t.y}
      C ${t.cx1} ${t.cy1}, ${t.cx2} ${t.cy2}, ${t.ex} ${t.ey}
    `;

    return `
      <g class="pet-tail${animClass}" style="${style}">
        <path d="${path}" fill="none" stroke="${colors.tail}" stroke-width="${10 * t.scale}" stroke-linecap="round"/>
        <!-- 尾巴尖白色 -->
        <circle cx="${t.ex}" cy="${t.ey}" r="${6 * t.scale}" fill="${colors.tailTip}"/>
      </g>
    `;
  }).join('');
}

/**
 * 渲染眼睛
 * @param {string} state - 宠物状态
 * @returns {string} SVG 字符串
 */
function _renderEyes(state) {
  if (state === 'sleeping') {
    // 睡觉时闭眼（弧线）
    return `
      <path d="M82,102 Q88,107 94,102" fill="none" stroke="#37474F" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M106,102 Q112,107 118,102" fill="none" stroke="#37474F" stroke-width="2.5" stroke-linecap="round"/>
    `;
  }

  if (state === 'happy') {
    // 开心时弯弯眼（^ ^）
    return `
      <path d="M82,106 Q88,98 94,106" fill="none" stroke="#37474F" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M106,106 Q112,98 118,106" fill="none" stroke="#37474F" stroke-width="2.5" stroke-linecap="round"/>
    `;
  }

  // 正常/跳跃时圆眼
  return `
    <g class="pet-eye">
      <ellipse cx="88" cy="103" rx="4" ry="5" fill="#37474F"/>
      <circle cx="89.5" cy="101.5" r="1.5" fill="#FFFFFF"/>
    </g>
    <g class="pet-eye" style="animation-delay: 0.1s;">
      <ellipse cx="112" cy="103" rx="4" ry="5" fill="#37474F"/>
      <circle cx="113.5" cy="101.5" r="1.5" fill="#FFFFFF"/>
    </g>
  `;
}

/**
 * 渲染嘴巴
 * @param {string} state - 宠物状态
 * @returns {string} SVG 字符串
 */
function _renderMouth(state) {
  if (state === 'sleeping') {
    // 睡觉时小 O 嘴
    return `<ellipse cx="100" cy="122" rx="3" ry="4" fill="#E57373"/>`;
  }

  if (state === 'happy' || state === 'jumping') {
    // 开心/跳跃时大笑嘴
    return `
      <path d="M90,118 Q100,130 110,118 Q100,124 90,118 Z" fill="#FF6B6B" stroke="#E57373" stroke-width="1"/>
      <path d="M95,121 Q100,125 105,121" fill="#FFAB91"/>
    `;
  }

  // 正常时微笑
  return `<path d="M93,120 Q100,125 107,120" fill="none" stroke="#37474F" stroke-width="2" stroke-linecap="round"/>`;
}

/**
 * 渲染睡眠 Z 字
 * @returns {string} SVG 字符串
 */
function _renderSleepZ() {
  return `
    <g fill="#78909C" font-family="system-ui" font-weight="bold">
      <text class="pet-sleep-z" x="125" y="75" font-size="16">Z</text>
      <text class="pet-sleep-z" x="138" y="62" font-size="13">z</text>
      <text class="pet-sleep-z" x="148" y="52" font-size="10">z</text>
    </g>
  `;
}

/**
 * 渲染跳跃时的影子
 * @returns {string} SVG 字符串
 */
function _renderShadow() {
  return `<ellipse cx="100" cy="195" rx="35" ry="6" fill="rgba(0,0,0,0.12)"/>`;
}

/**
 * 渲染九尾狐宠物精灵
 * @param {string} [state='idle'] - 宠物状态：'idle' | 'happy' | 'sleeping' | 'jumping'
 * @param {Object} [options] - 配置选项
 * @param {string} [options.colorScheme='orange'] - 皮肤颜色方案名
 * @param {Object} [options.colors] - 自定义颜色（覆盖 colorScheme）
 * @param {string} [options.accessory] - 装饰物：'bowtie' | 'hat' | 'crown' | 'glasses' | 'scarf' | 'star_hat' | 'cape'
 * @param {Array<string>} [options.accessories] - 装饰物数组（多部位叠加，如 ['star_hat','bowtie','cape']）
 * @param {number} [options.size=200] - SVG 尺寸（像素）
 * @returns {string} SVG 字符串
 */
function renderPetSprite(state = 'idle', options = {}) {
  const {
    colorScheme = 'orange',
    colors: customColors,
    accessory,
    accessories,
    size = 200,
  } = options;

  // 合并颜色方案
  const colors = { ...(PET_COLOR_SCHEMES[colorScheme] || PET_COLOR_SCHEMES.orange), ...(customColors || {}) };

  // 根据状态添加动画类
  let bodyAnimClass = '';
  let bodyAnimStyle = '';
  if (state === 'jumping') {
    bodyAnimClass = ' pet-jump';
  } else if (state === 'happy') {
    bodyAnimClass = ' pet-happy';
  } else {
    bodyAnimClass = ' pet-body';
    bodyAnimStyle = ' style="transform-origin: center;"';
  }

  // 构建 SVG
  const svg = `
    <svg width="${size}" height="${size}" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"
         style="overflow: visible;">
      <!-- 定义渐变 -->
      <defs>
        <radialGradient id="petBodyGrad-${state}" cx="50%" cy="40%" r="60%">
          <stop offset="0%" stop-color="${colors.body}"/>
          <stop offset="100%" stop-color="${colors.bodyDark}"/>
        </radialGradient>
      </defs>

      <!-- 影子（跳跃时显示） -->
      ${state === 'jumping' ? _renderShadow() : ''}

      <!-- 九条尾巴（在身体后方） -->
      <g${bodyAnimClass ? ` class="${bodyAnimClass.trim()}"` : ''}${bodyAnimStyle}>
        ${_renderTails(colors, state)}
      </g>

      <!-- 主体 -->
      <g class="${bodyAnimClass.trim()}"${bodyAnimStyle}>
        <!-- 身体（椭圆形） -->
        <ellipse cx="100" cy="155" rx="38" ry="35" fill="url(#petBodyGrad-${state})"/>

        <!-- 肚子浅色 -->
        <ellipse cx="100" cy="160" rx="22" ry="25" fill="${colors.belly}" opacity="0.8"/>

        <!-- 左前腿 -->
        <ellipse cx="82" cy="183" rx="8" ry="10" fill="${colors.body}"/>
        <!-- 右前腿 -->
        <ellipse cx="118" cy="183" rx="8" ry="10" fill="${colors.body}"/>

        <!-- 头部（圆形） -->
        <circle cx="100" cy="100" r="38" fill="url(#petBodyGrad-${state})"/>

        <!-- 脸部浅色 -->
        <ellipse cx="100" cy="108" rx="28" ry="24" fill="${colors.belly}" opacity="0.6"/>

        <!-- 左耳（三角形） -->
        <path d="M72,75 L65,50 L85,68 Z" fill="${colors.body}"/>
        <path d="M74,73 L70,58 L82,68 Z" fill="${colors.ear}"/>
        <!-- 右耳（三角形） -->
        <path d="M128,75 L135,50 L115,68 Z" fill="${colors.body}"/>
        <path d="M126,73 L130,58 L118,68 Z" fill="${colors.ear}"/>

        <!-- 腮红 -->
        <ellipse cx="78" cy="115" rx="6" ry="4" fill="#FF8A80" opacity="0.5"/>
        <ellipse cx="122" cy="115" rx="6" ry="4" fill="#FF8A80" opacity="0.5"/>

        <!-- 眼睛 -->
        ${_renderEyes(state)}

        <!-- 鼻子 -->
        <ellipse cx="100" cy="113" rx="2.5" ry="2" fill="#37474F"/>

        <!-- 嘴巴 -->
        ${_renderMouth(state)}

        <!-- 装饰物（支持多部位叠加） -->
        ${(accessories && accessories.length)
          ? accessories.map((a) => _renderAccessory(a)).join('')
          : (accessory ? _renderAccessory(accessory) : '')}
      </g>

      <!-- 睡眠 Z 字 -->
      ${state === 'sleeping' ? _renderSleepZ() : ''}
    </svg>
  `;

  return svg;
}

/**
 * 将宠物精灵渲染到指定容器
 * @param {HTMLElement|string} container - DOM 元素或选择器
 * @param {string} [state='idle'] - 宠物状态
 * @param {Object} [options] - 配置选项（同 renderPetSprite）
 * @returns {HTMLElement|null} 容器元素
 */
function mountPetSprite(container, state = 'idle', options = {}) {
  const el = typeof container === 'string' ? document.querySelector(container) : container;
  if (!el) return null;

  el.classList.add('pet-sprite-container');
  el.innerHTML = renderPetSprite(state, options);
  return el;
}

/**
 * 随机获取一种皮肤颜色方案名
 * @returns {string} 颜色方案名
 */
function getRandomColorScheme() {
  const schemes = Object.keys(PET_COLOR_SCHEMES);
  return schemes[Math.floor(Math.random() * schemes.length)];
}

// 暴露到全局
window.renderPetSprite = renderPetSprite;
window.mountPetSprite = mountPetSprite;
window.PET_COLOR_SCHEMES = PET_COLOR_SCHEMES;
window.getRandomColorScheme = getRandomColorScheme;
