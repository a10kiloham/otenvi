import { describe, expect, it } from 'vitest';
import { createPool } from '../lib/pool';

describe('createPool', () => {
  it('runs at most the limit at a time, in order, and carries on after a failure', async () => {
    const pool = createPool(2);
    const open: Array<{ id: number; done: (ok: boolean) => void }> = [];
    const started: number[] = [];
    let most = 0;
    const job = (id: number) => () => new Promise<number>((res, rej) => {
      started.push(id);
      most = Math.max(most, pool.active);
      open.push({ id, done: (ok) => (ok ? res(id) : rej(new Error(`no ${id}`))) });
    });
    const all = [1, 2, 3, 4, 5].map((id) => pool.run(job(id)).then((v) => `ok ${v}`, (e) => (e as Error).message));
    expect(started).toEqual([1, 2]);
    expect(pool.waiting).toBe(3);
    open.find((o) => o.id === 2)!.done(false); // a failed one frees its place
    await Promise.resolve(); await Promise.resolve();
    expect(started).toEqual([1, 2, 3]);
    for (let i = 0; i < 10; i++) { for (const o of open.splice(0)) o.done(true); await new Promise((r) => setTimeout(r, 0)); }
    expect(await Promise.all(all)).toEqual(['ok 1', 'no 2', 'ok 3', 'ok 4', 'ok 5']);
    expect(most).toBe(2);
    expect(pool.active).toBe(0);
  });
  it('frees the place of a job that throws before it starts', async () => {
    const pool = createPool(1);
    await expect(pool.run(() => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await pool.run(async () => 7)).toBe(7);
  });
});
