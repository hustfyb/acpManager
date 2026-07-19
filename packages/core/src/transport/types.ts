export interface AgentLaunchSpec {
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
}

export type MessageHandler = (line: string) => void;
export type ExitHandler = (code: number | null, signal?: string) => void;
export type LogHandler = (stream: 'stderr' | 'system', line: string) => void;

export interface AgentTransport {
  readonly id: string;
  start(spec: AgentLaunchSpec): Promise<void>;
  writeLine(line: string): void;
  onMessage(handler: MessageHandler): () => void;
  onExit(handler: ExitHandler): () => void;
  onLog(handler: LogHandler): () => void;
  stop(): Promise<void>;
  health(): Promise<'ok' | 'degraded' | 'dead'>;
}
