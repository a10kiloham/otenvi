import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// No server in unit tests: every API call resolves to an empty JSON list so hooks like useFields() settle quietly.
vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })));
