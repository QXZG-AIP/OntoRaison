/**
 * Agent-host registry — the single source of truth for where each agent tool
 * loads its user-level skills from.
 *
 * Consumers:
 *   - `scripts/install.mjs`（检测、安装、卸载都用这张表）
 *   - 读本仓库的智能体：`AGENTS.md`，以及 `node scripts/install.mjs --hosts-json`
 *
 * 字段：
 *   id             稳定的宿主 id，也是 `--help` 里显示的 `--tool` 取值
 *   aliases        选中同一宿主的其它 `--tool` 写法
 *   envVar         installer 认的覆盖变量；设了非空值就用它当根目录
 *   root           用户级根目录（相对家目录），技能落在 `<root>/skills/<技能名>/SKILL.md`
 *   overlaps       同机同时安装会重复加载的宿主；自动检测时若这些宿主也在，就跳过本宿主
 *   projectRoot    项目级根目录（相对业务项目根）；技能落在 `<项目>/<projectRoot>/skills/<技能名>/SKILL.md`。
 *                  只给官方文档写明项目级技能目录的宿主配这一项；没配的宿主不支持 `--project` 安装
 *   docs           目录约定的出处
 *
 * 所有宿主用的是同一套包格式：`<root>/skills/<skill>/SKILL.md`，带 YAML
 * frontmatter（`name`、`description`）。新增宿主就是加一条。
 */
export const HOSTS = [
  {
    id: 'claudecode',
    aliases: ['claudecode', 'claude'],
    envVar: 'CLAUDE_CONFIG_DIR',
    root: '.claude',
    projectRoot: '.claude',
    docs: 'https://code.claude.com/docs/en/skills',
  },
  {
    id: 'hermes',
    aliases: ['hermes'],
    envVar: 'HERMES_HOME',
    root: '.hermes',
    docs: 'https://hermes-agent.nousresearch.com/docs/user-guide/features/skills/',
  },
  {
    id: 'cursor',
    aliases: ['cursor', 'cursor-agent'],
    envVar: 'CURSOR_CONFIG_DIR',
    root: '.cursor',
    projectRoot: '.cursor',
    docs: 'https://cursor.com/docs/skills',
  },
  {
    id: 'workbuddy',
    aliases: ['workbuddy'],
    envVar: 'WORKBUDDY_CONFIG_DIR',
    root: '.workbuddy',
    docs: 'https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Skills-Market',
  },
  {
    id: 'dsh',
    aliases: ['dsh', 'deepseek-harness'],
    envVar: 'DSH_HOME',
    root: '.dsh',
    docs: 'https://deepseekdocs.com/docs/features/skills',
  },
  {
    // 跨智能体通用目录（开放智能体技能标准）。Codex CLI 的用户级技能目录就是这里
    // （`$HOME/.agents/skills`，不是 `~/.codex/skills`；后者只放 config.toml），
    // DSH、Gemini CLI、skills.sh 也读它。
    // DSH 与 Gemini CLI 除自己的目录外也读这里，同时安装会重复加载，故用 overlaps 去重。
    id: 'agents',
    aliases: ['agents', 'agent-skills', 'codex', 'codex-cli'],
    envVar: 'AGENTS_HOME',
    root: '.agents',
    overlaps: ['dsh', 'gemini', 'pi'],
    projectRoot: '.agents',
    docs: 'https://developers.openai.com/codex/skills',
  },
  {
    id: 'gemini',
    aliases: ['gemini', 'gemini-cli'],
    envVar: 'GEMINI_HOME',
    root: '.gemini',
    projectRoot: '.gemini',
    docs: 'https://geminicli.com/docs/cli/using-agent-skills/',
  },
  {
    id: 'copilot',
    aliases: ['copilot', 'github-copilot'],
    envVar: 'COPILOT_HOME',
    root: '.copilot',
    projectRoot: '.github',
    docs: 'https://code.visualstudio.com/docs/agent-customization/agent-skills',
  },
  {
    id: 'trae',
    aliases: ['trae'],
    envVar: 'TRAE_HOME',
    root: '.trae',
    docs: 'https://docs.trae.ai/ide/skills',
  },
  {
    // Trae 国内版用另一个根目录。
    id: 'trae-cn',
    aliases: ['trae-cn', 'traecn'],
    envVar: 'TRAE_CN_HOME',
    root: '.trae-cn',
    docs: 'https://docs.trae.ai/ide/skills?_lang=zh',
  },
  {
    id: 'qwenwork',
    aliases: ['qwenwork', 'qwenworkcn'],
    envVar: 'QWENWORK_HOME',
    root: '.qwenworkcn',
    docs: 'https://qwenwork.cn/docs/features/skills',
  },
  {
    // MiniMax Code（MCode）的数据根目录，技能落在 `~/.minimax/skills/<技能名>/SKILL.md`。
    id: 'mcode',
    aliases: ['mcode', 'minimaxcode', 'minimax-code'],
    envVar: 'MINIMAX_DATA_DIR',
    root: '.minimax',
    docs: 'https://agent.minimaxi.com/docs/code/agents/skills',
  },
  {
    id: 'qwenwork-intl',
    aliases: ['qwenwork-intl', 'qwenwork-global'],
    envVar: 'QWENWORK_INTL_HOME',
    root: '.qwenwork',
    docs: 'https://docs.qwenwork.ai/desktop/skills',
  },
  {
    // pi（本仓智能体自身也运行在这里）。用户级技能在 `~/.pi/agent/skills`，
    // 同时也读 `~/.agents/skills`，故 agents 在 overlaps 里让位于本宿主；
    // 项目级技能目录是 `<项目>/.pi/skills`（需在宿主里信任该项目后加载）。
    id: 'pi',
    aliases: ['pi', 'pi-agent'],
    envVar: 'PI_CODING_AGENT_DIR',
    root: '.pi/agent',
    projectRoot: '.pi',
    docs: 'https://github.com/earendil-works/pi/tree/main/packages/coding-agent/docs',
  },
];

export function hostById(id) {
  return HOSTS.find((host) => host.id === id);
}

export function hostByAlias(value) {
  return HOSTS.find((host) => host.aliases.includes(value));
}
