import { describe, expect, it } from 'vitest';
import { buildRemoteLaunchCommand, shellQuote } from './shell-quote.js';

describe('shellQuote', () => {
  it('quotes safely', () => {
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
  });
});

describe('buildRemoteLaunchCommand', () => {
  it('builds bash -lc command', () => {
    const cmd = buildRemoteLaunchCommand({
      cwd: '/home/dev/proj',
      command: 'opencode',
      args: ['acp'],
      env: { FOO: 'bar' },
    });
    expect(cmd.startsWith('bash -lc ')).toBe(true);
    expect(cmd).toContain('opencode');
    expect(cmd).toContain('/home/dev/proj');
  });
});
