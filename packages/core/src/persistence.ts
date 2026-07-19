import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { AppConfig, SessionRecord, TranscriptItem } from './types.js';
import { defaultAgents } from './agents.js';

const CONFIG_VERSION = 1;

export class Store {
  constructor(private readonly rootDir: string) {
    mkdirSync(this.rootDir, { recursive: true });
    mkdirSync(this.sessionsDir, { recursive: true });
  }

  private get configPath() {
    return join(this.rootDir, 'config.json');
  }

  private get sessionsDir() {
    return join(this.rootDir, 'sessions');
  }

  private sessionMetaPath(id: string) {
    return join(this.sessionsDir, `${id}.json`);
  }

  private transcriptPath(id: string) {
    return join(this.sessionsDir, `${id}.transcript.jsonl`);
  }

  loadConfig(): AppConfig {
    if (!existsSync(this.configPath)) {
      const cfg: AppConfig = {
        version: CONFIG_VERSION,
        hosts: [{ id: 'local', kind: 'local', name: 'Local' }],
        agents: defaultAgents(),
      };
      this.saveConfig(cfg);
      return cfg;
    }
    const raw = JSON.parse(readFileSync(this.configPath, 'utf8')) as AppConfig;
    // ensure builtins present
    const agents = [...(raw.agents ?? [])];
    for (const b of defaultAgents()) {
      if (!agents.some((a) => a.id === b.id || a.builtinId === b.builtinId)) {
        agents.push(b);
      }
    }
    if (!raw.hosts?.some((h) => h.kind === 'local')) {
      raw.hosts = [{ id: 'local', kind: 'local', name: 'Local' }, ...(raw.hosts ?? [])];
    }
    return { ...raw, agents, version: CONFIG_VERSION };
  }

  saveConfig(cfg: AppConfig): void {
    writeFileSync(this.configPath, JSON.stringify(cfg, null, 2), 'utf8');
  }

  listSessions(): SessionRecord[] {
    if (!existsSync(this.sessionsDir)) return [];
    const files = readdirSync(this.sessionsDir).filter((f) => f.endsWith('.json') && !f.includes('.transcript'));
    const sessions: SessionRecord[] = [];
    for (const f of files) {
      try {
        const s = JSON.parse(readFileSync(join(this.sessionsDir, f), 'utf8')) as SessionRecord;
        sessions.push(s);
      } catch {
        /* skip corrupt */
      }
    }
    return sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  saveSession(session: SessionRecord): void {
    writeFileSync(this.sessionMetaPath(session.id), JSON.stringify(session, null, 2), 'utf8');
  }

  deleteSession(id: string): void {
    for (const p of [this.sessionMetaPath(id), this.transcriptPath(id)]) {
      if (existsSync(p)) unlinkSync(p);
    }
  }

  appendTranscript(item: TranscriptItem): void {
    writeFileSync(this.transcriptPath(item.sessionId), `${JSON.stringify(item)}\n`, {
      encoding: 'utf8',
      flag: 'a',
    });
  }

  readTranscript(sessionId: string): TranscriptItem[] {
    const p = this.transcriptPath(sessionId);
    if (!existsSync(p)) return [];
    return readFileSync(p, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line) as TranscriptItem;
        } catch {
          return null;
        }
      })
      .filter((x): x is TranscriptItem => x !== null);
  }
}
