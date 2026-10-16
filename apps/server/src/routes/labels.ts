// Placeholder: replaced by the label engine milestone (packages/zpl + print service).
import type { Plugin } from './_util.js';
export const labelRoutes: Plugin = async (app) => {
  app.get('/api/print/queue', async () => ({ items: [], containers: [], note: 'label engine not yet wired' }));
};
