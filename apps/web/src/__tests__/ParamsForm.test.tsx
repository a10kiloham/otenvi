import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ParamDef } from '@inventory/shared';
import { ParamsForm } from '../components/ParamsForm';
import { ToastProvider } from '../lib/toast';
import type { FormField } from '../types';

const schema: ParamDef[] = [
  { key: 'resistance', label: 'Resistance', type: 'number', unit: 'Ω', required: true },
  { key: 'tolerance', label: 'Tolerance', type: 'enum', enumValues: ['1%', '5%'] },
];
const fields: FormField[] = [
  { ...schema[0], suggestions: [{ value: '10000', count: 3, source: 'category' }, { value: '4700', count: 2, source: 'category' }] },
  { ...schema[1], suggestions: [{ value: '5%', count: 9, source: 'category' }, { value: '1%', count: 1, source: 'category' }] },
];

/** Render and flush: the monorepo has nested React copies, so RTL's render is not flushed synchronously. */
async function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const r = render(<QueryClientProvider client={qc}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
  await flush();
  return r;
}
const flush = () => act(async () => { await Promise.resolve(); });
const click = async (el: HTMLElement) => { fireEvent.click(el); await flush(); };
const type = async (el: HTMLElement, value: string) => { fireEvent.change(el, { target: { value } }); await flush(); };

describe('ParamsForm', () => {
  it('ranks chips by usage and emits SI numbers when a chip is picked', async () => {
    const onChange = vi.fn();
    await wrap(<ParamsForm schema={schema} fields={fields} params={{}} onChange={onChange} />);
    const chips = screen.getAllByRole('button').map((b) => b.textContent);
    expect(chips.indexOf('5%')).toBeLessThan(chips.indexOf('1%'));
    await click(screen.getByRole('button', { name: '4.7 kΩ' }));
    expect(onChange).toHaveBeenCalledWith({ resistance: 4700 });
  });
  it('shows unknown params under Other fields and lets the user add any key', async () => {
    const onChange = vi.fn();
    await wrap(<ParamsForm schema={schema} fields={fields} params={{ colour: 'blue' }} onChange={onChange} />);
    expect(screen.getByText('Colour')).toBeInTheDocument();
    await type(screen.getByLabelText('New field key'), 'Grade');
    await type(screen.getByLabelText('New field value'), 'A2');
    await click(screen.getByRole('button', { name: 'Add field' }));
    expect(onChange).toHaveBeenCalledWith({ colour: 'blue', grade: 'A2' });
  });
  it('hides optional fields in guided mode until "more…" is pressed', async () => {
    await wrap(<ParamsForm schema={schema} fields={fields} params={{}} onChange={() => {}} guided />);
    expect(screen.queryByText('Tolerance')).toBeNull();
    await click(screen.getByRole('button', { name: /more…/ }));
    expect(screen.getByText('Tolerance')).toBeInTheDocument();
  });

  it('accepts extraKeys as objects (what /form sends) as well as plain keys, and offers them as chips', async () => {
    await wrap(<ParamsForm schema={[]} params={{ length: 12.7 }} onChange={() => {}} extraKeys={[{ key: 'length', label: 'Length' } as unknown as string, { key: 'colour', label: 'Colour' } as unknown as string, 'finish']} />);
    expect(screen.getByText('Colour')).toBeInTheDocument(); // suggested (not yet on the item)
    expect(screen.getByText('Finish')).toBeInTheDocument();
    expect(screen.queryByText('[object Object]')).not.toBeInTheDocument();
  });
});
