/**
 * Run jobs side by side, at most `limit` at a time; the rest wait their turn in the order they came.
 * `run` resolves with the job's result (or rejects with its error) once it has had its turn.
 */
export function createPool(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  const next = () => { active--; waiting.shift()?.(); };
  return {
    run<T>(job: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const start = () => {
          active++;
          let p: Promise<T>;
          try { p = job(); } catch (e) { next(); reject(e); return; }
          p.then((v) => { next(); resolve(v); }, (e) => { next(); reject(e); });
        };
        if (active < Math.max(1, limit)) start(); else waiting.push(start);
      });
    },
    get active() { return active; },
    get waiting() { return waiting.length; },
  };
}
