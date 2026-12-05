const api = require('../../utils/request');
const auth = require('../../utils/auth');
const ui = require('../../utils/ui');

const KINDS = [
  { value: 'task', label: '任务提醒' },
  { value: 'habit', label: '习惯打卡提醒' },
  { value: 'review', label: '审核提醒（双向）' },
  { value: 'custom', label: '自定义文字提醒' },
];
const SPEAKERS = [
  { value: 'touchscreen', label: '触屏小爱音箱' },
  { value: 'play', label: '小爱音箱 Play' },
  { value: 'media_player.custom', label: '自定义 HA 设备' },
];
const DAY_OPTIONS = [
  { value: 2, label: '一' }, { value: 4, label: '二' }, { value: 8, label: '三' },
  { value: 16, label: '四' }, { value: 32, label: '五' }, { value: 64, label: '六' },
  { value: 1, label: '日' },
];
const STATUS_NAMES = {
  pending: '待投递', processing: '投递中', accepted: '已受理',
  failed: '失败', skipped: '已跳过', cancelled: '已取消',
};
const INSTANCE_KIND_NAMES = { review_result: '审核结果' };

const emptyForm = () => ({
  id: null,
  title: '',
  message_template: '',
  kind: 'custom',
  source_id: null,
  time_of_day: '19:00',
  days_of_week: 127,
  delay_minutes: 0,
  speaker_target: 'touchscreen',
  entity: '',
  quiet_start: '23:00',
  quiet_end: '06:00',
  enabled: true,
});

Page({
  data: {
    loading: true,
    children: [],
    childNames: [],
    childIndex: 0,
    selectedChildName: '',
    tasks: [],
    habits: [],
    kindLabels: KINDS.map((item) => item.label),
    kindIndex: 3,
    speakerLabels: SPEAKERS.map((item) => item.label),
    speakerIndex: 0,
    sourceNames: [],
    sourceIndex: 0,
    dayOptions: DAY_OPTIONS.map((item) => ({ ...item, checked: true })),
    rules: [],
    instances: [],
    showForm: false,
    form: emptyForm(),
    statusText: '正在读取提醒服务状态...',
    statusClass: 'tag-pending',
  },

  onShow() {
    this.boot();
  },

  async boot() {
    try {
      const user = await auth.ensureLogin();
      if (!user || user.role !== 'parent') {
        wx.reLaunch({ url: '/pages/home/home' });
        return;
      }
      await this.loadBase();
      await Promise.all([this.loadRules(), this.loadRecords()]);
    } catch (e) {
      this.setData({ loading: false, statusText: `提醒服务暂不可用：${e.message}`, statusClass: 'tag-rejected' });
      ui.errMsg(e, '加载失败');
    }
  },

  async loadBase() {
    const [status, childrenResult, tasks, habitsResult] = await Promise.all([
      api.get('/reminders/status'),
      api.get('/auth/children'),
      api.get('/tasks'),
      api.get('/habits'),
    ]);
    const children = Array.isArray(childrenResult) ? childrenResult : (childrenResult.children || []);
    this.setData({
      children,
      childNames: children.map((item) => item.nickname || item.username),
      selectedChildName: children[0] ? (children[0].nickname || children[0].username) : '',
      tasks: Array.isArray(tasks) ? tasks : (tasks.tasks || []),
      habits: habitsResult.habits || [],
      statusText: !status.enabled
        ? '提醒服务未启用，规则可保存但不会投递'
        : !status.configured
          ? '尚未配置 Home Assistant Webhook'
          : '提醒服务已启用',
      statusClass: status.enabled && status.configured ? 'tag-approved' : 'tag-pending',
    });
  },

  selectedChildId() {
    return this.data.children[this.data.childIndex]?.id || null;
  },

  async loadRules() {
    const childId = this.selectedChildId();
    if (!childId) {
      this.setData({ loading: false, rules: [] });
      return;
    }
    try {
      const result = await api.get('/reminders/rules', { child_id: childId });
      const rules = (result.rules || []).map((rule) => ({
        ...rule,
        kindName: (KINDS.find((item) => item.value === rule.kind) || {}).label || rule.kind,
        scheduleText: rule.kind === 'review'
          ? `提交后 ${rule.delay_minutes} 分钟`
          : `${this.daysText(rule.days_of_week)} ${String(rule.time_of_day).slice(0, 5)}`,
        speakerText: (SPEAKERS.find((item) => item.value === rule.speaker_target) || {}).label || rule.speaker_target,
        sourceName: this.sourceName(rule.kind, rule.source_id),
      }));
      this.setData({ rules });
    } catch (e) {
      ui.errMsg(e, '规则加载失败');
    } finally {
      this.setData({ loading: false });
    }
  },

  async loadRecords() {
    const childId = this.selectedChildId();
    if (!childId) {
      this.setData({ instances: [] });
      return;
    }
    try {
      const result = await api.get('/reminders/instances', { child_id: childId, limit: 30 });
      const instances = (result.instances || []).map((item) => ({
        ...item,
        kindName: INSTANCE_KIND_NAMES[item.kind] || (KINDS.find((kind) => kind.value === item.kind) || {}).label || item.kind,
        statusName: STATUS_NAMES[item.status] || item.status,
        statusClass: item.status === 'accepted' ? 'tag-approved' : item.status === 'failed' ? 'tag-rejected' : 'tag-pending',
        timeText: this.formatTime(item.scheduled_at),
      }));
      this.setData({ instances });
    } catch (e) {
      ui.errMsg(e, '记录加载失败');
    }
  },

  onChildChange(e) {
    this.setData({ childIndex: Number(e.detail.value), form: { ...this.data.form, id: null } }, () => {
      this.setData({ selectedChildName: this.data.childNames[this.data.childIndex] || '' });
      Promise.all([this.loadRules(), this.loadRecords()]);
    });
  },

  onFormChildChange(e) {
    this.setData({ childIndex: Number(e.detail.value) }, () => {
      this.setData({ selectedChildName: this.data.childNames[this.data.childIndex] || '' });
    });
  },

  sources(kind) {
    return kind === 'task' ? this.data.tasks : this.data.habits;
  },

  sourceName(kind, id) {
    const source = this.sources(kind).find((item) => Number(item.id) === Number(id));
    return source ? (source.title || source.name) : (id ? `来源 #${id}` : '');
  },

  updateSourceNames(sourceId = null) {
    const sources = this.sources(this.data.form.kind);
    const names = sources.map((item) => item.title || item.name);
    if (!names.length) names.push('暂无可用来源');
    const previous = sourceId || this.data.form.source_id;
    let sourceIndex = sources.findIndex((item) => Number(item.id) === Number(previous));
    if (sourceIndex < 0) sourceIndex = 0;
    this.setData({ sourceNames: names, sourceIndex });
    return sources[sourceIndex]?.id || previous || null;
  },

  onKindChange(e) {
    const kindIndex = Number(e.detail.value);
    const form = { ...this.data.form, kind: KINDS[kindIndex].value, source_id: null };
    this.setData({ kindIndex, form }, () => this.updateSourceNames());
  },

  onSourceChange(e) {
    const source = this.sources(this.data.form.kind)[Number(e.detail.value)];
    this.setData({ sourceIndex: Number(e.detail.value), form: { ...this.data.form, source_id: source?.id || null } });
  },

  onSpeakerChange(e) {
    const speakerIndex = Number(e.detail.value);
    this.setData({ speakerIndex, form: { ...this.data.form, speaker_target: SPEAKERS[speakerIndex].value } });
  },

  onTimeChange(e) {
    this.setData({ form: { ...this.data.form, time_of_day: e.detail.value } });
  },

  onQuietStart(e) {
    this.setData({ form: { ...this.data.form, quiet_start: e.detail.value } });
  },

  onQuietEnd(e) {
    this.setData({ form: { ...this.data.form, quiet_end: e.detail.value } });
  },

  onDaysChange(e) {
    const values = (e.detail.value || []).map(Number);
    const mask = values.reduce((total, value) => total | value, 0);
    this.setData({
      form: { ...this.data.form, days_of_week: mask },
      dayOptions: DAY_OPTIONS.map((item) => ({ ...item, checked: values.includes(item.value) })),
    });
  },

  onFormInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ form: { ...this.data.form, [field]: e.detail.value } });
  },

  openCreate() {
    if (!this.selectedChildId()) {
      ui.toast('请先绑定或创建儿童账号');
      return;
    }
    this.setData({ showForm: true, kindIndex: 3, speakerIndex: 0, form: emptyForm() }, () => this.updateSourceNames());
  },

  openEdit(e) {
    const rule = this.data.rules.find((item) => Number(item.id) === Number(e.currentTarget.dataset.id));
    if (!rule) return;
    const kindIndex = Math.max(0, KINDS.findIndex((item) => item.value === rule.kind));
    const customSpeaker = String(rule.speaker_target).startsWith('media_player.');
    const speakerIndex = customSpeaker ? 2 : Math.max(0, SPEAKERS.findIndex((item) => item.value === rule.speaker_target));
    const form = {
      id: rule.id,
      title: rule.title,
      message_template: rule.message_template || '',
      kind: rule.kind,
      source_id: rule.source_id,
      time_of_day: String(rule.time_of_day).slice(0, 5),
      days_of_week: rule.days_of_week,
      delay_minutes: rule.delay_minutes,
      speaker_target: customSpeaker ? 'media_player.custom' : rule.speaker_target,
      entity: customSpeaker ? rule.speaker_target : '',
      quiet_start: String(rule.quiet_start).slice(0, 5),
      quiet_end: String(rule.quiet_end).slice(0, 5),
      enabled: rule.enabled,
    };
    this.setData({
      showForm: true,
      kindIndex,
      speakerIndex,
      form,
      dayOptions: DAY_OPTIONS.map((item) => ({ ...item, checked: (rule.days_of_week & item.value) !== 0 })),
    }, () => this.updateSourceNames(rule.source_id));
  },

  closeForm() {
    this.setData({ showForm: false });
  },

  async saveRule() {
    const form = this.data.form;
    if (!form.title.trim()) return ui.toast('请填写规则名称');
    if ((form.kind === 'task' || form.kind === 'habit') && !form.source_id) return ui.toast('请选择关联任务或习惯');
    if (form.kind !== 'review' && !form.days_of_week) return ui.toast('请至少选择一个重复日期');
    if (form.speaker_target === 'media_player.custom' && !/^media_player\.[a-z0-9_]+$/.test(form.entity.trim())) {
      return ui.toast('请填写正确的 Home Assistant 实体 ID');
    }
    const payload = {
      child_id: this.selectedChildId(),
      kind: form.kind,
      source_id: ['task', 'habit'].includes(form.kind) ? Number(form.source_id) : null,
      title: form.title.trim(),
      message_template: form.message_template.trim() || null,
      time_of_day: form.time_of_day,
      days_of_week: form.days_of_week,
      delay_minutes: Number(form.delay_minutes),
      speaker_target: form.speaker_target === 'media_player.custom' ? form.entity.trim() : form.speaker_target,
      quiet_start: form.quiet_start,
      quiet_end: form.quiet_end,
      enabled: form.enabled,
    };
    ui.loading('保存中...');
    try {
      if (form.id) await api.put(`/reminders/rules/${form.id}`, payload);
      else await api.post('/reminders/rules', payload);
      ui.hideLoading();
      ui.ok(form.id ? '提醒已更新' : '提醒已创建');
      this.closeForm();
      await this.loadRules();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e, '保存失败');
    }
  },

  async toggleRule(e) {
    const rule = this.data.rules.find((item) => Number(item.id) === Number(e.currentTarget.dataset.id));
    if (!rule) return;
    try {
      await api.put(`/reminders/rules/${rule.id}`, { enabled: !rule.enabled });
      await this.loadRules();
    } catch (err) {
      ui.errMsg(err, '操作失败');
    }
  },

  async deleteRule(e) {
    const rule = this.data.rules.find((item) => Number(item.id) === Number(e.currentTarget.dataset.id));
    if (!rule || !(await ui.confirm(`确定删除“${rule.title}”吗？`))) return;
    try {
      await api.del(`/reminders/rules/${rule.id}`);
      ui.ok('已删除');
      await Promise.all([this.loadRules(), this.loadRecords()]);
    } catch (err) {
      ui.errMsg(err, '删除失败');
    }
  },

  daysText(mask) {
    const days = DAY_OPTIONS.filter((item) => (mask & item.value) !== 0).map((item) => `周${item.label}`);
    return days.length === 7 ? '每天' : days.join('、');
  },

  formatTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value || '');
    return date.toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai', hour12: false,
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  },
});
