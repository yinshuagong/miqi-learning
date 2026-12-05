import { Router } from 'express';
import { body, param, query } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireParent } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import reminderController from '../controllers/reminderController.js';

const router = Router();
const timeRule = (field, required) => body(field)
  .custom((value, { req }) => !required && value === undefined ? true : /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value)))
  .withMessage(`${field} 必须是有效的 HH:MM 时间`);

const isSpeakerTarget = (value) => (
  value === 'touchscreen' || value === 'play' || /^media_player\.[a-z0-9_]+$/.test(String(value))
);

const ruleValidation = (required) => [
  body('child_id')
    .custom((value, { req }) => !required && value === undefined ? true : Number.isInteger(Number(value)) && Number(value) > 0)
    .withMessage('儿童 ID 必须为正整数'),
  body('kind')
    .custom((value, { req }) => !required && value === undefined ? true : ['task', 'habit', 'review', 'custom'].includes(value))
    .withMessage('提醒类型必须是 task、habit、review 或 custom'),
  body('source_id')
    .custom((value, { req }) => !['task', 'habit'].includes(req.body.kind) ? true : Number.isInteger(Number(value)) && Number(value) > 0)
    .withMessage('任务和习惯提醒必须指定有效的来源 ID'),
  body('title')
    .custom((value, { req }) => !required && value === undefined ? true : typeof value === 'string' && value.trim().length > 0)
    .isLength({ max: 200 })
    .withMessage('提醒标题不能超过 200 个字符'),
  body('message_template')
    .optional({ values: 'null' })
    .isString()
    .isLength({ max: 500 })
    .withMessage('提醒内容不能超过 500 个字符'),
  timeRule('time_of_day', required),
  body('days_of_week')
    .custom((value, { req }) => !required && value === undefined ? true : Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 127)
    .withMessage('days_of_week 必须是 1-127 的整数'),
  body('delay_minutes')
    .custom((value, { req }) => !required && value === undefined ? true : Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 1440)
    .withMessage('延迟分钟数必须在 0-1440 之间'),
  body('speaker_targets')
    .optional()
    .isArray({ min: 1, max: 20 })
    .withMessage('speaker_targets 必须是 1-20 个音箱目标的数组')
    .bail()
    .custom((targets) => targets.every(isSpeakerTarget))
    .withMessage('音箱目标必须是 touchscreen、play 或 media_player.<entity>'),
  body('speaker_target')
    .custom((value, { req }) => !required && value === undefined ? true : isSpeakerTarget(value))
    .withMessage('音箱目标必须是 touchscreen、play 或 media_player.<entity>'),
  timeRule('quiet_start', false),
  timeRule('quiet_end', false),
  body('starts_on').optional({ values: 'null' }).isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('开始日期格式无效'),
  body('ends_on').optional({ values: 'null' }).isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('结束日期格式无效'),
  body('enabled').optional().isBoolean().withMessage('enabled 必须是布尔值'),
];

router.use(authenticate, requireParent());

router.get('/rules', reminderController.listRules);
router.post('/rules', ruleValidation(true), validateRequest, reminderController.createRule);
router.put('/rules/:id', param('id').isInt({ min: 1 }).withMessage('提醒规则 ID 必须为正整数'), ruleValidation(false), validateRequest, reminderController.updateRule);
router.delete('/rules/:id', param('id').isInt({ min: 1 }).withMessage('提醒规则 ID 必须为正整数'), validateRequest, reminderController.deleteRule);

router.get('/instances', [
  query('child_id').optional().isInt({ min: 1 }).withMessage('儿童 ID 必须为正整数'),
  query('kind').optional().isIn(['task', 'habit', 'review', 'review_result', 'custom']).withMessage('提醒类型无效'),
  query('status').optional().isIn(['pending', 'processing', 'accepted', 'failed', 'skipped', 'cancelled']).withMessage('提醒状态无效'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit 必须在 1-100 之间'),
  validateRequest,
  reminderController.listInstances,
]);
router.get('/status', reminderController.getStatus);

export default router;
