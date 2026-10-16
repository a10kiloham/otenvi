import { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { Spinner } from './components/Basics';

const SearchPage = lazy(() => import('./pages/SearchPage'));
const ItemNewPage = lazy(() => import('./pages/ItemNewPage'));
const ItemPage = lazy(() => import('./pages/ItemPage'));
const ContainersPage = lazy(() => import('./pages/ContainersPage'));
const LookupPage = lazy(() => import('./pages/LookupPage'));
const LabelsPage = lazy(() => import('./pages/LabelsPage'));
const TaxonomyPage = lazy(() => import('./pages/TaxonomyPage'));
const ImportPage = lazy(() => import('./pages/ImportPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const CodePage = lazy(() => import('./pages/CodePage'));

export function App() {
  return (
    <Layout>
      <Suspense fallback={<div className="page"><Spinner /> Loading…</div>}>
        <Routes>
          <Route path="/" element={<SearchPage />} />
          <Route path="/items/new" element={<ItemNewPage />} />
          <Route path="/items/:id" element={<ItemPage />} />
          <Route path="/containers" element={<ContainersPage />} />
          <Route path="/containers/:id" element={<ContainersPage />} />
          <Route path="/lookup" element={<LookupPage />} />
          <Route path="/labels" element={<LabelsPage />} />
          <Route path="/taxonomy" element={<TaxonomyPage />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/:tab" element={<SettingsPage />} />
          <Route path="/q/:code" element={<CodePage />} />
          <Route path="*" element={<div className="page"><h1>Not found</h1><p className="muted">No page at this address.</p></div>} />
        </Routes>
      </Suspense>
    </Layout>
  );
}
