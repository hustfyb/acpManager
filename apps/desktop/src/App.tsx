import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type SessionStatus =
  | 'starting'
  | 'running'
  | 'waiting_permission'
  | 'idle'
  | 'stopping'
  | 'stopped'
  | 'error'
  | 'disconnected';

interface HostProfile {
  id: string;
  kind: 'local' | 'ssh';
  name: string;
  host?: string;
  port?: number;
  username?: string;
  auth?:
    | { type: 'privateKey'; path: string; passphrase?: string }
    | { type: 'agent' }
    | { type: 'password'; password: string };
  defaultCwd?: string;
}

interface AgentTemplate {
  id: string;
  name: string;
  command: string;
  args: string[];
  notes?: string;
  supportLevel: string;
  builtinId?: string;
}

interface SessionRecord {
  id: string;
  title: string;
  hostId: string;
  agentTemplateId: string;
  agentName: string;
  command: string;
  args: string[];
  cwd: string;
  status: SessionStatus;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
}

interface TranscriptItem {
  id: string;
  sessionId: string;
  at: string;
  kind: string;
  payload: unknown;
}

interface AppConfig {
  hosts: HostProfile[];
  agents: AgentTemplate[];
  version: number;
}

type Tab = 'sessions' | 'hosts' | 'agents';

export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptItem[]>([]);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('sessions');
  const [paths, setPaths] = useState<{
    dataDir: string;
    platform: string;
    cwd: string;
    logPaths?: string[];
    debug?: boolean;
  } | null>(null);
  const [pendingPerm, setPendingPerm] = useState<{
    sessionId: string;
    requestId: string;
    summary: string;
  } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // new session form
  const [hostId, setHostId] = useState('local');
  const [agentId, setAgentId] = useState('');
  const [cwd, setCwd] = useState('');

  // ssh form
  const [sshName, setSshName] = useState('dev-box');
  const [sshHost, setSshHost] = useState('');
  const [sshPort, setSshPort] = useState('22');
  const [sshUser, setSshUser] = useState('');
  const [sshKeyPath, setSshKeyPath] = useState('');
  const [sshAuth, setSshAuth] = useState<'privateKey' | 'agent'>('privateKey');

  const selected = useMemo(
    () => sessions.find((s) => s.id === selectedId) ?? null,
    [sessions, selectedId],
  );

  const refresh = useCallback(async () => {
    const [cfg, list, p] = await Promise.all([
      window.acp.getConfig() as Promise<AppConfig>,
      window.acp.listSessions() as Promise<SessionRecord[]>,
      window.acp.getPaths(),
    ]);
    setConfig(cfg);
    setSessions(list);
    setPaths({
      dataDir: p.dataDir,
      platform: p.platform,
      cwd: p.cwd,
      logPaths: (p as { logPaths?: string[] }).logPaths,
      debug: (p as { debug?: boolean }).debug,
    });
    if (!agentId && cfg.agents[0]) setAgentId(cfg.agents[0].id);
    if (!cwd) setCwd(p.cwd || '');
  }, [agentId, cwd]);

  const loadTranscript = useCallback(async (id: string) => {
    const items = (await window.acp.getTranscript(id)) as TranscriptItem[];
    setTranscript(items);
  }, []);

  useEffect(() => {
    void refresh().catch((e) => setError(String(e)));
    const off = window.acp.onSessionEvent((event) => {
      const ev = event as {
        type: string;
        session?: SessionRecord;
        item?: TranscriptItem;
        sessionId?: string;
        requestId?: string;
        summary?: string;
      };
      if (ev.type === 'session_updated' && ev.session) {
        setSessions((prev) => {
          const others = prev.filter((s) => s.id !== ev.session!.id);
          return [ev.session!, ...others].sort((a, b) =>
            b.updatedAt.localeCompare(a.updatedAt),
          );
        });
      }
      if (ev.type === 'transcript' && ev.item && ev.item.sessionId === selectedId) {
        setTranscript((prev) => {
          if (prev.some((t) => t.id === ev.item!.id)) return prev;
          return [...prev, ev.item!];
        });
      }
      if (ev.type === 'permission' && ev.sessionId && ev.requestId && ev.summary) {
        setPendingPerm({
          sessionId: ev.sessionId,
          requestId: ev.requestId,
          summary: ev.summary,
        });
      }
    });
    return off;
  }, [refresh, selectedId]);

  useEffect(() => {
    if (selectedId) void loadTranscript(selectedId);
  }, [selectedId, loadTranscript]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript, selectedId]);

  async function onCreateSession() {
    setBusy(true);
    setError(null);
    try {
      const session = (await window.acp.createSession({
        hostId,
        agentTemplateId: agentId,
        cwd,
      })) as SessionRecord;
      setSelectedId(session.id);
      await refresh();
      await loadTranscript(session.id);
      setTab('sessions');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onSend() {
    if (!selectedId || !prompt.trim()) return;
    setBusy(true);
    setError(null);
    const text = prompt;
    setPrompt('');
    try {
      await window.acp.sendPrompt(selectedId, text);
      await loadTranscript(selectedId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onStop() {
    if (!selectedId) return;
    setBusy(true);
    try {
      await window.acp.stopSession(selectedId);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!selectedId) return;
    if (!confirm('删除该会话及其全文历史？')) return;
    setBusy(true);
    try {
      await window.acp.deleteSession(selectedId);
      setSelectedId(null);
      setTranscript([]);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onSaveSsh() {
    if (!sshHost || !sshUser) {
      setError('SSH host 与 username 必填');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const id = `ssh-${sshHost}-${sshUser}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      const host: HostProfile = {
        id,
        kind: 'ssh',
        name: sshName || sshHost,
        host: sshHost,
        port: Number(sshPort) || 22,
        username: sshUser,
        auth:
          sshAuth === 'agent'
            ? { type: 'agent' }
            : { type: 'privateKey', path: sshKeyPath || '~/.ssh/id_ed25519' },
      };
      await window.acp.upsertHost(host);
      await refresh();
      setHostId(id);
      setTab('sessions');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onRemoveHost(id: string) {
    if (id === 'local') return;
    setBusy(true);
    try {
      await window.acp.removeHost(id);
      if (hostId === id) setHostId('local');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onPerm(allow: boolean) {
    if (!pendingPerm) return;
    try {
      await window.acp.resolvePermission(
        pendingPerm.sessionId,
        pendingPerm.requestId,
        allow,
      );
      setPendingPerm(null);
      if (selectedId) await loadTranscript(selectedId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function renderPayload(item: TranscriptItem): string {
    const p = item.payload as Record<string, unknown> | string | null;
    if (!p) return '';
    if (typeof p === 'string') return p;
    if (typeof p.text === 'string') return p.text;
    if (typeof p.message === 'string') return p.message;
    if (typeof p.line === 'string') return `[${p.stream ?? 'log'}] ${p.line}`;
    if (typeof p.summary === 'string') return p.summary;
    try {
      return JSON.stringify(p, null, 2);
    } catch {
      return String(p);
    }
  }

  if (!config) {
    return <div className="empty">加载中…{error ? `\n${error}` : ''}</div>;
  }

  return (
    <div className="app">
      <aside className="panel">
        <div className="panel-header">
          <div className="brand">acpManager</div>
          <div className="tabs">
            <button className={tab === 'sessions' ? 'active' : ''} onClick={() => setTab('sessions')}>
              会话
            </button>
            <button className={tab === 'hosts' ? 'active' : ''} onClick={() => setTab('hosts')}>
              Hosts
            </button>
            <button className={tab === 'agents' ? 'active' : ''} onClick={() => setTab('agents')}>
              Agents
            </button>
          </div>
        </div>

        {tab === 'sessions' && (
          <>
            <div className="form">
              <label>
                Host
                <select value={hostId} onChange={(e) => setHostId(e.target.value)}>
                  {config.hosts.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.kind})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Agent
                <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                  {config.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.supportLevel === 'first-class' ? ' ★' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                工作目录 (cwd，相对所选 Host)
                <input value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="/path/on/host" />
              </label>
              <button className="primary" disabled={busy || !agentId || !cwd} onClick={() => void onCreateSession()}>
                新建会话
              </button>
              <div className="muted">
                一等 Agent：Grok Build / Kimi Code / OpenCode。路径语义属于 Host。
              </div>
            </div>
            <div className="sidebar-section-title">会话列表</div>
            <div className="scroll">
              {sessions.length === 0 && <div className="empty">暂无会话。创建后全文会持久化到本机。</div>}
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className={`session-item ${selectedId === s.id ? 'active' : ''}`}
                  onClick={() => setSelectedId(s.id)}
                >
                  <div className="session-title">{s.title}</div>
                  <div className="session-meta">
                    <span className={`badge ${s.status}`}>{s.status}</span>
                    <span>{s.agentName}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'hosts' && (
          <div className="scroll">
            <div className="sidebar-section-title">已配置</div>
            {config.hosts.map((h) => (
              <div key={h.id} className="host-card">
                <strong>
                  {h.name} · {h.kind}
                </strong>
                {h.kind === 'ssh' && (
                  <div className="muted">
                    {h.username}@{h.host}:{h.port ?? 22}
                  </div>
                )}
                {h.kind === 'ssh' && (
                  <button style={{ marginTop: 8 }} className="danger" onClick={() => void onRemoveHost(h.id)}>
                    删除
                  </button>
                )}
              </div>
            ))}
            <div className="form">
              <div className="sidebar-section-title" style={{ padding: 0 }}>
                添加 SSH Host
              </div>
              <label>
                显示名
                <input value={sshName} onChange={(e) => setSshName(e.target.value)} />
              </label>
              <div className="form-row">
                <label>
                  Host
                  <input value={sshHost} onChange={(e) => setSshHost(e.target.value)} placeholder="10.0.0.1" />
                </label>
                <label>
                  Port
                  <input value={sshPort} onChange={(e) => setSshPort(e.target.value)} />
                </label>
              </div>
              <label>
                Username
                <input value={sshUser} onChange={(e) => setSshUser(e.target.value)} />
              </label>
              <label>
                认证
                <select value={sshAuth} onChange={(e) => setSshAuth(e.target.value as 'privateKey' | 'agent')}>
                  <option value="privateKey">私钥文件</option>
                  <option value="agent">ssh-agent</option>
                </select>
              </label>
              {sshAuth === 'privateKey' && (
                <label>
                  私钥路径
                  <input
                    value={sshKeyPath}
                    onChange={(e) => setSshKeyPath(e.target.value)}
                    placeholder="C:\\Users\\you\\.ssh\\id_ed25519"
                  />
                </label>
              )}
              <button className="primary" disabled={busy} onClick={() => void onSaveSsh()}>
                保存 Host
              </button>
            </div>
          </div>
        )}

        {tab === 'agents' && (
          <div className="scroll">
            {config.agents.map((a) => (
              <div key={a.id} className="host-card">
                <strong>
                  {a.name}{' '}
                  <span className="badge">{a.supportLevel}</span>
                </strong>
                <div className="muted" style={{ fontFamily: 'var(--mono)' }}>
                  {a.command} {a.args.join(' ')}
                </div>
                {a.notes && <div className="muted" style={{ marginTop: 6 }}>{a.notes}</div>}
              </div>
            ))}
            <div className="empty">
              可在配置文件中改 command/args。数据目录：
              <br />
              {paths?.dataDir}
            </div>
          </div>
        )}
      </aside>

      <main className="chat panel" style={{ borderRight: 'none' }}>
        <div className="panel-header">
          <div>
            <h2>{selected ? selected.title : '未选择会话'}</h2>
            {selected && (
              <div className="muted">
                {selected.status}
                {selected.lastError ? ` · ${selected.lastError}` : ''}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button disabled={!selectedId || busy} onClick={() => void onStop()}>
              停止
            </button>
            <button className="danger" disabled={!selectedId || busy} onClick={() => void onDelete()}>
              删除
            </button>
          </div>
        </div>

        {error && (
          <div className="bubble error" style={{ margin: '12px 16px 0' }}>
            {error}
          </div>
        )}

        {pendingPerm && pendingPerm.sessionId === selectedId && (
          <div className="bubble permission" style={{ margin: '12px 16px 0' }}>
            <div>{pendingPerm.summary}</div>
            <div className="perm-actions">
              <button className="primary" onClick={() => void onPerm(true)}>
                允许
              </button>
              <button className="danger" onClick={() => void onPerm(false)}>
                拒绝
              </button>
            </div>
          </div>
        )}

        <div className="chat-body">
          {!selected && (
            <div className="empty">
              <p>
                <strong>acpManager</strong> — ACP 多 Agent 控制台（个人版 MVP）
              </p>
              <p>
                1. 在左侧选择 Host（Local 或 SSH）与 Agent
                <br />
                2. 填写该 Host 上的工作目录
                <br />
                3. 新建会话并发送 prompt
                <br />
                4. 会话全文会持久化，重启后仍可回看
              </p>
              <p className="muted">
                平台: {paths?.platform ?? '…'} · 请确保目标机器已安装对应 CLI 并支持 ACP。
              </p>
            </div>
          )}
          {transcript.map((item) => (
            <div key={item.id} className={`bubble ${item.kind === 'user_message' ? 'user' : item.kind === 'agent_message' ? 'agent' : item.kind}`}>
              <div className="muted" style={{ marginBottom: 4, fontSize: 10 }}>
                {item.kind} · {new Date(item.at).toLocaleString()}
              </div>
              {renderPayload(item)}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>

        <div className="chat-input">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={selected ? '输入 prompt…' : '先创建或选择会话'}
            disabled={!selected || busy}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void onSend();
              }
            }}
          />
          <button className="primary" disabled={!selected || busy || !prompt.trim()} onClick={() => void onSend()}>
            发送
            <div className="muted" style={{ fontSize: 10, fontWeight: 400 }}>
              Ctrl+Enter
            </div>
          </button>
        </div>
      </main>

      <aside className="panel">
        <div className="panel-header">
          <h2>详情 / Diff</h2>
        </div>
        <div className="scroll" style={{ padding: 14 }}>
          {selected ? (
            <>
              <div className="host-card">
                <strong>Session</strong>
                <div className="muted">id: {selected.id.slice(0, 8)}…</div>
                <div className="muted">host: {selected.hostId}</div>
                <div className="muted">cwd: {selected.cwd}</div>
                <div className="muted" style={{ fontFamily: 'var(--mono)' }}>
                  {selected.command} {selected.args.join(' ')}
                </div>
              </div>
              <div className="host-card">
                <strong>持久化</strong>
                <div className="muted">全文 transcript 按会话追加存储</div>
                <div className="muted" style={{ wordBreak: 'break-all' }}>
                  {paths?.dataDir}
                </div>
              </div>
              <div className="host-card">
                <strong>调试日志 {paths?.debug ? '(DEBUG ON)' : ''}</strong>
                <div className="muted" style={{ wordBreak: 'break-all' }}>
                  {(paths?.logPaths ?? []).join('\n') ||
                    '%TEMP%\\acpManager-debug.log\n%APPDATA%\\acpManager\\logs\\main.log'}
                </div>
                <div className="muted" style={{ marginTop: 6 }}>
                  无窗口时请运行同目录 Start-Debug.bat，并把日志文件发回。
                </div>
              </div>
              <div className="empty">
                Diff 面板将展示 agent 上报的变更。当前 MVP 在 transcript 中以 tool/system 事件呈现原始 ACP 消息。
              </div>
            </>
          ) : (
            <div className="empty">选择会话后查看绑定信息与诊断路径。</div>
          )}
        </div>
      </aside>
    </div>
  );
}
