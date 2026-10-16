// Placeholder: replaced by the supplier lookup milestone.
import type { Ctx } from '../context.js';
export async function testSupplier(_ctx: Ctx, id: string): Promise<Record<string, unknown>> {
  return { supplier: id, note: 'supplier adapters not yet implemented' };
}
