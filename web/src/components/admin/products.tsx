'use client';
import {
  canReleaseCreation,
  pendingCreation,
  rememberCreation,
} from '../../lib/admin/creation-state';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ProductGallery } from './gallery';
import { clearGalleryRecovery } from '../../lib/admin/gallery-upload';
import { AdminNavigation } from './navigation';
import { adminRequest, ClientFailure } from '../../lib/admin/client';
import { productRequest, submissionGate } from '../../lib/admin/product-client';
import {
  catalogPage,
  summaryOf,
  mergeCatalog,
  nameChange,
  needsDeactivationConfirmation,
  type CatalogSummary,
  catalogProduct,
  fieldErrors,
  fieldsOf,
  newProduct,
  type CatalogProduct,
  type ProductFields,
} from '../../lib/admin/products';

export function Products({
  expiresAt,
  catalogScope,
  renderMedia,
  mediaEnabled = false,
  workspace = 'catalog',
  sharedWritesEnabled = false,
  embedded = false,
}: {
  expiresAt: number;
  embedded?: boolean;
  mediaEnabled?: boolean;
  workspace?: 'catalog' | 'shared' | 'photography';
  sharedWritesEnabled?: boolean;
  catalogScope?: string;
  renderMedia?: (
    product: CatalogProduct,
    onDirty: (dirty: boolean) => void,
  ) => ReactNode;
}) {
  const photography = workspace === 'photography';
  const shared = workspace === 'shared';
  const readOnly = photography || (shared && !sharedWritesEnabled);
  const storageKey =
    !readOnly && catalogScope ? 'bb-product-create:' + catalogScope : undefined;
  const [creationVisit, setCreationVisit] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [recovery, setRecovery] = useState('');
  useEffect(() => {
    if (storageKey) {
      try {
        setPending(pendingCreation(sessionStorage, storageKey));
      } catch {
        setRecovery(
          'Browser recovery storage is unavailable. Creation is disabled.',
        );
      }
    }
  }, [storageKey]);
  async function reconcile() {
    if (!pending) return;
    try {
      const r = await productRequest(
        '?creationKey=' + encodeURIComponent(pending),
      );
      if (!r.creation) {
        setRecovery(
          'Creation is not yet confirmed. Check again, or resume this same request with the original cookie details. A different completed payload will be rejected.',
        );
        return;
      }
      const original = catalogProduct(r.creation);
      const current = catalogProduct(
        (await productRequest('/' + original.productId)).product,
      );
      if (locked.current || Date.now() >= expiresAt) return;
      if (storageKey) sessionStorage.removeItem(storageKey);
      setPending(null);
      setRecovery('');
      setEditing(current);
      void load();
    } catch (e) {
      failure(e);
    }
  }
  const [products, setProducts] = useState<CatalogSummary[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [busy, setBusy] = useState(true),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(''),
    [loaded, setLoaded] = useState(''),
    [editing, setEditing] = useState<CatalogProduct | 'new' | null>(null),
    [notice, setNotice] = useState('');
  const controller = useRef<AbortController | null>(null),
    locked = useRef(false),
    dirty = useRef(false),
    galleryDirty = useRef(false);
  const onGalleryDirty = useCallback((value: boolean) => {
    galleryDirty.current = value;
  }, []);
  function failure(e: unknown) {
    if (e instanceof ClientFailure && [401, 403].includes(e.status)) {
      locked.current = true;
      dirty.current = false;
      controller.current?.abort();
      setProducts([]);
      setEditing(null);
      window.location.replace(
        '/admin/login?reason=' + (e.status === 403 ? 'forbidden' : 'expired'),
      );
      return;
    }
    setError(
      e instanceof ClientFailure
        ? e.message
        : 'Unable to reach product services. Try refreshing.',
    );
  }
  const load = useCallback(
    async (next?: string) => {
      controller.current?.abort();
      const c = new AbortController();
      controller.current = c;
      setBusy(true);
      setError('');
      try {
        const response = await productRequest(
          next ? '?cursor=' + encodeURIComponent(next) : '',
          'GET',
          undefined,
          c.signal,
          fetch,
          undefined,
          photography,
        );
        const page = catalogPage(response);
        if (c.signal.aborted || locked.current) return;
        setProducts((old) =>
          next ? mergeCatalog(old, page.products) : page.products,
        );
        setCursor(page.nextCursor);
        setLoaded(response.loadedAt);
      } catch (e) {
        if (!c.signal.aborted) failure(e);
      } finally {
        if (!c.signal.aborted) setBusy(false);
      }
    },
    [photography],
  );
  useEffect(() => {
    void load();
    const expire = () => {
      if (Date.now() >= expiresAt) {
        locked.current = true;
        controller.current?.abort();
        setProducts([]);
        setEditing(null);
        window.location.replace('/admin/login?reason=expired');
      }
    };
    const timer = setTimeout(expire, Math.max(0, expiresAt - Date.now()));
    const visible = () => {
      if (document.visibilityState === 'visible') expire();
    };
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    const leave = (e: BeforeUnloadEvent) => {
      if (
        (dirty.current || galleryDirty.current) &&
        !locked.current &&
        Date.now() < expiresAt
      ) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', leave);
    window.addEventListener('pageshow', restored);
    document.addEventListener('visibilitychange', visible);
    return () => {
      controller.current?.abort();
      clearTimeout(timer);
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('pageshow', restored);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [load, expiresAt]);
  function discard() {
    return (
      !(dirty.current || galleryDirty.current) ||
      window.confirm('Discard unsaved product or gallery changes?')
    );
  }
  async function select(id?: string) {
    if (!discard()) return;
    dirty.current = false;
    setEditing(null);
    setNotice('');
    setError('');
    if (!id) {
      setCreationVisit((v) => v + 1);
      setEditing('new');
      return;
    }
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    try {
      const p = catalogProduct(
        (
          await productRequest(
            '/' + id,
            'GET',
            undefined,
            c.signal,
            fetch,
            undefined,
            photography,
          )
        ).product,
      );
      if (p.productId !== id) throw new Error('Product identity mismatch');
      if (!c.signal.aborted && !locked.current) setEditing(p);
    } catch (e) {
      if (!c.signal.aborted) failure(e);
    } finally {
      if (!c.signal.aborted) setBusy(false);
    }
  }
  async function logout() {
    if (!discard()) return;
    try {
      clearGalleryRecovery(sessionStorage);
    } catch {
      /* New login context invalidates recovery. */
    }
    dirty.current = false;
    locked.current = true;
    controller.current?.abort();
    setProducts([]);
    setEditing(null);
    setBusy(true);
    try {
      const r = await adminRequest('logout');
      window.location.replace(
        '/admin/login?reason=' +
          (r.revocationConfirmed ? 'signed-out' : 'local-sign-out'),
      );
    } catch {
      setError('Sign-out could not be confirmed. Please try Sign out again.');
      setBusy(false);
    }
  }
  return (
    <div className={embedded ? 'embedded-products' : 'admin-shell'}>
      <a className="admin-skip" href="#admin-content">
        Skip to products
      </a>
      {!embedded && (
        <AdminNavigation
          current={photography ? 'photography' : 'products'}
          photography={workspace !== 'catalog'}
        />
      )}
      <main id="admin-content" className="admin-main" tabIndex={-1}>
        <header className="admin-heading">
          <div>
            <p className="admin-eyebrow">Your cookie collection</p>
            <h1>
              {embedded
                ? 'Products'
                : photography
                  ? 'Photography (Isolated)'
                  : shared
                    ? 'Products — Shared DEV'
                    : 'Products'}
            </h1>
            <p className="admin-muted">
              {photography
                ? 'Choose an isolated Product to manage its gallery. These images are not attached to shared DEV Products.'
                : readOnly
                  ? 'Shared DEV Product details are read-only while Product writes are protected. Price set per weekly menu.'
                  : 'Reusable cookie details. Price set per weekly menu.'}
            </p>
          </div>
          <div className="admin-actions">
            <button
              disabled={busy || saving || locked.current}
              onClick={() => {
                if (discard()) {
                  dirty.current = false;
                  setEditing(null);
                  setNotice('');
                  void load();
                }
              }}
            >
              Refresh
            </button>
            {!readOnly && (
              <button
                disabled={
                  busy ||
                  saving ||
                  locked.current ||
                  !!pending ||
                  !!recovery ||
                  !storageKey
                }
                onClick={() => void select()}
              >
                Add Cookie
              </button>
            )}
            {!embedded && (
              <button disabled={saving} onClick={() => void logout()}>
                Sign out
              </button>
            )}
          </div>
        </header>
        <div role="status" aria-live="polite">
          {busy ? (
            photography ? (
              'Loading isolated photography Products…'
            ) : readOnly ? (
              'Loading shared DEV Products…'
            ) : (
              'Loading products…'
            )
          ) : loaded ? (
            <>
              Last loaded:{' '}
              <time dateTime={loaded}>
                {new Intl.DateTimeFormat('en-US', {
                  dateStyle: 'medium',
                  timeStyle: 'medium',
                  timeZone: 'America/Denver',
                }).format(new Date(loaded))}
              </time>{' '}
              (America/Denver)
            </>
          ) : null}
          {notice && <p>{notice}</p>}
        </div>
        {error && (
          <p className="admin-card admin-error" role="alert">
            {readOnly &&
              (photography
                ? 'Isolated photography: '
                : 'Shared DEV Products: ')}
            {error}
          </p>
        )}
        {pending && !editing && (
          <section className="admin-card" role="status">
            <p>
              A previous cookie creation needs confirmation before another can
              begin. {recovery}
            </p>
            {!shared && (
              <button onClick={() => void reconcile()} disabled={busy}>
                Check creation result
              </button>
            )}
            {shared && (
              <p>
                Resume with the original cookie details. The saved request key
                prevents duplicate creation.
              </p>
            )}
            <button
              disabled={busy}
              onClick={() => {
                setEditing('new');
                setRecovery('');
              }}
            >
              Resume same creation
            </button>
          </section>
        )}
        {recovery && !pending && <p role="alert">{recovery}</p>}
        {shared && readOnly && editing && editing !== 'new' && (
          <section className="admin-card" aria-label="Shared Product details">
            <h2>{editing.name}</h2>
            <p>{editing.description}</p>
            <dl>
              <dt>Status</dt>
              <dd>{editing.active ? 'Active' : 'Inactive'}</dd>
              <dt>Slug</dt>
              <dd>{editing.slug}</dd>
              <dt>Ingredients</dt>
              <dd>{editing.ingredients.join(', ') || 'None listed'}</dd>
              <dt>Allergens</dt>
              <dd>{editing.allergens.join(', ') || 'None listed'}</dd>
            </dl>
          </section>
        )}
        {!readOnly && editing && (
          <ProductEditor
            shared={shared}
            pendingIdentity={pending}
            storageKey={storageKey}
            onPending={setPending}
            onBusy={setSaving}
            onUnauthorized={failure}
            key={
              editing === 'new'
                ? 'new' + creationVisit
                : editing.productId + editing.updatedAt
            }
            product={editing === 'new' ? undefined : editing}
            onDirty={(v) => {
              dirty.current = v;
            }}
            onClose={() => {
              if (discard()) {
                dirty.current = false;
                setEditing(null);
              }
            }}
            onSaved={(p) => {
              if (locked.current || Date.now() >= expiresAt) return;
              dirty.current = false;
              setEditing(p);
              setProducts((old) => [
                summaryOf(p),
                ...old.filter((x) => x.productId !== p.productId),
              ]);
              setNotice('Cookie saved.');
            }}
          />
        )}
        {(!shared || mediaEnabled) &&
          editing &&
          editing !== 'new' &&
          (renderMedia ? (
            renderMedia(editing, onGalleryDirty)
          ) : (
            <ProductGallery
              mediaEnabled={mediaEnabled}
              scope={shared ? 'shared' : 'isolated'}
              key={
                (shared ? 'shared:' : 'isolated:') +
                editing.productId +
                ':' +
                expiresAt
              }
              recoveryScope={
                catalogScope
                  ? (shared
                      ? 'shared-photography:'
                      : photography
                        ? 'isolated-photography:'
                        : '') +
                    catalogScope +
                    ':' +
                    expiresAt
                  : undefined
              }
              productId={editing.productId}
              name={editing.name}
              onDirty={onGalleryDirty}
            />
          ))}
        {!busy && !error && loaded && !products.length && (
          <section className="admin-card">
            <h2>{cursor ? 'No products on this page' : 'No cookies yet'}</h2>
            <p>
              {cursor
                ? 'Other catalog records were scanned. Continue to look for products.'
                : readOnly
                  ? photography
                    ? 'No isolated Products are available for photography.'
                    : 'No shared Products are available.'
                  : 'Add your first cookie to start the reusable catalog. New cookies are not assigned to a Drop automatically.'}
            </p>
          </section>
        )}
        <div className="admin-products">
          {products.map((p) => (
            <article className="admin-card" key={p.productId}>
              <p className="admin-eyebrow">
                {p.active ? 'Active' : 'Inactive'}
              </p>
              <h2>
                {p.name}
                {p.nameTruncated ? '…' : ''}
              </h2>
              <p className="admin-description">
                {p.description || 'No description provided.'}
                {p.descriptionTruncated ? '…' : ''}
              </p>
              <p className="admin-muted">Price set per weekly menu</p>
              <button
                disabled={busy || saving || locked.current}
                onClick={() => void select(p.productId)}
                aria-label={
                  (photography
                    ? 'Select isolated Product '
                    : readOnly
                      ? 'View '
                      : 'Edit ') + p.name
                }
              >
                {photography
                  ? 'Select for photography'
                  : readOnly
                    ? 'View details'
                    : 'View / Edit'}
              </button>
            </article>
          ))}
        </div>
        {cursor && (
          <button
            disabled={busy || saving || locked.current}
            onClick={() => void load(cursor)}
          >
            Load more products
          </button>
        )}
      </main>
    </div>
  );
}

export function ProductEditor({
  product,
  onSaved,
  onClose,
  onDirty,
  onBusy,
  onUnauthorized,
  storageKey,
  pendingIdentity,
  onPending,
  shared = false,
}: {
  shared?: boolean;
  storageKey?: string;
  pendingIdentity?: string | null;
  onPending?: (key: string | null) => void;
  product?: CatalogProduct;
  onSaved: (p: CatalogProduct) => void;
  onClose: () => void;
  onDirty: (v: boolean) => void;
  onBusy?: (v: boolean) => void;
  onUnauthorized?: (e: ClientFailure) => void;
}) {
  const initial = product
    ? fieldsOf(product)
    : { ...newProduct, ...(shared ? { active: true } : {}) };
  const [fields, setFields] = useState<ProductFields>(initial),
    [ingredients, setIngredients] = useState(initial.ingredients.join('\n')),
    [allergens, setAllergens] = useState(initial.allergens.join('\n')),
    [errors, setErrors] = useState<
      Partial<Record<keyof ProductFields, string>>
    >({}),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [uncertain, setUncertain] = useState(false),
    [advanced, setAdvanced] = useState(false),
    [manualSlug, setManualSlug] = useState(false);
  const requestIdentity = useRef<string | null>(pendingIdentity ?? null);
  const submitted = useRef<ProductFields | null>(null);
  const mustReconcile = useRef(!!pendingIdentity);
  const gate = useRef(submissionGate()),
    alive = useRef(true),
    heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    alive.current = true;
    if (!product) requestIdentity.current ??= crypto.randomUUID();
    heading.current?.focus();
    return () => {
      alive.current = false;
    };
  }, [product]);
  useEffect(() => {
    onBusy?.(busy);
    return () => onBusy?.(false);
  }, [busy, onBusy]);
  const changed =
    JSON.stringify(fields) !== JSON.stringify(initial) ||
    ingredients !== initial.ingredients.join('\n') ||
    allergens !== initial.allergens.join('\n');
  useEffect(() => {
    onDirty(changed);
  }, [changed, onDirty]);
  function update(key: keyof ProductFields, value: string | boolean) {
    if (key === 'slug') setManualSlug(true);
    setFields((old) =>
      key === 'name'
        ? nameChange(old, String(value), !product && !manualSlug)
        : { ...old, [key]: value },
    );
  }
  async function submit() {
    await gate.current(async () => {
      if (uncertain && product) return;
      // Preserve unchanged arrays exactly; split only edited text into explicit entries.
      const parse = (value: string) =>
        value === '' ? [] : value.split('\n').map((x) => x.trim());
      const data = submitted.current ?? {
        ...fields,
        ingredients:
          ingredients === initial.ingredients.join('\n')
            ? initial.ingredients
            : parse(ingredients),
        allergens:
          allergens === initial.allergens.join('\n')
            ? initial.allergens
            : parse(allergens),
      };
      const invalid = fieldErrors(data);
      setErrors(invalid);
      if (Object.keys(invalid).length) {
        if (invalid.slug) setAdvanced(true);
        setMessage('Check the highlighted fields.');
        return;
      }
      if (
        !shared &&
        needsDeactivationConfirmation(product, data) &&
        !window.confirm(
          'Deactivate this cookie? It may immediately disappear from assigned live Drops and become unavailable for cart updates. Inventory and historical orders are not deleted. Reactivating can restore visibility where its Drop association remains active.',
        )
      )
        return;
      setBusy(true);
      setMessage('');
      try {
        if (!product) {
          if (!storageKey) throw new Error('Recovery scope unavailable');
          requestIdentity.current ??= crypto.randomUUID();
          rememberCreation(sessionStorage, storageKey, requestIdentity.current);
          onPending?.(requestIdentity.current);
          submitted.current = data;
        }
        const r = await productRequest(
          product ? '/' + product.productId : '',
          product ? 'PUT' : 'POST',
          { ...data, ...(product ? { revision: product.updatedAt } : {}) },
          undefined,
          fetch,
          product ? undefined : requestIdentity.current!,
        );
        let saved = catalogProduct(r.product);
        if (!product) {
          mustReconcile.current = true;
          saved = catalogProduct(
            (await productRequest('/' + saved.productId)).product,
          );
          if (storageKey) sessionStorage.removeItem(storageKey);
          onPending?.(null);
        }
        if (alive.current) onSaved(saved);
      } catch (e) {
        if (!alive.current) return;
        if (e instanceof ClientFailure && [401, 403].includes(e.status)) {
          if (onUnauthorized) onUnauthorized(e);
          else {
            onDirty(false);
            window.location.replace('/admin/login?reason=expired');
          }
          return;
        }
        const ambiguous =
          !(e instanceof ClientFailure) ||
          (e.status >= 500 && e.code !== 'PRODUCT_WRITES_NOT_READY');
        if (ambiguous) mustReconcile.current = true;
        if (
          !product &&
          e instanceof ClientFailure &&
          canReleaseCreation(mustReconcile.current, e.code)
        ) {
          submitted.current = null;
          if (storageKey) sessionStorage.removeItem(storageKey);
          onPending?.(null);
        }
        setUncertain(
          ambiguous ||
            (!product && mustReconcile.current) ||
            (!!product && e instanceof ClientFailure && e.status === 409),
        );
        setMessage(
          ambiguous
            ? product
              ? 'Save outcome is unknown. Close this form and refresh the catalog before attempting another save.'
              : shared
                ? 'Creation is not confirmed. Retry uses the same request and details. After a reload, resume this creation with the original details.'
                : 'Creation is not confirmed. Retry uses the same request and details. If you leave this page, check the creation result before starting another cookie.'
            : e instanceof ClientFailure
              ? e.message
              : 'Save failed.',
        );
      } finally {
        if (alive.current) setBusy(false);
      }
    });
  }
  return (
    <section
      className="admin-card admin-product-editor"
      aria-labelledby="product-editor-title"
    >
      <h2 id="product-editor-title" ref={heading} tabIndex={-1}>
        {product ? 'Edit cookie' : 'Add Cookie'}
      </h2>
      <p className="admin-muted">
        {changed ? 'Unsaved changes' : 'No unsaved changes'} · Price set per
        weekly menu.{!shared && ' Gallery changes are saved separately below.'}
      </p>
      {product && (
        <details>
          <summary>Technical details</summary>
          <p>Product ID: {product.productId}</p>
        </details>
      )}
      <form
        method="post"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={busy || uncertain}>
          {(['name', 'description'] as const).map((key) => (
            <label key={key} htmlFor={'product-' + key}>
              {key === 'name' ? 'Cookie name' : 'Description'}
              {key === 'description' ? (
                <textarea
                  id={'product-' + key}
                  value={fields[key]}
                  onChange={(e) => update(key, e.target.value)}
                />
              ) : (
                <input
                  id={'product-' + key}
                  value={fields[key]}
                  required
                  aria-invalid={!!errors[key]}
                  aria-describedby={errors[key] ? 'error-' + key : undefined}
                  onChange={(e) => update(key, e.target.value)}
                />
              )}{' '}
              {errors[key] && (
                <span id={'error-' + key} className="admin-field-error">
                  {errors[key]}
                </span>
              )}
            </label>
          ))}
          <details
            open={advanced}
            onToggle={(e) => setAdvanced(e.currentTarget.open)}
          >
            <summary>Advanced Details</summary>
            <label htmlFor="product-slug">
              Slug
              <input
                id="product-slug"
                value={fields.slug}
                aria-invalid={!!errors.slug}
                aria-describedby="slug-help error-slug"
                onChange={(e) => update('slug', e.target.value)}
              />
            </label>
            <p id="slug-help" className="admin-muted">
              A short system label generated from the cookie name. You usually
              do not need to change it. Saved labels stay unchanged when
              renaming a cookie. This is not a product web address. Each saved
              cookie reserves its slug, including inactive cookies.
            </p>
            {errors.slug && (
              <span id="error-slug" className="admin-field-error">
                {errors.slug}
              </span>
            )}
          </details>
          {(['ingredients', 'allergens'] as const).map((key) => (
            <label key={key} htmlFor={'product-' + key}>
              {key === 'ingredients' ? 'Ingredients' : 'Allergens'} (one per
              line)
              <textarea
                id={'product-' + key}
                value={key === 'ingredients' ? ingredients : allergens}
                aria-invalid={!!errors[key]}
                aria-describedby={errors[key] ? 'error-' + key : undefined}
                onChange={(e) =>
                  (key === 'ingredients' ? setIngredients : setAllergens)(
                    e.target.value,
                  )
                }
              />
              {errors[key] && (
                <span id={'error-' + key} className="admin-field-error">
                  {errors[key]}
                </span>
              )}
            </label>
          ))}
          <label htmlFor="product-active">
            Catalog status
            <select
              id="product-active"
              disabled={shared && !!product}
              value={fields.active ? 'active' : 'inactive'}
              onChange={(e) => update('active', e.target.value === 'active')}
            >
              <option value="inactive">Inactive</option>
              <option value="active">Active</option>
            </select>
          </label>
          <p className="admin-muted">
            {shared
              ? product
                ? 'This cookie keeps its current catalog status. Edit its reusable details here.'
                : 'Choose the initial status before saving. Active cookies can be added to a weekly menu. Existing cookie status is fixed.'
              : 'Deactivating a cookie may immediately hide it from assigned live Drops and prevent cart updates containing it. Reactivating can restore visibility where its Drop association remains active. Inventory and historical orders are not deleted. Saving does not assign it to a Drop or change inventory.'}
          </p>
        </fieldset>
        {message && <p role="alert">{message}</p>}
        <div className="admin-actions">
          <button
            type="submit"
            disabled={
              busy || (uncertain && !!product) || (!!product && !changed)
            }
          >
            {busy
              ? 'Saving…'
              : uncertain && !product
                ? 'Retry same creation'
                : 'Save cookie'}
          </button>
          <button type="button" disabled={busy} onClick={onClose}>
            Close
          </button>
        </div>
      </form>
    </section>
  );
}
