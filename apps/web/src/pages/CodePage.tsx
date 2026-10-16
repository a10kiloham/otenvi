import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, errorMessage } from '../api';
import { Spinner } from '../components/Basics';

/** `/q/:code` is normally answered by the server with a 302, but the SPA handles it too (e.g. offline-first app shell). */
export default function CodePage() {
  const { code = '' } = useParams();
  const nav = useNavigate();
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.resolve(code).then((r) => nav(r.kind === 'item' ? `/items/${r.id}` : `/containers/${r.id}`, { replace: true })).catch((e) => setErr(errorMessage(e)));
  }, [code, nav]);
  return <div className="page">{err ? <div className="error-box">Code {code}: {err}</div> : <Spinner label="Resolving code…" />}</div>;
}
