import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

/**
 * File logger that works before app.ready().
 * Writes to multiple locations so Windows users can always find a log.
 */
class FileLogger {
  private paths: string[] = [];
  private ready = false;

  initEarly(): void {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const candidates = [
      path.join(tmpdir(), 'acpManager-debug.log'),
      path.join(homedir(), 'acpManager-debug.log'),
      path.join(process.cwd(), 'acpManager-debug.log'),
    ];
    // Prefer first writable
    for (const p of candidates) {
      try {
        writeFileSync(p, `=== acpManager log start ${new Date().toISOString()} ===\n`, {
          flag: 'a',
        });
        this.paths.push(p);
      } catch {
        /* try next */
      }
    }
    this.ready = this.paths.length > 0;
    this.info(`early logger paths: ${this.paths.join(' | ')}`);
    this.info(`pid=${process.pid} platform=${process.platform} arch=${process.arch}`);
    this.info(`node=${process.versions.node} electron=${process.versions.electron ?? 'n/a'}`);
    this.info(`cwd=${process.cwd()}`);
    this.info(`execPath=${process.execPath}`);
    this.info(`argv=${process.argv.join(' ')}`);
    this.info(`ACP_DEBUG=${process.env.ACP_DEBUG ?? ''}`);
  }

  /** Call after app.ready to also log under userData. */
  attachUserData(userData: string): void {
    try {
      const dir = path.join(userData, 'logs');
      mkdirSync(dir, { recursive: true });
      const p = path.join(dir, 'main.log');
      writeFileSync(p, `=== userData log attach ${new Date().toISOString()} ===\n`, {
        flag: 'a',
      });
      if (!this.paths.includes(p)) this.paths.push(p);
      this.info(`userData log: ${p}`);
    } catch (e) {
      this.error(`attachUserData failed: ${e}`);
    }
  }

  getLogPaths(): string[] {
    return [...this.paths];
  }

  private write(level: string, msg: string): void {
    const line = `[${new Date().toISOString()}] [${level}] ${msg}\n`;
    if (process.env.ACP_DEBUG === '1' || process.env.ELECTRON_ENABLE_LOGGING) {
      try {
        // eslint-disable-next-line no-console
        console.log(line.trimEnd());
      } catch {
        /* ignore */
      }
    }
    for (const p of this.paths) {
      try {
        appendFileSync(p, line);
      } catch {
        /* ignore */
      }
    }
  }

  info(msg: string): void {
    this.write('INFO', msg);
  }

  error(msg: string): void {
    this.write('ERROR', msg);
  }

  exception(prefix: string, err: unknown): void {
    const e = err instanceof Error ? err : new Error(String(err));
    this.error(`${prefix}: ${e.message}`);
    if (e.stack) this.error(e.stack);
  }
}

export const log = new FileLogger();
