import type { AgentTemplate } from './types.js';

/** First-class agent templates. Args follow common ACP conventions; override per host if needed. */
export const BUILTIN_AGENTS: AgentTemplate[] = [
  {
    id: 'builtin-grok-build',
    builtinId: 'grok-build',
    name: 'Grok Build',
    command: 'grok',
    args: ['--acp'],
    supportLevel: 'first-class',
    notes:
      'Grok Build / Grok CLI. Adjust command/args if your install uses a different binary (e.g. grok-build). Requires ACP mode (no TTY banners on stdout).',
  },
  {
    id: 'builtin-kimi-code',
    builtinId: 'kimi-code',
    name: 'Kimi Code',
    command: 'kimi',
    args: ['acp'],
    supportLevel: 'first-class',
    notes:
      'Kimi Code / Kimi CLI. If ACP flag differs, set args to the official ACP invocation for your version.',
  },
  {
    id: 'builtin-opencode',
    builtinId: 'opencode',
    name: 'OpenCode',
    command: 'opencode',
    args: ['acp'],
    supportLevel: 'first-class',
    notes:
      'OpenCode (opencode). Prefer official ACP subcommand; override path on remote hosts as needed.',
  },
];

export function defaultAgents(): AgentTemplate[] {
  return BUILTIN_AGENTS.map((a) => ({ ...a, env: a.env ? { ...a.env } : undefined }));
}
