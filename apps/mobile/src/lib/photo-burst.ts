/** What the camera that stays open says above its shutter: how many photos were taken and how far the reading is (pure). */
export function burstLine(s: { sent: number; pending: number; created: number; unread: number }): string {
  if (!s.sent) return 'Take as many photos as the box needs. Each is read while you take the next.';
  const parts = [`${s.sent} photo${s.sent === 1 ? '' : 's'} taken`];
  if (s.pending) parts.push(`${s.pending} being read`);
  parts.push(`${s.created} item${s.created === 1 ? '' : 's'} added`);
  if (s.unread) parts.push(`${s.unread} not read`);
  return parts.join(' · ');
}

/** The line at the top of the list of what was added. */
export function readingLine(s: { pending: number; created: number; photosDone: number; skipped: number; cost: number }, containerName: string): string {
  const added = `${s.created} item${s.created === 1 ? '' : 's'} added to ${containerName}`;
  if (s.pending) return `Reading ${s.pending} photo${s.pending === 1 ? '' : 's'}… ${added} so far`;
  return `${added} from ${s.photosDone} photo${s.photosDone === 1 ? '' : 's'}${s.skipped ? ` · ${s.skipped} already there` : ''}${s.cost ? ` · $${s.cost.toFixed(3)}` : ''}`;
}
