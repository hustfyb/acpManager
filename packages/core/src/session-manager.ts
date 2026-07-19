import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { AgentTransport } from './transport/types.js';
import { LocalStdioTransport } from './transport/local-stdio.js';
import { SshStdioTransport } from './transport/ssh-stdio.js';
import { JsonRpcPeer, isRequest, type JsonRpcMessage } from './jsonrpc.js';
import type { Store } from './persistence.js';
import type {
  AppConfig,
  CreateSessionInput,
  HostProfile,
  SessionEvent,
  SessionRecord,
  TranscriptItem,
} from './types.js';

interface LiveSession {
  record: SessionRecord;
  transport: AgentTransport;
  rpc: JsonRpcPeer;
  unsubs: Array<() => void>;
  initialized: boolean;
}

export class SessionManager extends EventEmitter {
  private live = new Map<string, LiveSession>();
  private config: AppConfig;

  constructor(private readonly store: Store) {
    super();
    this.config = store.loadConfig();
  }

  getConfig(): AppConfig {
    return this.config;
  }

  saveConfig(cfg: AppConfig): AppConfig {
    this.config = cfg;
    this.store.saveConfig(cfg);
    return this.config;
  }

  upsertHost(host: HostProfile): AppConfig {
    const hosts = this.config.hosts.filter((h) => h.id !== host.id);
    if (host.kind === 'local') {
      hosts.unshift(host);
    } else {
      hosts.push(host);
    }
    // keep single local
    const local = hosts.find((h) => h.kind === 'local') ?? {
      id: 'local' as const,
      kind: 'local' as const,
      name: 'Local' as const,
    };
    const ssh = hosts.filter((h) => h.kind === 'ssh');
    return this.saveConfig({ ...this.config, hosts: [local, ...ssh] });
  }

  removeHost(hostId: string): AppConfig {
    if (hostId === 'local') throw new Error('Cannot remove Local host');
    return this.saveConfig({
      ...this.config,
      hosts: this.config.hosts.filter((h) => h.id !== hostId),
    });
  }

  listSessions(): SessionRecord[] {
    const fromDisk = this.store.listSessions();
    const map = new Map(fromDisk.map((s) => [s.id, s]));
    for (const live of this.live.values()) {
      map.set(live.record.id, live.record);
    }
    return [...map.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getTranscript(sessionId: string): TranscriptItem[] {
    return this.store.readTranscript(sessionId);
  }

  private emitEvent(event: SessionEvent): void {
    this.emit('event', event);
  }

  private persistTranscript(item: TranscriptItem): void {
    this.store.appendTranscript(item);
    this.emitEvent({ type: 'transcript', item });
  }

  private updateSession(live: LiveSession, patch: Partial<SessionRecord>): void {
    live.record = {
      ...live.record,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.store.saveSession(live.record);
    this.emitEvent({ type: 'session_updated', session: live.record });
  }

  private makeTranscript(
    sessionId: string,
    kind: TranscriptItem['kind'],
    payload: unknown,
  ): TranscriptItem {
    return {
      id: randomUUID(),
      sessionId,
      at: new Date().toISOString(),
      kind,
      payload,
    };
  }

  private createTransport(host: HostProfile): AgentTransport {
    if (host.kind === 'local') return new LocalStdioTransport();
    return new SshStdioTransport(host);
  }

  async createSession(input: CreateSessionInput): Promise<SessionRecord> {
    const host = this.config.hosts.find((h) => h.id === input.hostId);
    if (!host) throw new Error(`Host not found: ${input.hostId}`);
    const agent = this.config.agents.find((a) => a.id === input.agentTemplateId);
    if (!agent) throw new Error(`Agent template not found: ${input.agentTemplateId}`);

    const id = randomUUID();
    const now = new Date().toISOString();
    const record: SessionRecord = {
      id,
      title:
        input.title ??
        `${agent.name} · ${host.name} · ${shortPath(input.cwd)}`,
      hostId: host.id,
      agentTemplateId: agent.id,
      agentName: agent.name,
      command: input.commandOverride ?? agent.command,
      args: input.argsOverride ?? [...agent.args],
      cwd: input.cwd,
      env: { ...agent.env, ...input.envOverlay },
      status: 'starting',
      createdAt: now,
      updatedAt: now,
    };
    this.store.saveSession(record);
    this.emitEvent({ type: 'session_updated', session: record });

    const transport = this.createTransport(host);
    const rpc = new JsonRpcPeer((line) => transport.writeLine(line));
    const live: LiveSession = {
      record,
      transport,
      rpc,
      unsubs: [],
      initialized: false,
    };
    this.live.set(id, live);

    live.unsubs.push(
      transport.onMessage((line) => this.onTransportLine(live, line)),
      transport.onLog((stream, line) => {
        this.persistTranscript(
          this.makeTranscript(id, 'log', { stream, line }),
        );
        this.emitEvent({ type: 'log', sessionId: id, stream, line });
      }),
      transport.onExit((code, signal) => {
        rpc.rejectAll('session exited');
        const status =
          live.record.status === 'stopping' ? 'stopped' : code === 0 ? 'stopped' : 'error';
        this.updateSession(live, {
          status: status === 'error' ? 'error' : 'stopped',
          lastError:
            status === 'error'
              ? `Process exited code=${code} signal=${signal ?? ''}`
              : undefined,
        });
        this.persistTranscript(
          this.makeTranscript(id, 'status', { status: live.record.status, code, signal }),
        );
        this.live.delete(id);
      }),
    );

    try {
      await transport.start({
        command: record.command,
        args: record.args,
        cwd: record.cwd,
        env: record.env,
      });
      await this.initializeAcp(live);
      this.updateSession(live, { status: 'idle' });
      this.persistTranscript(
        this.makeTranscript(id, 'system', {
          message: `Session ready on ${host.name} (${host.kind})`,
        }),
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.updateSession(live, { status: 'error', lastError: message });
      this.persistTranscript(this.makeTranscript(id, 'error', { message }));
      await transport.stop().catch(() => undefined);
      this.live.delete(id);
      throw e;
    }

    return live.record;
  }

  private async initializeAcp(live: LiveSession): Promise<void> {
    // ACP initialize handshake — best-effort across agent versions
    try {
      const result = await live.rpc.request(
        'initialize',
        {
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
          },
          clientInfo: {
            name: 'acpManager',
            version: '0.1.0',
          },
        },
        15000,
      );
      live.initialized = true;
      this.persistTranscript(
        this.makeTranscript(live.record.id, 'system', {
          message: 'ACP initialize ok',
          result,
        }),
      );
      // Some agents expect initialized notification
      try {
        live.rpc.notify('initialized', {});
      } catch {
        /* ignore */
      }
      // session/new if supported
      try {
        await live.rpc.request(
          'session/new',
          {
            cwd: live.record.cwd,
            mcpServers: [],
          },
          15000,
        );
      } catch (e) {
        this.persistTranscript(
          this.makeTranscript(live.record.id, 'system', {
            message: `session/new skipped or failed: ${e instanceof Error ? e.message : e}`,
          }),
        );
      }
    } catch (e) {
      // Demo mode: keep session open even if agent is not real ACP — allow raw prompts later
      this.persistTranscript(
        this.makeTranscript(live.record.id, 'system', {
          message: `ACP initialize failed (session stays open for diagnostics): ${
            e instanceof Error ? e.message : e
          }`,
        }),
      );
    }
  }

  private onTransportLine(live: LiveSession, line: string): void {
    const msg = live.rpc.handleMessage(line);
    if (!msg) {
      // non-JSON line — treat as agent text
      this.persistTranscript(
        this.makeTranscript(live.record.id, 'agent_message', { text: line, raw: true }),
      );
      return;
    }
    this.handleRpcMessage(live, msg, line);
  }

  private handleRpcMessage(live: LiveSession, msg: JsonRpcMessage, raw: string): void {
    if (isRequest(msg)) {
      this.handleAgentRequest(live, msg);
      return;
    }
    if ('method' in msg && msg.method) {
      const method = msg.method;
      const params = 'params' in msg ? msg.params : undefined;

      if (
        method === 'session/update' ||
        method === 'agent_message_chunk' ||
        method.includes('message')
      ) {
        const text = extractText(params) ?? raw;
        this.persistTranscript(
          this.makeTranscript(live.record.id, 'agent_message', { text, method, params }),
        );
        this.updateSession(live, { status: 'running' });
        return;
      }
      if (method.includes('tool') || method === 'session/update') {
        this.persistTranscript(
          this.makeTranscript(live.record.id, 'tool_call', { method, params }),
        );
        return;
      }
      this.persistTranscript(
        this.makeTranscript(live.record.id, 'system', { method, params }),
      );
    }
  }

  private handleAgentRequest(
    live: LiveSession,
    msg: { id: number | string; method: string; params?: unknown },
  ): void {
    const { method, params, id } = msg;

    // Permission requests — surface to UI; auto-respond after emit (UI can extend later)
    if (
      method.includes('permission') ||
      method === 'session/request_permission' ||
      method === 'request_permission'
    ) {
      const requestId = String(id);
      const summary = summarizePermission(params, live.record.hostId);
      this.persistTranscript(
        this.makeTranscript(live.record.id, 'permission', {
          requestId,
          summary,
          params,
          hostId: live.record.hostId,
        }),
      );
      this.updateSession(live, { status: 'waiting_permission' });
      this.emitEvent({
        type: 'permission',
        sessionId: live.record.id,
        requestId,
        summary,
        raw: params,
      });
      // Default: allow once for MVP demo; UI can call resolvePermission for control
      // Keep pending until resolvePermission — respond with common allow shape
      return;
    }

    // Unknown client methods — reject so agent doesn't hang forever
    if (method.startsWith('fs/') || method.includes('read') || method.includes('write')) {
      live.rpc.respondError(id, -32601, `Client method not implemented: ${method}`);
      this.persistTranscript(
        this.makeTranscript(live.record.id, 'system', {
          message: `Rejected unsupported client method ${method}`,
        }),
      );
      return;
    }

    live.rpc.respondError(id, -32601, `Method not found: ${method}`);
  }

  resolvePermission(
    sessionId: string,
    requestId: string,
    allow: boolean,
  ): void {
    const live = this.live.get(sessionId);
    if (!live) throw new Error('Session not live');
    // ACP permission result shapes vary; send a permissive common result
    if (allow) {
      live.rpc.respond(requestId, {
        outcome: { outcome: 'selected', optionId: 'allow-once' },
      });
    } else {
      live.rpc.respond(requestId, {
        outcome: { outcome: 'cancelled' },
      });
    }
    this.persistTranscript(
      this.makeTranscript(sessionId, 'permission', {
        requestId,
        decision: allow ? 'allow' : 'deny',
        hostId: live.record.hostId,
      }),
    );
    this.updateSession(live, { status: 'running' });
  }

  async sendPrompt(sessionId: string, text: string): Promise<void> {
    const live = this.live.get(sessionId);
    if (!live) throw new Error('Session is not running. Re-create or use history view.');

    this.persistTranscript(
      this.makeTranscript(sessionId, 'user_message', { text }),
    );
    this.updateSession(live, { status: 'running' });

    try {
      await live.rpc.request(
        'session/prompt',
        {
          prompt: [{ type: 'text', text }],
        },
        300000,
      );
      this.updateSession(live, { status: 'idle' });
    } catch (e) {
      // Fallback: some agents use different methods — still record attempt
      const message = e instanceof Error ? e.message : String(e);
      this.persistTranscript(
        this.makeTranscript(sessionId, 'system', {
          message: `session/prompt failed, trying notify fallback: ${message}`,
        }),
      );
      try {
        live.rpc.notify('session/prompt', {
          prompt: [{ type: 'text', text }],
        });
      } catch {
        live.transport.writeLine(text);
        this.persistTranscript(
          this.makeTranscript(sessionId, 'system', {
            message: 'Wrote raw prompt line to transport (non-ACP fallback)',
          }),
        );
      }
      this.updateSession(live, { status: 'idle' });
    }
  }

  async stopSession(sessionId: string): Promise<void> {
    const live = this.live.get(sessionId);
    if (!live) {
      const sessions = this.store.listSessions();
      const s = sessions.find((x) => x.id === sessionId);
      if (s && s.status !== 'stopped') {
        const updated = {
          ...s,
          status: 'stopped' as const,
          updatedAt: new Date().toISOString(),
        };
        this.store.saveSession(updated);
        this.emitEvent({ type: 'session_updated', session: updated });
      }
      return;
    }
    this.updateSession(live, { status: 'stopping' });
    live.rpc.rejectAll('stopped by user');
    await live.transport.stop();
    for (const u of live.unsubs) u();
    this.live.delete(sessionId);
    this.updateSession(live, { status: 'stopped' });
  }

  deleteSession(sessionId: string): void {
    if (this.live.has(sessionId)) {
      void this.stopSession(sessionId);
    }
    this.store.deleteSession(sessionId);
  }

  isLive(sessionId: string): boolean {
    return this.live.has(sessionId);
  }
}

function shortPath(p: string): string {
  if (p.length <= 36) return p;
  return `…${p.slice(-34)}`;
}

function extractText(params: unknown): string | null {
  if (!params || typeof params !== 'object') return null;
  const p = params as Record<string, unknown>;
  if (typeof p.text === 'string') return p.text;
  if (p.update && typeof p.update === 'object') {
    const u = p.update as Record<string, unknown>;
    if (typeof u.text === 'string') return u.text;
    if (u.content && typeof u.content === 'object') {
      const c = u.content as Record<string, unknown>;
      if (typeof c.text === 'string') return c.text;
    }
  }
  if (Array.isArray(p.content)) {
    return p.content
      .map((c) =>
        c && typeof c === 'object' && 'text' in c
          ? String((c as { text: unknown }).text)
          : '',
      )
      .filter(Boolean)
      .join('');
  }
  return null;
}

function summarizePermission(params: unknown, hostId: string): string {
  const base = `Permission requested on host "${hostId}"`;
  if (!params || typeof params !== 'object') return base;
  const p = params as Record<string, unknown>;
  const tool =
    (p.toolCall as { title?: string; kind?: string } | undefined)?.title ||
    (p.toolCall as { kind?: string } | undefined)?.kind;
  if (tool) return `${base}: ${tool}`;
  try {
    return `${base}: ${JSON.stringify(params).slice(0, 200)}`;
  } catch {
    return base;
  }
}
