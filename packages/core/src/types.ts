import { z } from 'zod';

export const SessionStatusSchema = z.enum([
  'starting',
  'running',
  'waiting_permission',
  'idle',
  'stopping',
  'stopped',
  'error',
  'disconnected',
]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const HostAuthSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('privateKey'),
    path: z.string(),
    passphrase: z.string().optional(),
  }),
  z.object({ type: z.literal('agent') }),
  z.object({ type: z.literal('password'), password: z.string() }),
]);
export type HostAuth = z.infer<typeof HostAuthSchema>;

export const HostProfileSchema = z.discriminatedUnion('kind', [
  z.object({
    id: z.literal('local'),
    kind: z.literal('local'),
    name: z.literal('Local'),
  }),
  z.object({
    id: z.string(),
    kind: z.literal('ssh'),
    name: z.string(),
    host: z.string(),
    port: z.number().default(22),
    username: z.string(),
    auth: HostAuthSchema,
    jumpHostId: z.string().optional(),
    defaultCwd: z.string().optional(),
  }),
]);
export type HostProfile = z.infer<typeof HostProfileSchema>;

export type SupportLevel = 'first-class' | 'best-effort' | 'custom';
export type BuiltinAgentId = 'grok-build' | 'kimi-code' | 'opencode';

export interface AgentTemplate {
  id: string;
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  notes?: string;
  supportLevel: SupportLevel;
  builtinId?: BuiltinAgentId;
}

export interface SessionRecord {
  id: string;
  title: string;
  hostId: string;
  agentTemplateId: string;
  agentName: string;
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
  status: SessionStatus;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
}

export type TranscriptKind =
  | 'user_message'
  | 'agent_message'
  | 'tool_call'
  | 'permission'
  | 'diff'
  | 'status'
  | 'error'
  | 'system'
  | 'log';

export interface TranscriptItem {
  id: string;
  sessionId: string;
  at: string;
  kind: TranscriptKind;
  payload: unknown;
}

export interface CreateSessionInput {
  hostId: string;
  agentTemplateId: string;
  cwd: string;
  title?: string;
  commandOverride?: string;
  argsOverride?: string[];
  envOverlay?: Record<string, string>;
}

export interface AppConfig {
  hosts: HostProfile[];
  agents: AgentTemplate[];
  version: number;
}

export type SessionEvent =
  | { type: 'session_updated'; session: SessionRecord }
  | { type: 'transcript'; item: TranscriptItem }
  | { type: 'permission'; sessionId: string; requestId: string; summary: string; raw: unknown }
  | { type: 'log'; sessionId: string; stream: 'stderr' | 'system'; line: string };
