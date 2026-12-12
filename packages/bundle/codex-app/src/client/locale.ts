import { questionPanelLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'
/** Product copy for the Codex profile. Protocol values keep their server display names. */
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
/** English labels for the Codex profile. */
export const en = {
  ...questionPanelLabels.en,
  brand: 'Codex', chatgpt: 'ChatGPT', rootHint: '/path/to/project',
  busyEnter: 'Enter during a turn', queue: 'Queue for next turn', queued: 'Queued messages', startQueued: 'Start queued message',
  planUnavailable: 'Plan mode can be changed between turns when offered by Codex.',
  planOffAttachments: 'Remove attachments before exiting Plan mode.',
  subagents: 'Subagents', parentChat: 'Parent chat', agent: 'Subagent', childInput: 'Send instructions from the parent chat.',
  exitPlan: 'Exit Plan mode', exitPlanFailed: 'Could not exit Plan mode', clearSearch: 'Clear search',
  options: 'Composer options', mode: 'Mode', skill: 'Skill', selectSkill: 'Choose a skill', reviewWork: 'Review uncommitted changes', tokens: 'Last turn tokens',
  yes: 'Yes', no: 'No', readOnly: 'This chat is open for reading only.',
  signIn: 'Sign in to Codex', deviceCode: 'Enter this code', verify: 'Open verification page', newChat: 'New chat', newProject: 'Add project', projects: 'Projects', chats: 'Chats', archived: 'Archived chats',
  search: 'Search chats', searchResults: 'Search results', more: 'Show more', empty: 'No chats', untitled: 'Untitled chat',
  sidebar: 'Toggle sidebar', menu: 'Chat actions', rename: 'Rename', archive: 'Archive', restore: 'Restore', fork: 'Fork chat',
  compact: 'Compact history', project: 'Project', section: 'Section', noProject: 'No project', byFolder: 'By folder', noSection: 'No section',
  projectName: 'Project name', folder: 'Working directory', add: 'Add', cancel: 'Cancel', create: 'Create', save: 'Save',
  moveUp: 'Move project up', projectActions: 'Project actions', renameProject: 'Rename project', chatName: 'Chat name',
  ask: 'Ask Codex', message: 'Message Codex', send: 'Send', steer: 'Steer turn', stop: 'Stop turn',
  model: 'Model', effort: 'Reasoning effort', tier: 'Service tier', permissions: 'Permissions', default: 'Server default',
  connecting: 'Connecting to Codex…', offline: 'Reconnecting to Codex…', loading: 'Loading…', older: 'Load earlier turns',
  dismiss: 'Dismiss', pending: 'Needs your input', commands: 'Command', changes: 'Changes', plan: 'Plan',
  thoughts: 'Reasoning summary', tools: 'Tool activity', diff: 'Turn diff', copy: 'Copy', copied: 'Copied', footnotes: 'Footnotes',
  approve: 'Allow once', session: 'Allow for session', decline: 'Decline', grant: 'Grant for this turn', reply: 'Submit answer',
  approveChanges: 'Allow these file changes?', approveCommand: 'Allow this command?', approvePermissions: 'Grant these permissions?',
  network: 'Network access', answer: 'Answer', other: 'Other', review: 'Review request', reviewDetails: 'Request details',
  proposal: 'Apply this rule', content: 'Response (JSON)', openLink: 'Open link', attach: 'Attach image', remove: 'Remove',
  interrupted: 'Interrupted', failed: 'Failed', unavailable: 'Unavailable', archiveHint: 'Restore this chat to continue.',
  projectless: 'Start a chat', account: 'Account', retry: 'Retry', noModels: 'No models available',
}
/** Simplified Chinese labels for the Codex profile. */
export const zh: typeof en = {
  ...questionPanelLabels.zh,
  brand: 'Codex', chatgpt: 'ChatGPT', rootHint: '/项目路径',
  busyEnter: '运行中按回车', queue: '排队到下一轮', queued: '排队消息', startQueued: '开始排队消息',
  planUnavailable: '仅在两轮对话之间且 Codex 提供计划模式时可切换。',
  planOffAttachments: '请在退出计划模式前移除附件。',
  subagents: '子代理', parentChat: '上级对话', agent: '子代理', childInput: '请在上级对话中发送指令。',
  exitPlan: '退出计划模式', exitPlanFailed: '未能退出计划模式', clearSearch: '清除搜索',
  options: '输入选项', mode: '模式', skill: '技能', selectSkill: '选择技能', reviewWork: '审查未提交的更改', tokens: '上一轮词元',
  yes: '是', no: '否', readOnly: '此对话以只读方式打开。',
  signIn: '登录 Codex', deviceCode: '输入此验证码', verify: '打开验证页面', newChat: '新对话', newProject: '添加项目', projects: '项目', chats: '对话', archived: '已归档对话',
  search: '搜索对话', searchResults: '搜索结果', more: '显示更多', empty: '暂无对话', untitled: '未命名对话',
  sidebar: '切换侧边栏', menu: '对话操作', rename: '重命名', archive: '归档', restore: '恢复', fork: '分叉对话',
  compact: '压缩历史', project: '项目', section: '分组', noProject: '无项目', byFolder: '按目录归类', noSection: '无分组',
  projectName: '项目名称', folder: '工作目录', add: '添加', cancel: '取消', create: '创建', save: '保存',
  moveUp: '上移项目', projectActions: '项目操作', renameProject: '重命名项目', chatName: '对话名称',
  ask: '询问 Codex', message: '给 Codex 发送消息', send: '发送', steer: '引导当前轮次', stop: '停止当前轮次',
  model: '模型', effort: '推理强度', tier: '服务等级', permissions: '权限', default: '服务器默认值',
  connecting: '正在连接 Codex…', offline: '正在重新连接 Codex…', loading: '正在加载…', older: '加载更早的轮次',
  dismiss: '关闭', pending: '等待你的输入', commands: '命令', changes: '文件更改', plan: '计划',
  thoughts: '推理摘要', tools: '工具活动', diff: '本轮差异', copy: '复制', copied: '已复制', footnotes: '脚注',
  approve: '允许一次', session: '本次会话允许', decline: '拒绝', grant: '本轮授权', reply: '提交答案',
  approveChanges: '允许这些文件更改？', approveCommand: '允许此命令？', approvePermissions: '授予这些权限？',
  network: '网络访问', answer: '回答', other: '其他', review: '审查请求', reviewDetails: '请求详情',
  proposal: '应用此规则', content: '响应（JSON）', openLink: '打开链接', attach: '附加图片', remove: '移除',
  interrupted: '已中断', failed: '失败', unavailable: '不可用', archiveHint: '恢复对话以继续。', projectless: '开始对话',
  account: '账号', retry: '重试', noModels: '无可用模型',
}
declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { codex: keyof typeof en }
}
/** Typed translator bound to the Codex locale namespace. */
export type Translate = TranslateNS<'codex'>
