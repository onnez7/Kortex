import fs from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { OmusubiDatabase } from '../db.js';
import { importApkgFromFile } from './importer.js';

interface ImportWorkerInput {
  dataDir: string;
  userId: string;
  apkgPath: string;
  sessionDir: string;
  preserveScheduling: boolean;
  deckPrefix?: string;
}

const input = workerData as ImportWorkerInput;

function run(): void {
  // Skip redundant schema migrations / admin bootstrap inside short-lived worker threads
  const db = new OmusubiDatabase(input.dataDir, { skipInit: true });
  db.db.exec('PRAGMA busy_timeout = 20000;');

  try {
    const result = importApkgFromFile(db, input.userId, input.apkgPath, {
      preserveScheduling: input.preserveScheduling,
      deckPrefix: input.deckPrefix,
      onProgress: (pct, phase) => {
        parentPort?.postMessage({ type: 'progress', pct, phase });
      },
    });
    parentPort?.postMessage({ type: 'done', result });
  } catch (err) {
    parentPort?.postMessage({
      type: 'error',
      error: err instanceof Error ? err.message : 'Erro ao processar arquivo .apkg.',
    });
  } finally {
    try {
      db.db.close();
    } catch {
      // Ignore close error
    }
    try {
      fs.rmSync(input.sessionDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  }
}

run();
