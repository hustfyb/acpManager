import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { buildRemoteLaunchCommand } from '../shell-quote.js';
import type { HostProfile } from '../types.js';
import type {
  AgentLaunchSpec,
  AgentTransport,
  ExitHandler,
  LogHandler,
  MessageHandler,
} from './types.js';

type SshClient = {
  on(event: string, cb: (...args: unknown[]) => void): SshClient;
  connect(config: Record<string, unknown>): void;
  exec(
    command: string,
    options: { pty: boolean },
    cb: (err: Error | undefined | null, stream: SshChannel) => void,
  ): void;
  end(): void;
};

type SshChannel = {
  on(event: string, cb: (...args: unknown[]) => void): SshChannel;
  stderr: { on(event: string, cb: (...args: unknown[]) => void): unknown };
  write(data: string): void;
  close(): void;
};

let ClientCtor: (new () => SshClient) | null = null;
let sshLoadError: string | null = null;

async function loadSsh2(): Promise<new () => SshClient> {
  if (ClientCtor) return ClientCtor;
  if (sshLoadError) throw new Error(sshLoadError);
  try {
    const mod = await import('ssh2');
    ClientCtor = (mod.Client ?? (mod as { default?: { Client: new () => SshClient } }).default?.Client) as new () => SshClient;
    if (!ClientCtor) throw new Error('ssh2.Client not found in module exports');
    return ClientCtor;
  } catch (e) {
    sshLoadError = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Failed to load ssh2 (SSH unavailable). Local agents still work. Detail: ${sshLoadError}`,
    );
  }
}

function assertSshHost(
  host: HostProfile,
): asserts host is Extract<HostProfile, { kind: 'ssh' }> {
  if (host.kind !== 'ssh') throw new Error('SshStdioTransport requires an SSH host');
}

export class SshStdioTransport implements AgentTransport {
  readonly id = randomUUID();
  private client: SshClient | null = null;
  private channel: SshChannel | null = null;
  private messageHandlers = new Set<MessageHandler>();
  private exitHandlers = new Set<ExitHandler>();
  private logHandlers = new Set<LogHandler>();
  private alive = false;
  private stdoutBuf = '';
  private stderrBuf = '';

  constructor(private readonly host: HostProfile) {
    assertSshHost(host);
  }

  async start(spec: AgentLaunchSpec): Promise<void> {
    assertSshHost(this.host);
    if (this.client) throw new Error('Transport already started');

    const Client = await loadSsh2();
    const host = this.host;
    const client = new Client();
    this.client = client;

    await new Promise<void>((resolve, reject) => {
      client
        .on('ready', () => resolve())
        .on('error', (err: unknown) =>
          reject(err instanceof Error ? err : new Error(String(err))),
        )
        .connect(this.buildConnectConfig(host));
    });

    const remoteCmd = buildRemoteLaunchCommand(spec);

    await new Promise<void>((resolve, reject) => {
      client.exec(remoteCmd, { pty: false }, (err, stream) => {
        if (err) {
          reject(err);
          return;
        }
        this.channel = stream;
        this.alive = true;

        stream.on('data', (data: unknown) => {
          const text = Buffer.isBuffer(data)
            ? data.toString('utf8')
            : String(data ?? '');
          this.stdoutBuf += text;
          let idx: number;
          while ((idx = this.stdoutBuf.indexOf('\n')) >= 0) {
            const line = this.stdoutBuf.slice(0, idx).replace(/\r$/, '');
            this.stdoutBuf = this.stdoutBuf.slice(idx + 1);
            if (line.length) {
              for (const h of this.messageHandlers) h(line);
            }
          }
        });

        stream.stderr.on('data', (data: unknown) => {
          const text = Buffer.isBuffer(data)
            ? data.toString('utf8')
            : String(data ?? '');
          this.stderrBuf += text;
          let idx: number;
          while ((idx = this.stderrBuf.indexOf('\n')) >= 0) {
            const line = this.stderrBuf.slice(0, idx).replace(/\r$/, '');
            this.stderrBuf = this.stderrBuf.slice(idx + 1);
            for (const h of this.logHandlers) h('stderr', line);
          }
        });

        stream.on('close', (code: unknown, signal?: unknown) => {
          this.alive = false;
          for (const h of this.exitHandlers)
            h(
              typeof code === 'number' ? code : null,
              typeof signal === 'string' ? signal : undefined,
            );
        });

        stream.on('error', (e: unknown) => {
          const msg = e instanceof Error ? e.message : String(e);
          for (const h of this.logHandlers) h('system', `channel error: ${msg}`);
        });

        resolve();
      });
    });
  }

  private buildConnectConfig(host: Extract<HostProfile, { kind: 'ssh' }>) {
    const base: Record<string, unknown> = {
      host: host.host,
      port: host.port ?? 22,
      username: host.username,
      readyTimeout: 20000,
      keepaliveInterval: 15000,
    };

    if (host.auth.type === 'privateKey') {
      return {
        ...base,
        privateKey: readFileSync(host.auth.path),
        passphrase: host.auth.passphrase,
      };
    }
    if (host.auth.type === 'password') {
      return { ...base, password: host.auth.password };
    }
    return {
      ...base,
      agent: process.env.SSH_AUTH_SOCK,
    };
  }

  writeLine(line: string): void {
    if (!this.channel || !this.alive) throw new Error('Transport not writable');
    this.channel.write(line.endsWith('\n') ? line : `${line}\n`);
  }

  onMessage(handler: MessageHandler): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onExit(handler: ExitHandler): () => void {
    this.exitHandlers.add(handler);
    return () => this.exitHandlers.delete(handler);
  }

  onLog(handler: LogHandler): () => void {
    this.logHandlers.add(handler);
    return () => this.logHandlers.delete(handler);
  }

  async stop(): Promise<void> {
    this.alive = false;
    try {
      this.channel?.close();
    } catch {
      /* ignore */
    }
    this.channel = null;
    try {
      this.client?.end();
    } catch {
      /* ignore */
    }
    this.client = null;
  }

  async health(): Promise<'ok' | 'degraded' | 'dead'> {
    if (!this.alive || !this.channel) return 'dead';
    return 'ok';
  }
}
