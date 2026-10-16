/**
 * Pure server-sent-events parser (RFC 8895-ish): feed text chunks, get events. Used by the
 * lookup stream (via react-native-sse) and the tests.
 */
export interface SseEvent {
  event: string;
  data: string;
  id?: string;
}

export class SseParser {
  private buffer = '';
  private event = 'message';
  private data: string[] = [];
  private id: string | undefined;

  /** Feed a chunk; returns the complete events contained so far. */
  feed(chunk: string): SseEvent[] {
    this.buffer += chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const out: SseEvent[] = [];
    let nl: number;
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl);
      this.buffer = this.buffer.slice(nl + 1);
      if (line === '') {
        if (this.data.length > 0 || this.event !== 'message') {
          out.push({ event: this.event, data: this.data.join('\n'), id: this.id });
        }
        this.event = 'message';
        this.data = [];
        continue;
      }
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon >= 0 ? line.slice(0, colon) : line;
      let value = colon >= 0 ? line.slice(colon + 1) : '';
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'event') this.event = value || 'message';
      else if (field === 'data') this.data.push(value);
      else if (field === 'id') this.id = value;
    }
    return out;
  }

  /** Flush a trailing event without a final blank line. */
  end(): SseEvent[] {
    const out = this.feed('\n');
    if (this.buffer) out.push(...this.feed('\n\n'));
    return out;
  }
}

export function parseJsonData<T = unknown>(data: string): T | null {
  try {
    return JSON.parse(data) as T;
  } catch {
    return null;
  }
}
