/**
 * 登录页逻辑 login.js
 * 米奇学习大闯关
 *
 * 原先是 index.html 里的两段内联 <script>（吉祥物挂载 + 登录/注册/找回密码）。
 * 抽出为独立文件、并把 HTML 上的 onclick/onsubmit 改成 addEventListener，
 * 这样 CSP 可以移除 script-src / script-src-attr 的 'unsafe-inline'。
 */
(function () {
  'use strict';

  /* ---------- 品牌吉祥物（脚本缺失或渲染失败时静默跳过） ---------- */
  // 品牌吉祥物：脚本缺失或渲染失败时静默跳过，不影响登录注册
  (function () {
    if (typeof window.mountPetSprite !== 'function') return;
    try {
      window.mountPetSprite('#loginMascot', 'idle', { size: 96, colorScheme: 'orange' });
    } catch (e) {
      console.warn('吉祥物渲染失败:', e);
    }
  })();


  /* ---------- 登录 / 注册 / 忘记密码 ---------- */
  /**
   * 登录页逻辑
   */

  // 当前选中的角色（注册用）
  let selectedRole = 'child';

  /**
   * 切换登录/注册表单
   * @param {string} form - 'login' 或 'register'
   */
  function switchForm(form) {
    const loginPanel = document.getElementById('loginPanel');
    const registerPanel = document.getElementById('registerPanel');
    const tabLogin = document.getElementById('tabLogin');
    const tabRegister = document.getElementById('tabRegister');

    if (form === 'login') {
      loginPanel.classList.add('active');
      registerPanel.classList.remove('active');
      tabLogin.classList.add('active');
      tabRegister.classList.remove('active');
      tabLogin.setAttribute('aria-pressed', 'true');
      tabRegister.setAttribute('aria-pressed', 'false');
    } else {
      loginPanel.classList.remove('active');
      registerPanel.classList.add('active');
      tabLogin.classList.remove('active');
      tabRegister.classList.add('active');
      tabLogin.setAttribute('aria-pressed', 'false');
      tabRegister.setAttribute('aria-pressed', 'true');
    }
  }

  /**
   * 选择注册角色
   * @param {string} role - 'child' 或 'parent'
   */
  function selectRole(role) {
    selectedRole = role;
    document.getElementById('roleChild').classList.toggle('active', role === 'child');
    document.getElementById('roleParent').classList.toggle('active', role === 'parent');
    document.getElementById('roleChild').setAttribute('aria-pressed', String(role === 'child'));
    document.getElementById('roleParent').setAttribute('aria-pressed', String(role === 'parent'));
  }

  /**
   * 忘记密码：没有短信/邮箱通道，用「用户名 + 绑定儿童昵称」验证身份后重置。
   * 孩子账号填写本人昵称；家长账号填写任一个已绑定孩子的昵称。
   */
  function showForgotHelp() {
    ui.showModal({
      title: '找回密码',
      content: `
        <p style="font-size:13px;color:#666;margin:0 0 12px;">通过「用户名 + 绑定儿童昵称」验证身份。孩子账号填写本人昵称，家长账号填写任一个已绑定孩子的昵称。</p>
        <div style="display:flex;flex-direction:column;gap:12px;">
          <div class="input-group">
            <label class="input-label" for="resetUsername">用户名</label>
            <input class="input-field" id="resetUsername" placeholder="登录用的用户名" maxlength="50" autocomplete="username">
          </div>
          <div class="input-group">
            <label class="input-label" for="resetChildNickname">绑定儿童昵称</label>
            <input class="input-field" id="resetChildNickname" placeholder="如：米奇同学" maxlength="50">
          </div>
          <div class="input-group">
            <label class="input-label" for="resetNewPassword">新密码</label>
            <input type="password" class="input-field" id="resetNewPassword" placeholder="至少 6 位" minlength="6" autocomplete="new-password">
          </div>
        </div>
        <div class="forgot-note">如果昵称记不清，可以请已登录的家长在「家长总览」查看孩子昵称。</div>
      `,
      confirmText: '重置密码',
      onConfirm: submitPasswordReset,
    });
  }

  /**
   * 提交密码重置
   */
  async function submitPasswordReset() {
    const username = document.getElementById('resetUsername')?.value.trim() || '';
    const childNickname = document.getElementById('resetChildNickname')?.value.trim() || '';
    const newPassword = document.getElementById('resetNewPassword')?.value || '';

    if (!username || !childNickname || !newPassword) {
      showToast('请填写完整信息', 'error');
      return;
    }
    if (newPassword.length < 6) {
      showToast('新密码至少需要 6 位', 'error');
      return;
    }

    showLoading('正在重置密码...');
    try {
      await api.post('/auth/reset-password', {
        username,
        child_nickname: childNickname,
        new_password: newPassword,
      });
      hideLoading();
      showToast('密码已重置，请用新密码登录', 'success');
      document.getElementById('loginUsername').value = username;
      document.getElementById('loginPassword').focus();
    } catch (error) {
      hideLoading();
      showToast(error.message || '重置失败，请检查用户名和昵称', 'error');
    }
  }

  /**
   * 处理登录
   * @param {Event} event - 表单提交事件
   */
  async function handleLogin(event) {
    event.preventDefault();

    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value.trim();
    const loginBtn = document.getElementById('loginBtn');

    // 简单前端校验
    if (!username || !password) {
      showToast('请填写用户名和密码', 'error');
      return;
    }

    // 按钮加载状态
    loginBtn.disabled = true;
    loginBtn.textContent = '登录中...';
    showLoading('正在登录...');

    try {
      // 调用登录接口
      // 后端接口：POST /api/auth/login
      const res = await api.post('/auth/login', { username, password });

      // 保存 token 和用户信息
      // 后端返回包装格式：{ success, data: { token, user } }
      const data = res.data || res;
      if (data.token) {
        auth.setToken(data.token);
      }
      if (data.user) {
        auth.setUser(data.user);
      }

      showToast('登录成功！', 'success');

      // 根据角色跳转
      setTimeout(() => {
        const user = data.user || auth.getUser();
        if (user && user.role === 'parent') {
          window.location.href = 'pages/parent-dashboard.html';
        } else {
          window.location.href = 'pages/daily-practice.html';
        }
      }, 800);

    } catch (error) {
      showToast(error.message || '登录失败，请重试', 'error');
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = '登 录';
      hideLoading();
    }
  }

  /**
   * 处理注册
   * @param {Event} event - 表单提交事件
   */
  async function handleRegister(event) {
    event.preventDefault();

    const username = document.getElementById('regUsername').value.trim();
    const nickname = document.getElementById('regNickname').value.trim();
    const password = document.getElementById('regPassword').value.trim();
    const registerBtn = document.getElementById('registerBtn');

    // 前端校验
    if (!username || !nickname || !password) {
      showToast('请填写完整信息', 'error');
      return;
    }

    if (username.length < 3 || username.length > 20) {
      showToast('用户名需要 3-20 个字符', 'error');
      return;
    }

    if (password.length < 6) {
      showToast('密码至少需要 6 位', 'error');
      return;
    }

    // 按钮加载状态
    registerBtn.disabled = true;
    registerBtn.textContent = '注册中...';
    showLoading('正在注册...');

    try {
      // 调用注册接口
      // 后端接口：POST /api/auth/register
      const res = await api.post('/auth/register', {
        username,
        nickname,
        password,
        role: selectedRole,
      });

      showToast('注册成功！请登录', 'success');

      // 注册成功后切换到登录表单，并预填用户名
      setTimeout(() => {
        switchForm('login');
        document.getElementById('loginUsername').value = username;
        document.getElementById('loginPassword').focus();
      }, 1000);

    } catch (error) {
      showToast(error.message || '注册失败，请重试', 'error');
    } finally {
      registerBtn.disabled = false;
      registerBtn.textContent = '注 册';
      hideLoading();
    }
  }

  /**
   * 页面加载完成后执行
   */
  document.addEventListener('DOMContentLoaded', () => {
    // 如果已登录，直接跳转
    if (auth.isLoggedIn()) {
      const user = auth.getUser();
      if (user && user.role === 'parent') {
        window.location.href = 'pages/parent-dashboard.html';
      } else {
        window.location.href = 'pages/daily-practice.html';
      }
      return;
    }

    // 回车键支持
    document.getElementById('loginPassword').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        document.getElementById('loginForm').requestSubmit();
      }
    });
  });


  /* ---------- 事件绑定（原 HTML 内联事件处理器） ---------- */
  function bindLoginEvents() {
    const on = (id, event, handler) => {
      const node = document.getElementById(id);
      if (node) node.addEventListener(event, handler);
    };

    on('tabLogin', 'click', () => switchForm('login'));
    on('tabRegister', 'click', () => switchForm('register'));
    on('btnForgotPassword', 'click', showForgotHelp);
    on('loginForm', 'submit', handleLogin);
    on('registerForm', 'submit', handleRegister);
    on('roleChild', 'click', () => selectRole('child'));
    on('roleParent', 'click', () => selectRole('parent'));

    document.querySelectorAll('[data-switch-form]').forEach((btn) => {
      btn.addEventListener('click', () => switchForm(btn.dataset.switchForm));
    });
  }

  // 脚本在 </body> 前加载，DOM 已就绪
  bindLoginEvents();
})();
