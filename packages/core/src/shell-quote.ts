/** POSIX single-quote shell escaping for remote command construction. */
export function shellQuote(arg: string): string {
  if (arg === '') return "''";
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

export function shellQuoteArgs(args: string[]): string {
  return args.map(shellQuote).join(' ');
}

export function buildRemoteLaunchCommand(opts: {
  cwd: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
}): string {
  const envExports = Object.entries(opts.env ?? {})
    .map(([k, v]) => `export ${shellQuote(k)}=${shellQuote(v)}`)
    .join('; ');
  const run = `${shellQuote(opts.command)} ${shellQuoteArgs(opts.args)}`.trim();
  const parts = [
    'set -e',
    `cd ${shellQuote(opts.cwd)}`,
    envExports || true,
    `exec ${run}`,
  ].filter((p) => p !== true && p !== '');
  // login-ish bash for PATH; -c runs non-interactive script body
  return `bash -lc ${shellQuote(parts.join('; '))}`;
}
