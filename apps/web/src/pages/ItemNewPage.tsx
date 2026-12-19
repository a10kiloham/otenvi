import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Category, CategoryVariant, Item, ParamDef, ParsedQuery } from '@inventory/shared';
import { applyVariant, composeName, nextInSequence, primaryValue, typedName } from '@inventory/shared';
import { api } from '../api';
import { useCategoryForm, useContainerTree, useSettings, useTaxonomy, containerAncestors } from '../lib/queries';
import { useToast } from '../lib/toast';
import { fromParsedValue, showParam } from '../lib/params';
import type { CategoryNode, ItemInput } from '../types';
import { Crumbs, ErrorBox, Spinner } from '../components/Basics';
import { ContainerPickerModal } from '../components/ContainerPicker';
import { ParamsForm } from '../components/ParamsForm';
import { PrintDialog } from '../components/PrintDialog';
import { CategoryPicker } from '../components/CategoryPicker';
import s from './ItemNewPage.module.css';

/** Prefill passed through `location.state` (from Lookup / Identify) or built from the smart field. */
export interface Prefill extends ItemInput {
  image_token?: string;
  category_path_guess?: string;
}

type Step = 1 | 2 | 3 | 4;
const LAST_KEY = 'inv.lastParams.'; // + categoryId
const RECENT_LIMIT = 12;

export default function ItemNewPage() {
  const [sp] = useSearchParams();
  const loc = useLocation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const tax = useTaxonomy();
  const tree = useContainerTree();
  const settings = useSettings();
  const statePrefill = (loc.state as { prefill?: Prefill } | null)?.prefill;

  const [step, setStep] = useState<Step>(1);
  const [catStack, setCatStack] = useState<CategoryNode[]>([]); // path chosen in the grid
  const [categoryId, setCategoryId] = useState<string | null>(sp.get('category'));
  const [params, setParams] = useState<Record<string, unknown>>({});
  const [containerId, setContainerId] = useState<string | null>(sp.get('container'));
  const [quantity, setQuantity] = useState<number>(1);
  const [fields, setFields] = useState<Pick<ItemInput, 'name' | 'mpn' | 'manufacturer' | 'package' | 'notes' | 'datasheet_url' | 'description' | 'quantity_unit' | 'tags' | 'suppliers'>>({});
  const [nameOverride, setNameOverride] = useState('');
  const [nameEdited, setNameEdited] = useState(false); // user typed a name (or a lookup/identify prefill set one)
  const [catChosen, setCatChosen] = useState(!!sp.get('category')); // category picked by the user, not just parsed
  const [savedCount, setSavedCount] = useState(0);
  const smartRef = useRef<HTMLInputElement>(null);
  const [imageToken, setImageToken] = useState<string | null>(null);
  const [smart, setSmart] = useState(sp.get('q') ?? '');
  const [pickContainer, setPickContainer] = useState(false);
  const [printAfter, setPrintAfter] = useState<Item | null>(null);
  const [lastSaved, setLastSaved] = useState<Item | null>(null);
  const [touchedPrefill, setTouchedPrefill] = useState(false);
  const primaryRef = useRef<HTMLDivElement>(null);

  const flat = tax.data?.flat ?? [];
  const category = flat.find((c) => c.id === categoryId) ?? null;
  const form = useCategoryForm(categoryId, !!categoryId);
  const schema: ParamDef[] = form.data?.schema ?? category?.param_schema ?? [];

  // Apply prefill from Lookup/Identify once
  useEffect(() => {
    if (!statePrefill || touchedPrefill) return;
    setTouchedPrefill(true);
    applyPrefill(statePrefill);
  }, [statePrefill, touchedPrefill]); // eslint-disable-line react-hooks/exhaustive-deps

  // Smart field from ?q= on first load
  const smartRan = useRef(false);
  useEffect(() => { if (sp.get('q') && !smartRan.current && tax.data) { smartRan.current = true; runSmart(sp.get('q')!); } }, [tax.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyPrefill = (p: Prefill) => {
    const { image_token, category_path_guess, params: pp, quantity: q, container_id, category_id, category_code, name, ...rest } = p;
    if (pp) setParams((cur) => ({ ...cur, ...pp }));
    if (q) setQuantity(q);
    if (container_id) setContainerId(container_id);
    if (image_token) setImageToken(image_token);
    if (name) { setNameOverride(name); setNameEdited(true); }
    setFields((f) => ({ ...f, ...rest }));
    let cat: Category | undefined;
    if (category_id) cat = flat.find((c) => c.id === category_id);
    if (!cat && category_code) cat = flat.find((c) => c.code.toLowerCase() === category_code.toLowerCase());
    if (!cat && category_path_guess) {
      const leaf = category_path_guess.split(/\s*[/>]\s*/).pop()?.toLowerCase();
      cat = flat.find((c) => c.name.toLowerCase() === leaf) ?? flat.find((c) => c.path.toLowerCase() === category_path_guess.toLowerCase());
    }
    if (cat) { setCategoryId(cat.id); setStep(3); } else setStep(1);
  };

  /** What the smart parser understood: params (in form units), package, quantity and a category guess. */
  const fromParsed = (parsed: ParsedQuery) => {
    const p: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed.params)) p[k] = fromParsedValue(k, v.value, v.unit);
    for (const [k, v] of Object.entries(parsed.textParams)) p[k] = v;
    if (parsed.packages[0]) p.package = parsed.packages[0];
    const code = parsed.categoryCodes[0];
    const cat = code ? flat.find((c) => c.code === code) : undefined;
    return { params: p, package: parsed.packages[0] as string | undefined, quantity: parsed.quantity ?? null, cat };
  };

  /** "Continue": parse the typed line into params / category and go to the details step. */
  const runSmart = async (text: string) => {
    if (!text.trim()) { setStep(categoryId ? 3 : 1); return; }
    try {
      const parsed = await api.parse(text);
      const r = fromParsed(parsed);
      if (r.package) setFields((f) => ({ ...f, package: r.package }));
      setParams((cur) => ({ ...cur, ...r.params }));
      if (r.quantity) setQuantity(r.quantity);
      if (categoryId) { setStep(3); return; }
      if (r.cat) { setCategoryId(r.cat.id); setStep(3); }
      else { setStep(1); if (parsed.text.length) toast.info(`No category recognised for “${parsed.text.join(' ')}” — pick one, or just save`); }
    } catch (e) { toast.error(e, 'Parse'); }
  };

  // Category tiles: most recently used subtree first (the server's last_used per category), then by subtree item count
  const { usage, recency } = useMemo(() => {
    const usage = new Map<string, number>(); const recency = new Map<string, string>();
    const walk = (n: CategoryNode): [number, string] => {
      let sum = n.item_count ?? 0; let last = n.last_used ?? '';
      for (const c of n.children) { const [cs, cl] = walk(c); sum += cs; if (cl > last) last = cl; }
      usage.set(n.id, sum); recency.set(n.id, last); return [sum, last];
    };
    (tax.data?.tree ?? []).forEach(walk);
    return { usage, recency };
  }, [tax.data]);
  const orderTiles = (nodes: CategoryNode[]) => [...nodes].sort((a, b) => (recency.get(b.id) ?? '').localeCompare(recency.get(a.id) ?? '') || (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) || a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  const currentNodes: CategoryNode[] = catStack.length ? catStack[catStack.length - 1].children : tax.data?.tree ?? [];
  // Shortcuts to the exact categories used last (any depth), newest first; the taxonomy is refetched after every save
  const recentCats = useMemo(() => flat.filter((c) => c.last_used).sort((a, b) => (b.last_used ?? '').localeCompare(a.last_used ?? '')).slice(0, RECENT_LIMIT), [flat]);

  const chooseCategory = (c: CategoryNode | Category) => {
    setCategoryId(c.id);
    setCatChosen(true);
    setStep(3);
  };

  // previous item in this container (same category) → pre-select its values
  const prevItem = useQuery({
    queryKey: ['prev-item', containerId, categoryId],
    queryFn: () => api.items({ container_id: containerId!, category_id: categoryId!, limit: 1, sort: 'created' }),
    enabled: !!containerId && !!categoryId && step === 3,
    staleTime: 0,
  });
  const prefilledFor = useRef<string | null>(null);
  useEffect(() => {
    if (step !== 3 || !categoryId) return;
    const key = `${containerId}|${categoryId}`;
    if (prefilledFor.current === key) return;
    if (prevItem.isLoading) return;
    prefilledFor.current = key;
    if (Object.keys(params).length > 0) return; // user already has values (smart field / lookup)
    const prev = prevItem.data?.items?.[0];
    let src: Record<string, unknown> | null = prev?.params ?? null;
    if (!src) { try { const raw = localStorage.getItem(LAST_KEY + categoryId); if (raw) src = JSON.parse(raw); } catch { /* ignore */ } }
    if (src && Object.keys(src).length) { setParams(src); if (prev) toast.info(`Pre-filled from “${prev.name}” in the same container`); }
  }, [step, categoryId, containerId, prevItem.data, prevItem.isLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const primaryKey = schema.find((d) => d.showOnLabel === 1)?.key ?? schema[0]?.key;
  const requiredMissing = schema.filter((d) => d.required && (params[d.key] === undefined || params[d.key] === '')).map((d) => d.label);

  // the kind within a broad category names the item ("Screws & bolts" + head: countersunk → "Countersunk screw …"), as the server will
  const nameCtx = useMemo(() => applyVariant({
    categoryName: category?.name, noun: category?.noun ?? form.data?.meta.noun ?? null, nameTemplate: category?.name_template ?? null, schema, params,
    manufacturer: fields.manufacturer ?? null, mpn: fields.mpn ?? null, package: fields.package ?? (typeof params.package === 'string' ? params.package : null), includeMpn: !!(category?.extra as { mpn_in_name?: boolean } | undefined)?.mpn_in_name,
  }, (category?.extra as { variants?: CategoryVariant[] } | undefined)?.variants), [category, form.data, schema, params, fields]);
  const autoName = useMemo(() => { try { return composeName(nameCtx); } catch { return category?.name ?? 'Item'; } }, [nameCtx, category]);
  const primary = useMemo(() => { try { return primaryValue(nameCtx); } catch { return null; } }, [nameCtx]);
  // The typed "add manually" line is the item's name (plus the category when the user chose one) unless a name was typed/prefilled.
  const typed = smart.trim();
  const effectiveName = nameEdited ? nameOverride : typedName(typed);
  const containerCrumbs = useMemo(() => (tree.data && containerId ? containerAncestors(tree.data, containerId) : []), [tree.data, containerId]);

  const buildInput = (): ItemInput => ({
    ...fields,
    name: effectiveName.trim() || undefined,
    category_id: categoryId,
    params,
    quantity,
    container_id: containerId,
    package: fields.package ?? (typeof params.package === 'string' ? params.package : undefined),
    source: statePrefill ? (imageToken ? 'photo' : 'lookup') : 'manual',
  });

  const save = useMutation({
    mutationFn: async (mode: 'save' | 'print' | 'new' | 'finish') => {
      let input = buildInput();
      // Saving straight from the typed line: let the parser contribute params / quantity / a category guess first.
      if (step <= 2 && typed && Object.keys(params).length === 0) {
        try {
          const r = fromParsed(await api.parse(typed));
          input = { ...input, params: { ...r.params, ...input.params }, package: input.package ?? r.package, quantity: r.quantity ?? input.quantity, category_id: input.category_id ?? r.cat?.id ?? null };
        } catch { /* the typed text still saves as the name */ }
      }
      const item = await api.createItem(input);
      if (imageToken) { try { await api.setItemImageToken(item.id, imageToken); } catch (e) { toast.warn(`Saved, but the photo could not be attached: ${(e as Error).message}`); } }
      return { item, mode };
    },
    onSuccess: ({ item, mode }) => {
      try { if (categoryId) localStorage.setItem(LAST_KEY + categoryId, JSON.stringify(params)); } catch { /* ignore */ }
      qc.invalidateQueries({ queryKey: ['search'] }); qc.invalidateQueries({ queryKey: ['stats'] }); qc.invalidateQueries({ queryKey: ['form'] }); qc.invalidateQueries({ queryKey: ['containers'] }); qc.invalidateQueries({ queryKey: ['taxonomy'] });
      setLastSaved(item);
      setSavedCount((n) => n + 1);
      const autoPrint = itemLabelsEnabled && settings.data?.settings.find((x) => x.key === 'auto_print_on_save')?.value === '1';
      if (mode === 'print' || (mode === 'save' && autoPrint)) { setPrintAfter(item); return; }
      if (mode === 'new') {
        // Save and New: same container and chosen category, next number in the sequence pre-typed, everything else fresh.
        toast.ok(`Saved ${item.name}`, { label: 'Open', onClick: () => nav(`/items/${item.id}`) });
        const next = nextInSequence(typed);
        setSmart(next);
        setParams({}); setQuantity(1); setNameOverride(''); setNameEdited(false); setImageToken(null); setFields({});
        if (!catChosen) setCategoryId(null);
        prefilledFor.current = null;
        setStep(catChosen && categoryId ? 3 : 1); setCatStack([]);
        requestAnimationFrame(() => { const el = smartRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
        return;
      }
      toast.ok(`Saved ${item.name}`);
      // Save and Finish: back to the container the item went into (the item itself when unplaced)
      nav(mode === 'finish' && item.container_id ? `/containers/${item.container_id}` : `/items/${item.id}`);
    },
    onError: (e) => toast.error(e, 'Save failed'),
  });

  const repeatLast = useMutation({
    mutationFn: () => api.duplicateItem(lastSaved!.id, { clear_primary: true }),
    onSuccess: (item) => { toast.ok('Duplicated — set the new value'); nav(`/items/${item.id}`); },
    onError: (e) => toast.error(e, 'Repeat failed'),
  });

  const goStep = useCallback((n: Step) => { if (n === 1) { setCatStack([]); } setStep(n); }, []);
  const canSave = !!(typed || categoryId || effectiveName) && !save.isPending;
  const itemLabelsEnabled = settings.data?.settings.find((x) => x.key === 'item_labels_enabled')?.value === '1';
  const onContinue = () => { if (step <= 2) void runSmart(smart); else if (step === 3) setStep(4); };

  return (
    <div className="page" style={{ maxWidth: 980 }}>
      <div className="page-head">
        <h1>Add item</h1>
        <span className="spacer" />
        {lastSaved && <button className="sm" onClick={() => repeatLast.mutate()} disabled={repeatLast.isPending} title="Duplicate the last saved item with its primary value cleared">Repeat last ({lastSaved.name})</button>}
        <Link to="/lookup" className="btn sm">Lookup by part number / photo</Link>
      </div>

      <form className="row nowrap" style={{ marginBottom: 14 }} onSubmit={(e) => { e.preventDefault(); if (canSave) save.mutate('new'); }}>
        <input ref={smartRef} className={s.smart} value={smart} onChange={(e) => setSmart(e.target.value)} placeholder='Add manually: e.g. "M3x10 socket cap A2 x100", "Drill bit 3" — this becomes the item name' aria-label="Item name / description" autoFocus={!statePrefill && step === 1} />
      </form>

      <div className={s.steps} role="list">
        {[['1', 'Category'], ['2', 'Subcategory'], ['3', 'Details'], ['4', 'Confirm']].map(([n, label]) => {
          const k = Number(n) as Step;
          const done = step > k;
          return <button key={n} type="button" className={`${s.step} ${step === k ? s.cur : ''} ${done ? s.done : ''}`} onClick={() => done && goStep(k === 2 && !catStack.length ? 1 : k)} disabled={!done && step !== k}>{n}. {label}{k <= 2 && done && category ? `: ${k === 1 ? (catStack[0]?.name ?? category.path.split(' / ')[0]) : category.name}` : ''}</button>;
        })}
      </div>

      {tax.isLoading && <Spinner label="Loading taxonomy…" />}
      {tax.error && <ErrorBox error={tax.error} prefix="Taxonomy" />}

      {(step === 1 || step === 2) && tax.data && (
        <div className="col">
          <div className="row">
            {catStack.length > 0 && <button className="sm" onClick={() => { setCatStack((st) => st.slice(0, -1)); if (catStack.length === 1) setStep(1); }}>← Back</button>}
            <span className="muted">{catStack.length ? catStack.map((c) => c.name).join(' / ') : 'Pick a category (ordered by how often you use them)'}</span>
            <span className="spacer" />
            <CategoryPicker value={null} onChange={(_id, c) => c && chooseCategory(c)} placeholder="…or type to find any category" allowNone={false} />
          </div>
          {catStack.length === 0 && recentCats.length > 0 && (
            <div className="col" style={{ gap: 6 }}>
              <span className="small muted">Recently used</span>
              <div className={s.recent}>
                {recentCats.map((c) => (
                  <button key={c.id} type="button" className={`${s.tile} ${s.tileSm}`} onClick={() => chooseCategory(c)} title={c.path}>
                    {c.name}
                    <small>{c.depth > 0 ? c.path.split(' / ').slice(0, -1).join(' / ') : `${c.item_count ?? 0} items`}</small>
                  </button>
                ))}
              </div>
              <span className="small muted">All categories</span>
            </div>
          )}
          <div className={s.grid}>
            {catStack.length > 0 && (
              <button type="button" className={s.tile} style={{ borderStyle: 'dashed' }} onClick={() => chooseCategory(catStack[catStack.length - 1])}>
                Use “{catStack[catStack.length - 1].name}”<small>no further subcategory</small>
              </button>
            )}
            {orderTiles(currentNodes).map((c) => (
              <button key={c.id} type="button" className={s.tile} onClick={() => { if (c.children.length) { setCatStack((st) => [...st, c]); setStep(2); } else chooseCategory(c); }}>
                {c.name}
                <small>{c.children.length ? `${c.children.length} subcategories · ` : ''}{usage.get(c.id) ?? 0} items</small>
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="col" style={{ gap: 12 }}>
          <div className="row">
            <span className="muted">Category:</span>
            <b>{category?.path ?? 'none'}</b>
            <button className="ghost sm" onClick={() => goStep(1)}>change</button>
            <span className="spacer" />
            <span className="muted">Container:</span>
            {containerId ? <Crumbs crumbs={containerCrumbs} linkLast={false} /> : <span className="faint">unplaced</span>}
            <button className="ghost sm" onClick={() => setPickContainer(true)}>{containerId ? 'change' : 'choose…'}</button>
          </div>
          {form.isLoading && <Spinner label="Loading form…" />}
          {form.error && <ErrorBox error={form.error} prefix="Form" />}
          <div className="card" ref={primaryRef}>
            <ParamsForm schema={schema} fields={form.data?.fields} params={params} onChange={setParams} categoryId={categoryId} extraKeys={form.data?.extraKeys} guided chipLimit={10} />
          </div>
          <div className="card">
            <div className="form-grid">
              <label className="lbl" htmlFor="qty">Quantity</label>
              <div className="row"><input id="qty" type="number" min={0} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} style={{ width: 110 }} />
                <input placeholder="pcs" value={fields.quantity_unit ?? ''} onChange={(e) => setFields((f) => ({ ...f, quantity_unit: e.target.value || undefined }))} style={{ width: 80 }} aria-label="Unit" /></div>
              <label className="lbl" htmlFor="mpn">MPN</label>
              <div className="row"><input id="mpn" value={fields.mpn ?? ''} onChange={(e) => setFields((f) => ({ ...f, mpn: e.target.value || undefined }))} placeholder="manufacturer part number" />
                <input value={fields.manufacturer ?? ''} onChange={(e) => setFields((f) => ({ ...f, manufacturer: e.target.value || undefined }))} placeholder="manufacturer" aria-label="Manufacturer" /></div>
              <label className="lbl" htmlFor="notes">Notes</label>
              <input id="notes" value={fields.notes ?? ''} onChange={(e) => setFields((f) => ({ ...f, notes: e.target.value || undefined }))} />
            </div>
          </div>
          <div className="row">
            <span className="muted">Name preview: <b>{effectiveName || autoName}</b>{primary && <> · <span className="badge accent">{primary}</span></>}</span>
            <span className="spacer" />
            {requiredMissing.length > 0 && <span className="small" style={{ color: 'var(--warn)' }}>Suggested: {requiredMissing.join(', ')}</span>}
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="col" style={{ gap: 12 }}>
          <div className="card">
            <div className="row" style={{ marginBottom: 8 }}>
              <input className={s.name} style={{ flex: 1, fontSize: 18 }} value={effectiveName} onChange={(e) => { setNameOverride(e.target.value); setNameEdited(true); }} placeholder={autoName} aria-label="Item name" />
              {effectiveName && <button className="ghost sm" onClick={() => { setNameOverride(''); setNameEdited(true); }} title={`Use the composed name “${autoName}”`}>use auto name</button>}
            </div>
            <dl className={s.summary}>
              <dt>Category</dt><dd>{category?.path ?? <span className="faint">none</span>}</dd>
              {primary && <><dt>Label value</dt><dd><b>{primary}</b></dd></>}
              {schema.filter((d) => params[d.key] !== undefined).map((d) => <FragmentRow key={d.key} label={d.label} value={showParam(d.key, params[d.key], d)} />)}
              {Object.keys(params).filter((k) => !schema.some((d) => d.key === k)).map((k) => <FragmentRow key={k} label={k} value={showParam(k, params[k])} muted />)}
              <dt>Quantity</dt><dd>{quantity} {fields.quantity_unit ?? 'pcs'}</dd>
              <dt>Container</dt><dd>{containerId ? <Crumbs crumbs={containerCrumbs} linkLast={false} /> : <span className="faint">unplaced</span>} <button className="ghost sm" onClick={() => setPickContainer(true)}>change</button></dd>
              {fields.mpn && <><dt>MPN</dt><dd>{fields.manufacturer ? `${fields.manufacturer} ` : ''}{fields.mpn}</dd></>}
              {imageToken && <><dt>Photo</dt><dd>will be attached from the identify upload</dd></>}
            </dl>
            <p className="small faint" style={{ marginTop: 8 }}>The label preview appears on the item page right after saving (labels need the item's short code).</p>
          </div>
        </div>
      )}

      <div className={s.actions}>
        {step === 4 ? <button onClick={() => setStep(3)}>← Back</button> : <button onClick={onContinue} disabled={step <= 2 && !typed && !categoryId} title="Add category, parameters and details">Continue →</button>}
        {savedCount > 0 && <span className="small faint">{savedCount} saved</span>}
        <span className="spacer" />
        {itemLabelsEnabled && <button onClick={() => save.mutate('print')} disabled={!canSave}>Save and print its label</button>}
        {/* each button says where it leaves you: on the item, back in its container, or here for the next one */}
        <button onClick={() => save.mutate('save')} disabled={!canSave} title="Save this item and open its page">Save and open it</button>
        {containerId && <button onClick={() => save.mutate('finish')} disabled={!canSave} title="Save this item and go back to the container it is in">Save, back to {containerCrumbs[containerCrumbs.length - 1]?.name ?? 'its container'}</button>}
        <button className="primary" onClick={() => save.mutate('new')} disabled={!canSave} title="Save this item and start the next one here (the next number is filled in when the name ends in a number)">Save and add another</button>
      </div>

      {pickContainer && <ContainerPickerModal allowNone currentId={containerId} onClose={() => setPickContainer(false)} onPick={(id) => { setContainerId(id); setPickContainer(false); prefilledFor.current = null; }} />}
      {printAfter && (
        <PrintDialog targets={[{ kind: 'item', id: printAfter.id }]} sizeId={settings.data?.settings.find((x) => x.key === 'default_item_label_size_id')?.value ?? null}
          title={`Print label for ${printAfter.name}`} onClose={() => { const it = printAfter; setPrintAfter(null); nav(`/items/${it.id}`); }} />
      )}
    </div>
  );
}

function FragmentRow({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return <><dt className={muted ? 'faint' : ''}>{label}</dt><dd>{value}</dd></>;
}
