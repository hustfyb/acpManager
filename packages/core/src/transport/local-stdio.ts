import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import type {
  AgentLaunchSpec,
  AgentTransport,
  ExitHandler,
  LogHandler,
  MessageHandler,
} from './types.js';

export class LocalStdioTransport implements AgentTransport {
  readonly id = randomUUID();
  private child: ChildProcessWithoutNullStreams | null = null;
  private messageHandlers = new Set<MessageHandler>();
  private exitHandlers = new Set<ExitHandler>();
  private logHandlers = new Set<LogHandler>();
  private alive = false;

  async start(spec: AgentLaunchSpec): Promise<void> {
    if (this.child) throw new Error('Transport already started');

    this.child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: { ...process.env, ...spec.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: false,
    });
    this.alive = true;

    const out = createInterface({ input: this.child.stdout });
    out.on('line', (line) => {
      for (const h of this.messageHandlers) h(line);
    });

    const err = createInterface({ input: this.child.stderr });
    err.on('line', (line) => {
      for (const h of this.logHandlers) h('stderr', line);
    });

    this.child.on('error', (err) => {
      this.alive = false;
      for (const h of this.logHandlers) h('system', `spawn error: ${err.message}`);
      for (const h of this.exitHandlers) h(null, 'error');
    });

    this.child.on('exit', (code, signal) => {
      this.alive = false;
      for (const h of this.exitHandlers) h(code, signal ?? undefined);
    });
  }

  writeLine(line: string): void {
    if (!this.child?.stdin.writable) throw new Error('Transport not writable');
    this.child.stdin.write(line.endsWith('\n') ? line : `${line}\n`);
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
    if (!this.child) return;
    const child = this.child;
    this.child = null;
    this.alive = false;
    if (!child.killed) {
      child.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            /* ignore */
          }
          resolve();
        }, 2000);
        child.once('exit', () => {
          clearTimeout(t);
          resolve();
        });
      });
    }
  }

  async health(): Promise<'ok' | 'degraded' | 'dead'> {
    if (!this.child || !this.alive) return 'dead';
    return 'ok';
  }
}
