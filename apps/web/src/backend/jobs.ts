/**
 * Background AI work (device research, the system review) that runs in this
 * page while you keep drawing. Concurrency is capped so a big list import does
 * not fire 40 research calls at once. If the page is closed, unfinished
 * research starts again the next time the project opens.
 */
import { aiErrorMessage } from './ai/gemini';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface Job<R = unknown> {
  id: string;
  kind: string;
  title: string;
  status: JobStatus;
  progress: string[];
  result?: R;
  error?: string;
  createdAt: string;
  updatedAt: string;
  meta?: Record<string, unknown>;
}

export interface JobContext {
  signal: AbortSignal;
  progress: (msg: string) => void;
}

type Runner<R> = (ctx: JobContext) => Promise<R>;

const CONCURRENCY = 2;
const jobs = new Map<string, Job>();
const runners = new Map<string, Runner<unknown>>();
const controllers = new Map<string, AbortController>();
const queue: string[] = [];
let running = 0;

const now = () => new Date().toISOString();
const newJobId = () => `job_${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('')}`;

export function enqueue<R>(kind: string, title: string, run: Runner<R>, meta?: Record<string, unknown>): Job<R> {
  const id = newJobId();
  const job: Job<R> = { id, kind, title, status: 'queued', progress: ['Queued'], createdAt: now(), updatedAt: now(), meta };
  jobs.set(id, job as Job);
  runners.set(id, run as Runner<unknown>);
  queue.push(id);
  pump();
  return { ...job, progress: [...job.progress] };
}

function pump() {
  while (running < CONCURRENCY && queue.length) {
    const id = queue.shift()!;
    const job = jobs.get(id);
    const run = runners.get(id);
    if (!job || !run || job.status !== 'queued') continue;
    running++;
    const ac = new AbortController();
    controllers.set(id, ac);
    job.status = 'running';
    job.updatedAt = now();
    const ctx: JobContext = {
      signal: ac.signal,
      progress: (msg) => {
        job.progress.push(msg);
        if (job.progress.length > 200) job.progress.splice(1, job.progress.length - 200);
        job.updatedAt = now();
      },
    };
    run(ctx)
      .then((r) => {
        if (job.status === 'cancelled') return;
        job.result = r;
        job.status = 'done';
        job.progress.push('Done');
      })
      .catch((e: unknown) => {
        if (job.status === 'cancelled') return;
        job.status = 'failed';
        job.error = aiErrorMessage(e).message;
        job.progress.push(`Failed: ${job.error}`);
      })
      .finally(() => {
        job.updatedAt = now();
        running--;
        controllers.delete(id);
        runners.delete(id);
        pump();
      });
  }
  // Forget finished jobs after 6 hours.
  const cutoff = Date.now() - 6 * 3600_000;
  for (const [id, j] of jobs) if (['done', 'failed', 'cancelled'].includes(j.status) && Date.parse(j.updatedAt) < cutoff) jobs.delete(id);
}

/** A copy of the job, so the screens never hold the live object. */
export function getJob(id: string): Job | undefined {
  const j = jobs.get(id);
  return j ? { ...j, progress: [...j.progress] } : undefined;
}

export function listJobs(): Job[] {
  return [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((j) => ({ ...j, progress: [...j.progress], result: undefined }));
}

export function cancelJob(id: string): boolean {
  const j = jobs.get(id);
  if (!j || !['queued', 'running'].includes(j.status)) return false;
  j.status = 'cancelled';
  j.progress.push('Cancelled');
  j.updatedAt = now();
  controllers.get(id)?.abort();
  return true;
}
