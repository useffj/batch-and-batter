/* eslint-disable @next/next/no-img-element -- The loopback Vite preview has no Next image optimizer. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Products } from '../admin/products';
import { ProductGallery } from '../admin/gallery';
import type { CatalogProduct } from '../../lib/admin/products';
import {
  BakeryContext,
  useBakery,
  type BakeryRuntime,
} from '../../lib/preorder/runtime';
import { bagKey, restoreBag, type SavedBag } from '../../lib/preorder/bag';
import type { Menu, Preorder, Quote } from '../../lib/preorder/contracts';
import type { PreorderDraft } from '../../lib/preorder/contracts';
import type { ProductionReport } from '../../lib/preorder/contracts';
type Receipt = {
  recipient: string;
  reference: string;
  subject: string;
  items: Quote['items'];
  pickup: Quote['pickup'];
  quantity: number;
  totalCents: number;
  delivery: string;
};
export type Order = Omit<Preorder, 'accessHash' | 'fingerprint'> & {
  confirmation?: Receipt;
  fulfillment?: { status: string; at: string };
};
type Shop = {
  menu: Menu | null;
  status: string;
  now: number;
  acceptanceSchedule?: { opensAt: string; closesAt: string } | null;
};
type State = Shop & {
  draft: PreorderDraft | null;
  products: (CatalogProduct & { photos: { mediaId: string; alt: string }[] })[];
  capacity: {
    revision: number;
    limit: number;
    paid: number;
    pending: number;
    retained: number;
    remaining: number;
    percent: number;
    warning: boolean;
    paused: boolean;
  } | null;
  orders: Order[];
  report: ProductionReport;
};
type Checkout = {
  input: {
    bag: { menuId: string; checkoutId: string; items: SavedBag['items'] };
    pickupDate: string;
    quoteId: string;
    customer: {
      name: string;
      email: string;
      phone: string;
      smsTransactionalConsent: boolean;
    };
    accessToken: string;
  };
  order?: Order;
};
const checkoutKey = 'bb-integrated-checkout-v1';
const money = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    n / 100,
  );
const day = (d: string) =>
  new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'America/Denver',
  }).format(new Date(d + 'T12:00:00Z'));
const hour = (s: string) =>
  new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date('2000-01-01T' + s + ':00Z'));
const instantLabel = (instant: string) =>
  new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Denver',
    timeZoneName: 'short',
  }).format(new Date(instant));
export function orderingDeadlineLabel(menu: Menu | null, closed: boolean) {
  if (menu?.acceptance)
    return (
      (closed
        ? 'Private test orders closed '
        : 'Private test order deadline: ') + instantLabel(menu.closesAt)
    );
  return closed
    ? 'Orders closed Wednesday at 9 PM'
    : 'Order by Wednesday at 9 PM';
}
const noticeText =
  'This product was produced in a home kitchen that is not subject to state licensure or inspection. This product is not intended for resale.';
const copy: Record<string, [string, string]> = {
  OPEN: ["This week's batch.", 'Freshly baked. Made to order.'],
  FULLY_BOOKED: [
    'Our ovens are fully booked.',
    "You've kept us busy! We've reached our baking capacity for this week's batch.",
  ],
  PAYMENTS_PENDING: [
    'A little pause at the oven.',
    'Other customers are finishing their payments. Availability may change—please check back shortly.',
  ],
  PAUSED: [
    'Taking a little breather.',
    'Preorders are temporarily paused. This week’s flavors are still here to browse.',
  ],
  CLOSED: [
    'This batch is in the making.',
    'Preorders have closed for this week. A fresh selection arrives Monday.',
  ],
  NOT_OPEN: [
    'Something sweet is coming.',
    'Our next weekly menu opens Monday.',
  ],
  UNPUBLISHED: [
    'Something sweet is coming.',
    'We’re putting the finishing touches on our next menu.',
  ],
};
function Brand() {
  return (
    <div className="brand">
      Batch <span>&</span> Batter<small>COOKIE CO.</small>
    </div>
  );
}
function Quantity({
  name,
  value,
  onChange,
  disabled,
}: {
  name: string;
  value: number;
  onChange: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="quantity">
      <button
        type="button"
        disabled={disabled || value === 0}
        aria-label={'Remove one ' + name}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <input
        type="number"
        min={0}
        step={1}
        max={1000000}
        value={value}
        disabled={disabled}
        aria-label={name + ' quantity'}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isSafeInteger(n) && n >= 0 && n <= 1000000) onChange(n);
        }}
      />
      <button
        type="button"
        disabled={disabled}
        aria-label={'Add one ' + name}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}
function Notice() {
  return <p className="cottage-notice">{noticeText}</p>;
}
function Gallery({
  product,
  onDirty,
}: {
  product: CatalogProduct;
  onDirty: (dirty: boolean) => void;
}) {
  const { mediaCall, imageTransfer, productImage } = useBakery();
  return (
    <ProductGallery
      key={product.productId}
      productId={product.productId}
      name={product.name}
      onDirty={onDirty}
      mediaEnabled
      scope="shared"
      recoveryScope="weekly-shared-products"
      call={mediaCall}
      transfer={imageTransfer}
      renderImage={(id, alt) => (
        <img
          src={productImage(product.productId, id)}
          alt={alt}
          className="gallery-image"
        />
      )}
    />
  );
}
function simulationClock(state: State) {
  if (!state.menu) return 'TUESDAY';
  if (state.now >= Date.parse(state.menu.pickups[1].date + 'T20:00:00Z'))
    return 'SATURDAY';
  if (state.now >= Date.parse(state.menu.pickups[0].date + 'T20:00:00Z'))
    return 'FRIDAY';
  return state.now >= Date.parse(state.menu.closesAt) ? 'DEADLINE' : 'TUESDAY';
}
export function IntegratedBakery({ runtime }: { runtime: BakeryRuntime }) {
  return (
    <BakeryContext.Provider value={runtime}>
      <BakeryView />
    </BakeryContext.Provider>
  );
}
function BakeryView() {
  const {
    api,
    productImage,
    local,
    initialView,
    payment,
    expiresAt: sessionExpires,
  } = useBakery();
  const [data, setData] = useState<State | null>(null),
    [shop, setShop] = useState<Shop | null>(null),
    [view, setView] = useState<string>(initialView ?? 'Bakery dashboard'),
    [section, setSection] = useState('Weekly Menu'),
    [preview, setPreview] = useState<Menu | null>(null),
    [bag, setBag] = useState<SavedBag | null>(null),
    [checkout, setCheckout] = useState<Checkout | null>(null),
    [bagOpen, setBagOpen] = useState(false),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [initialized, setInitialized] = useState(false),
    [clock, setClock] = useState('TUESDAY'),
    [expiresAt] = useState(() => sessionExpires ?? Date.now() + 8 * 3600000);
  const working = useRef(false),
    dialog = useRef<HTMLElement>(null),
    refreshSequence = useRef(0);
  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    const [admin, publicState] = await Promise.all([
      api<State>('admin/state'),
      api<Shop>('shop'),
    ]);
    if (sequence === refreshSequence.current) {
      setData(admin);
      setShop(publicState);
      setClock(simulationClock(admin));
    }
    return admin;
  }, [api]);
  const remember = (value: Checkout | null) => {
    if (value) sessionStorage.setItem(checkoutKey, JSON.stringify(value));
    else sessionStorage.removeItem(checkoutKey);
    setCheckout(value);
  };
  const run = async (fn: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      const text =
        e instanceof Error ? e.message : 'The request could not be confirmed.';
      setMessage(
        (
          {
            VALIDATION_ERROR: 'Check your contact details and required fields.',
            FULLY_BOOKED: 'This week’s batch is fully booked.',
            QUANTITY_UNAVAILABLE:
              'That quantity is unavailable. Please reduce your bag and try again.',
            PAYMENTS_PENDING:
              'Other payments are using the remaining availability. Please check back.',
            PAUSED: 'Ordering is temporarily paused.',
            CLOSED: 'The ordering deadline for this menu has passed.',
            SELECT_THREE_TO_FIVE_FLAVORS:
              'Choose three to five flavors before previewing or publishing.',
            PRODUCT_PHOTOGRAPH_REQUIRED:
              'Every selected cookie needs an approved photograph.',
            PRODUCT_UNAVAILABLE:
              'Select active Products from your cookie collection.',
            REVISION_CONFLICT:
              'This record changed. Refresh before saving again.',
            CURRENT_WEEK_STILL_OPEN:
              'The current weekly menu is still open. Prepare next week’s draft now and publish after closing.',
            ORDER_NOT_PAID:
              'Only a confirmed paid order can be marked collected.',
            QUOTE_STALE:
              'Your menu or price changed. Refresh the bag before continuing.',
          } as Record<string, string>
        )[text] ??
          (text.startsWith('[')
            ? 'Check the dates, times, prices and required fields.'
            : text),
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [admin, publicState] = await Promise.all([
          api<State>('admin/state'),
          api<Shop>('shop'),
        ]);
        if (!alive) return;
        setData(admin);
        setShop(publicState);
        setClock(simulationClock(admin));
        if (publicState.menu) {
          const restored = restoreBag(
            localStorage.getItem(bagKey),
            publicState.menu,
            publicState.now,
          );
          setBag(restored.bag);
          if (restored.expired)
            setMessage(
              'Your previous bag has expired. Choose from the current weekly menu.',
            );
        }
        const raw = sessionStorage.getItem(checkoutKey);
        if (raw) {
          const saved = JSON.parse(raw) as Checkout;
          if (
            !/^[a-f0-9]{64}$/.test(saved.input?.accessToken ?? '') ||
            !saved.input.bag?.menuId
          )
            throw Error('Stored checkout recovery is unavailable.');
          setCheckout(saved);
          setBagOpen(true);
          if (saved.order) {
            const o = await api<Order>('order', {
              menuId: saved.input.bag.menuId,
              orderId: saved.order.orderId,
              accessToken: saved.input.accessToken,
            });
            if (alive) {
              const recovered = { ...saved, order: o };
              sessionStorage.setItem(checkoutKey, JSON.stringify(recovered));
              setCheckout(recovered);
              if (o.state === 'PAID') setBag(null);
            }
          }
        }
        setInitialized(true);
      } catch (e) {
        if (alive)
          setMessage(
            e instanceof Error ? e.message : 'Bakery services unavailable.',
          );
      }
    })();
    return () => {
      alive = false;
    };
  }, [api]);
  useEffect(() => {
    if (!initialized) return;
    let alive = true;
    const timer = window.setInterval(() => {
      if (!working.current && document.visibilityState === 'visible')
        void refresh().catch(() => {
          if (alive)
            setMessage(
              'Updates are temporarily unavailable. Check again before starting a new order.',
            );
        });
    }, 10000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [initialized, refresh]);
  useEffect(() => {
    if (!initialized) return;
    try {
      if (bag) localStorage.setItem(bagKey, JSON.stringify(bag));
      else localStorage.removeItem(bagKey);
    } catch {
      setMessage('Your browser cannot save this bag between visits.');
    }
  }, [bag, initialized]);
  useEffect(() => {
    if (!bagOpen) return;
    const previous = document.activeElement as HTMLElement | null,
      panel = dialog.current;
    panel?.querySelector<HTMLButtonElement>('button')?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBagOpen(false);
      if (e.key === 'Tab' && panel) {
        const elements = [
          ...panel.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]',
          ),
        ];
        const first = elements[0],
          last = elements.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      previous?.focus();
    };
  }, [bagOpen]);
  if (!data || !shop)
    return (
      <main className="loading">
        <Brand />
        <p role="status">{message || 'Preparing your bakery…'}</p>
      </main>
    );
  const menu = preview ?? shop.menu,
    status = preview ? 'OPEN' : shop.status,
    hero =
      menu?.acceptance && status === 'NOT_OPEN'
        ? [
            copy.NOT_OPEN[0],
            'This private test menu opens ' + instantLabel(menu.opensAt) + '.',
          ]
        : menu?.acceptance && status === 'CLOSED'
          ? [copy.CLOSED[0], 'The private ordering window has ended.']
          : (copy[status] ?? copy.UNPUBLISHED),
    count = bag?.items.reduce((n, i) => n + i.quantity, 0) ?? 0,
    subtotal =
      bag?.items.reduce(
        (n, i) =>
          n +
          i.quantity *
            (menu?.products.find((p) => p.productId === i.productId)
              ?.priceCents ?? 0),
        0,
      ) ?? 0;
  const pending =
    !!checkout &&
    (!checkout.order ||
      ['PENDING', 'REFUND_REQUIRED'].includes(checkout.order.state));
  const setQuantity = (productId: string, quantity: number) => {
    if (!menu) return;
    setBag((b) => ({
      menuId: menu.menuId,
      checkoutId: crypto.randomUUID(),
      expiresAt: menu.closesAt,
      items: [
        ...(b?.menuId === menu.menuId ? b.items : []).filter(
          (i) => i.productId !== productId,
        ),
        ...(quantity ? [{ productId, quantity }] : []),
      ],
    }));
  };
  const resume = async () => {
    if (!checkout) return;
    const o = await api<Order>('begin', checkout.input);
    remember({ ...checkout, order: o });
    await refresh();
  };
  const result = async (outcome: string) => {
    if (!checkout?.order) return;
    const o = await api<Order>('simulate', {
      menuId: checkout.input.bag.menuId,
      orderId: checkout.order.orderId,
      accessToken: checkout.input.accessToken,
      outcome,
    });
    remember({ ...checkout, order: o });
    if (o.state === 'PAID') setBag(null);
    await refresh();
  };
  const start = async (form: FormData) => {
    if (!bag || !menu) return;
    const inputBag = {
        menuId: bag.menuId,
        checkoutId: bag.checkoutId,
        items: bag.items,
      },
      pickupDate = String(form.get('pickup'));
    const q = await api<Quote>('quote', { bag: inputBag, pickupDate });
    const input = {
      bag: inputBag,
      pickupDate,
      quoteId: q.quoteId,
      customer: {
        name: String(form.get('name')),
        email: String(form.get('email')),
        phone: String(form.get('phone')),
        smsTransactionalConsent: false,
      },
      accessToken: Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
        x.toString(16).padStart(2, '0'),
      ).join(''),
    };
    if (
      !input.customer.name.trim() ||
      !/^\+?[0-9 ()-]+$/.test(input.customer.phone)
    )
      throw Error('Please enter your name and a valid phone number.');
    const digits = input.customer.phone.replace(/[^0-9]/g, '');
    input.customer.phone = input.customer.phone.startsWith('+')
      ? '+' + digits
      : digits.length === 10
        ? '+1' + digits
        : '+' + digits;
    if (!/^\+[1-9]\d{7,14}$/.test(input.customer.phone))
      throw Error(
        'Please enter a valid phone number, including country code if outside the US.',
      );
    remember({ input });
    try {
      const o = await api<Order>('begin', input);
      remember({ input, order: o });
      await refresh();
    } catch (e) {
      const text = e instanceof Error ? e.message : '';
      if (
        [
          'VALIDATION_ERROR',
          'FULLY_BOOKED',
          'QUANTITY_UNAVAILABLE',
          'PAYMENTS_PENDING',
          'PAUSED',
          'CLOSED',
          'QUOTE_STALE',
          'BAG_MENU_EXPIRED',
          'PRODUCT_UNAVAILABLE',
          'PICKUP_UNAVAILABLE',
          'UNPUBLISHED',
          'NOT_OPEN',
          'PAYMENT_ADMISSION_CLOSED',
        ].includes(text)
      )
        remember(null);
      throw e;
    }
  };
  const navigate = (s: string) => {
    setSection(s);
    setPreview(null);
    void run(async () => {
      await refresh();
    });
  };
  const exportCsv = () =>
    void run(async () => {
      const csv = await api<string>('admin/csv');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' }),
        url = URL.createObjectURL(blob),
        link = document.createElement('a');
      link.href = url;
      link.download = 'weekly-production.csv';
      link.click();
      URL.revokeObjectURL(url);
    });
  return (
    <div className="weekly integrated">
      {local ? (
        <div className="preview-bar" inert={bagOpen}>
          <span>
            LOCAL BAKERY · Illustrative photos · Simulated payments · No real
            orders
          </span>
          <label>
            <span className="sr-only">Preview view</span>
            <select
              value={view}
              onChange={(e) => {
                setView(e.target.value);
                setPreview(null);
                void run(async () => {
                  await refresh();
                });
              }}
            >
              <option>Bakery dashboard</option>
              <option>Storefront</option>
            </select>
          </label>
          <label>
            <span className="sr-only">Local test clock</span>
            <select
              value={clock}
              disabled={busy || !data.menu}
              onChange={(e) => {
                const value = e.target.value;
                void run(async () => {
                  await api('admin/clock', { time: value });
                  setClock(value);
                  await refresh();
                });
              }}
            >
              <option value="TUESDAY">Tuesday · open hours</option>
              <option value="DEADLINE">Wednesday · deadline</option>
              <option value="FRIDAY">Friday · pickup</option>
              <option value="SATURDAY">Saturday · pickup</option>
            </select>
          </label>
        </div>
      ) : (
        <div className="preview-bar" inert={bagOpen}>
          <span>
            PRIVATE BAKERY TEST · Stripe test payments · No customer orders
          </span>
          <a href={view === 'Storefront' ? '/admin/preorder' : '/preorder'}>
            {view === 'Storefront'
              ? 'Bakery dashboard'
              : 'Visit test storefront'}
          </a>
        </div>
      )}
      {data.acceptanceSchedule && (
        <div className="notice" inert={bagOpen}>
          <strong>Private acceptance menu.</strong> Opens{' '}
          {instantLabel(data.acceptanceSchedule.opensAt)}. Closes{' '}
          {instantLabel(data.acceptanceSchedule.closesAt)}. The bakery&apos;s
          regular deadline remains Wednesday at 9 PM Denver time.
        </div>
      )}
      <header className="masthead" inert={bagOpen}>
        <Brand />
        {view === 'Storefront' ? (
          <>
            <a href="#flavors">This week’s menu</a>
            <button
              className="bag-button"
              onClick={() => setBagOpen(true)}
              aria-label={
                'Shopping bag, ' +
                count +
                (count === 1 ? ' cookie' : ' cookies')
              }
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 8h14l1 13H4L5 8Zm3 0V6a4 4 0 0 1 8 0v2" />
              </svg>
              Bag <span>{count}</span>
            </button>
          </>
        ) : (
          <span className="owner-label">Your bakery, at a glance.</span>
        )}
      </header>
      {message && (
        <div className="notice" role="alert">
          {message}
          <button aria-label="Dismiss message" onClick={() => setMessage('')}>
            ×
          </button>
        </div>
      )}
      {view === 'Storefront' ? (
        <>
          <main inert={bagOpen}>
            {preview && (
              <div className="notice">
                Menu preview · Not yet published{' '}
                <button
                  onClick={() => {
                    setPreview(null);
                    setView('Bakery dashboard');
                  }}
                >
                  Back to weekly menu
                </button>
              </div>
            )}
            <section
              className={'hero ' + (status === 'OPEN' ? '' : 'hero-status')}
            >
              <div className="hero-copy">
                <div className="eyebrow">
                  SMALL BATCHES. BIG COOKIES. · DENVER, CO
                </div>
                <h1>{hero[0]}</h1>
                <p className="lead">{hero[1]}</p>
                {status === 'FULLY_BOOKED' && (
                  <p>
                    A fresh selection of cookies arrives Monday. We&apos;ll see
                    you then.
                  </p>
                )}
                <div className="schedule">
                  <span>
                    {orderingDeadlineLabel(menu, status === 'CLOSED')}
                  </span>
                  <span>Pickup Friday & Saturday</span>
                  {menu && status === 'NOT_OPEN' && (
                    <span>
                      Opening{' '}
                      {new Intl.DateTimeFormat('en-US', {
                        weekday: 'long',
                        hour: 'numeric',
                        minute: '2-digit',
                        timeZone: 'America/Denver',
                      }).format(new Date(menu.opensAt))}{' '}
                      Denver time
                    </span>
                  )}
                </div>
                <a className="primary" href="#flavors">
                  {status === 'OPEN'
                    ? 'Explore this week’s flavors'
                    : "View this week's flavors"}
                </a>
                <small>Six-ounce cookies. Baked for your weekend.</small>
              </div>
              <div className="hero-photo">
                <img
                  src={
                    local ? '/illustration.png' : '/preorder-illustration.png'
                  }
                  alt="Illustrative thick chocolate chip cookies; actual bakery photographs pending"
                />
                <span>ILLUSTRATIVE PHOTOGRAPHY</span>
              </div>
            </section>
            <section className="flavors" id="flavors">
              <div className="section-heading">
                <div>
                  <div className="eyebrow">THE WEEKLY SELECTION</div>
                  <h2>Meet your new favorites.</h2>
                </div>
                <p>
                  A little crisp. A soft center.
                  <br />A whole lot to look forward to.
                </p>
              </div>
              {menu ? (
                <div className="product-grid">
                  {menu.products.map((p) => (
                    <article className="cookie-card" key={p.productId}>
                      <div className="product-art">
                        {p.photos?.[0] && (
                          <img
                            src={productImage(
                              p.productId,
                              p.photos[0].mediaId,
                              preview ? undefined : menu.menuId,
                            )}
                            alt={p.photos[0].alt}
                          />
                        )}
                        <span className="size">6 OZ · ILLUSTRATIVE PHOTO</span>
                      </div>
                      <div className="product-heading">
                        <h3>{p.name}</h3>
                        <span>{money(p.priceCents)}</span>
                      </div>
                      <p>{p.description}</p>
                      <details>
                        <summary>Ingredients & allergens</summary>
                        <p>
                          {p.ingredients.join(', ')}.<br />
                          <strong>Contains: {p.allergens.join(', ')}.</strong>
                        </p>
                        <small>
                          Illustrative recipe. Final ingredients and labels
                          require owner verification.
                        </small>
                        {(p.photos?.length ?? 0) > 1 && (
                          <div className="extra-photos">
                            {p.photos!.slice(1).map((i) => (
                              <img
                                key={i.mediaId}
                                src={productImage(
                                  p.productId,
                                  i.mediaId,
                                  preview ? undefined : menu.menuId,
                                )}
                                alt={i.alt}
                              />
                            ))}
                          </div>
                        )}
                      </details>
                      <div className="product-bottom">
                        <span>Made for your weekend.</span>
                        <Quantity
                          name={p.name}
                          value={
                            bag?.menuId === menu.menuId
                              ? (bag.items.find(
                                  (i) => i.productId === p.productId,
                                )?.quantity ?? 0)
                              : 0
                          }
                          onChange={(n) => setQuantity(p.productId, n)}
                          disabled={
                            !!preview || busy || pending || status !== 'OPEN'
                          }
                        />
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p>
                  Our next menu is being prepared. Check back when it opens.
                </p>
              )}
              <Notice />
            </section>
            <section className="how">
              <div>
                <h3>Choose your cookies.</h3>
                <p>Pick your favorites from this week’s menu.</p>
              </div>
              <div>
                <h3>We bake your batch.</h3>
                <p>Freshly made for Friday or Saturday.</p>
              </div>
              <div>
                <h3>Make the weekend sweeter.</h3>
                <p>Pick up during your selected day’s window.</p>
              </div>
            </section>
          </main>
          <div className="bag-dock" inert={bagOpen}>
            <span>
              {count
                ? count +
                  (count === 1 ? ' cookie · ' : ' cookies · ') +
                  money(subtotal)
                : 'Your weekend starts here.'}
            </span>
            <button
              className="primary"
              disabled={!!preview}
              onClick={() => setBagOpen(true)}
            >
              {checkout?.order?.state === 'PAID'
                ? 'View order confirmation'
                : 'View bag & checkout'}
            </button>
          </div>
          <footer inert={bagOpen}>
            <Brand />
            <p>
              A little batch. A lot of love.
              <small>
                Denver, Colorado · {local ? 'Local preview' : 'Private test'}
              </small>
            </p>
          </footer>
        </>
      ) : (
        <div className="admin-shell" inert={bagOpen}>
          <nav aria-label="Bakery dashboard">
            {[
              'Overview',
              'Products',
              'Weekly Menu',
              'Production',
              'Orders',
            ].map((s) => (
              <button
                key={s}
                aria-current={section === s ? 'page' : undefined}
                onClick={() => navigate(s)}
              >
                {s}
              </button>
            ))}
          </nav>
          <main className="admin-content">
            {section === 'Products' ? (
              <>
                <p className="sample-note">
                  These cookies use the shared Product identity and gallery
                  contracts. All photographs are illustrative.
                </p>
                <Products
                  embedded
                  expiresAt={expiresAt}
                  catalogScope="integrated-local-products"
                  workspace="shared"
                  sharedWritesEnabled
                  mediaEnabled
                  renderMedia={(product, onDirty) => (
                    <Gallery product={product} onDirty={onDirty} />
                  )}
                />
              </>
            ) : (
              <>
                <div className="section-heading">
                  <div>
                    <div className="eyebrow">YOUR WEEKLY BAKERY</div>
                    <h1>
                      {section === 'Overview'
                        ? 'A good week starts here.'
                        : section + '.'}
                    </h1>
                  </div>
                  <span className="status-chip">
                    {data.status.replaceAll('_', ' ')}
                  </span>
                </div>
                {section === 'Weekly Menu' && !data.draft && (
                  <section className="admin-card">
                    <h2>Prepare your first weekly menu.</h2>
                    <p>Choose your cookies, prices and pickup windows.</p>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await api('admin/draft/new', {});
                          await refresh();
                        })
                      }
                    >
                      Create weekly menu
                    </button>
                  </section>
                )}
                {section === 'Weekly Menu' && data.draft && (
                  <MenuEditor
                    key={data.draft.menuId + ':' + data.draft.revision}
                    draft={data.draft}
                    products={data.products}
                    privateSchedule={!!data.acceptanceSchedule}
                    busy={busy}
                    run={run}
                    save={async (d) => {
                      await api('admin/draft/save', {
                        draft: { ...d, revision: d.revision + 1 },
                        expectedRevision: d.revision,
                      });
                      await refresh();
                      setMessage('Weekly menu draft saved.');
                    }}
                    preview={async () => {
                      const p = await api<Menu>('admin/draft/preview', {
                        menuId: data.draft!.menuId,
                      });
                      setPreview(p);
                      setView('Storefront');
                    }}
                    publish={async () => {
                      await api('admin/draft/publish', {
                        menuId: data.draft!.menuId,
                        revision: data.draft!.revision,
                      });
                      await refresh();
                      setMessage(
                        'Weekly menu published in this private test environment.',
                      );
                    }}
                    next={async () => {
                      await api('admin/draft/new', {});
                      await refresh();
                    }}
                  />
                )}
                {['Overview', 'Production'].includes(section) && (
                  <>
                    <div className="stats">
                      <div>
                        <span>Paid orders</span>
                        <strong>{data.report.paidOrders}</strong>
                      </div>
                      <div>
                        <span>Cookies to bake</span>
                        <strong>{data.report.cookies}</strong>
                      </div>
                      <div>
                        <span>Gross cookie sales</span>
                        <strong>{money(data.report.salesCents)}</strong>
                      </div>
                      <div>
                        <span>Capacity remaining</span>
                        <strong>{data.capacity?.remaining ?? '—'}</strong>
                      </div>
                    </div>
                    {!data.menu && (
                      <section className="admin-card">
                        <h2>Prepare your first weekly menu.</h2>
                        <p>
                          Select your flavors and publish the test menu to begin
                          accepting controlled test orders.
                        </p>
                        <button onClick={() => navigate('Weekly Menu')}>
                          Set up weekly menu
                        </button>
                      </section>
                    )}
                    {section === 'Overview' && data.menu && data.capacity && (
                      <Capacity
                        menuId={data.menu.menuId}
                        value={data.capacity}
                        busy={busy}
                        run={run}
                        refresh={refresh}
                      />
                    )}
                    {data.menu && (
                      <>
                        <section className="admin-card">
                          <div className="section-heading">
                            <h2>Your baking list.</h2>
                            <div className="export">
                              <button disabled={busy} onClick={exportCsv}>
                                Download CSV
                              </button>
                              <button onClick={() => window.print()}>
                                Print list
                              </button>
                            </div>
                          </div>
                          <Production data={data} />
                        </section>
                        <div className="pickup-grid">
                          {data.menu.pickups.map((p) => {
                            const n = data.report.pickups.find(
                              (d) => d.date === p.date,
                            );
                            return (
                              <section className="admin-card" key={p.date}>
                                <div className="eyebrow">{day(p.date)}</div>
                                <h2>{n?.cookies ?? 0} cookies.</h2>
                                <p>
                                  {n?.orders ?? 0} pickup orders ·{' '}
                                  {hour(p.startTime)}–{hour(p.endTime)}
                                </p>
                              </section>
                            );
                          })}
                        </div>
                        <div className="admin-card">
                          <p>
                            Gross sales {money(data.report.salesCents)} · Tax{' '}
                            {money(data.report.taxCents)} · Customer fees{' '}
                            {money(data.report.feeCents)} · Refunds{' '}
                            {money(data.report.refundCents)} · Net collected{' '}
                            {money(data.report.netCollectedCents)}
                          </p>
                          <p className="fine">
                            {local
                              ? 'Local tax and fee fixtures only. Processor fees are not simulated.'
                              : 'Controlled test pricing and tax settings. Processor fees are excluded.'}
                          </p>
                        </div>
                      </>
                    )}
                    {data.report.exceptions.length > 0 && (
                      <section className="admin-card">
                        <h2>Needs a look.</h2>
                        {data.report.exceptions.map((e) => (
                          <p key={e.orderId}>
                            {e.reason} · {e.orderId.slice(0, 12).toUpperCase()}
                          </p>
                        ))}
                      </section>
                    )}
                  </>
                )}
                {section === 'Orders' && (
                  <section className="admin-card">
                    <div className="section-heading">
                      <h2>Ready for the weekend.</h2>
                      <button
                        onClick={() =>
                          void run(async () => {
                            await refresh();
                          })
                        }
                      >
                        Refresh orders
                      </button>
                    </div>
                    {data.orders.length === 0 ? (
                      <p>No customer orders yet.</p>
                    ) : (
                      data.orders.map((o) => (
                        <details key={o.orderId} className="order-row">
                          <summary>
                            <strong>{o.customer.name}</strong>
                            <span>
                              {o.fulfillment?.status === 'PICKED_UP'
                                ? 'Collected'
                                : o.state === 'PAID'
                                  ? 'Awaiting pickup'
                                  : o.state.replaceAll('_', ' ')}
                            </span>
                            <small>
                              {o.quote.quantity} cookies ·{' '}
                              {day(o.quote.pickup.date)} ·{' '}
                              {money(o.quote.totalCents)}
                            </small>
                          </summary>
                          <p>
                            Reference {o.orderId.slice(0, 12).toUpperCase()} ·{' '}
                            {o.customer.email} · {o.customer.phone}
                          </p>
                          {o.quote.items.map((i) => (
                            <p key={i.productId}>
                              {i.quantity} × {i.name}
                            </p>
                          ))}
                          <p>
                            {day(o.quote.pickup.date)},{' '}
                            {hour(o.quote.pickup.startTime)}–
                            {hour(o.quote.pickup.endTime)} ·{' '}
                            {o.quote.pickup.timezone}
                          </p>
                          <p>
                            {o.quote.pickup.location}
                            <br />
                            {o.quote.pickup.instructions}
                          </p>
                          <p>
                            Payment: {o.state.replaceAll('_', ' ')} ·
                            Fulfillment:{' '}
                            {o.fulfillment?.status === 'PICKED_UP'
                              ? 'Collected'
                              : o.state === 'PAID'
                                ? 'Awaiting pickup'
                                : 'Not ready'}
                          </p>
                          {o.state === 'PAID' && !o.fulfillment && (
                            <button
                              className="primary"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  await api('admin/collect', {
                                    menuId: o.quote.menuId,
                                    orderId: o.orderId,
                                    requestId: crypto.randomUUID(),
                                  });
                                  await refresh();
                                  setMessage('Order marked collected.');
                                })
                              }
                            >
                              Mark as collected
                            </button>
                          )}
                          {o.confirmation && (
                            <details>
                              <summary>Order confirmation</summary>
                              <p>
                                To: {o.confirmation.recipient}
                                <br />
                                {o.confirmation.subject}
                              </p>
                              <ReceiptView order={o} />
                            </details>
                          )}
                        </details>
                      ))
                    )}
                  </section>
                )}
              </>
            )}
          </main>
        </div>
      )}
      {bagOpen && (
        <section
          ref={dialog}
          className="bag-panel"
          role="dialog"
          aria-modal="true"
          aria-label="Your shopping bag"
        >
          <div className="section-heading">
            <h2>
              {checkout?.order?.state === 'PAID' ? 'Your order.' : 'Your bag.'}
            </h2>
            <button className="text-button" onClick={() => setBagOpen(false)}>
              Close ×
            </button>
          </div>
          {checkout ? (
            <>
              {!checkout.order ? (
                <>
                  <h3>Checking your original payment request.</h3>
                  <p>
                    Your request is saved. Retry this same checkout so it cannot
                    create a second order.
                  </p>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => void run(resume)}
                  >
                    Check original checkout
                  </button>
                </>
              ) : checkout.order.state === 'PAID' ? (
                <>
                  <OrderConfirmation order={checkout.order} />
                  <button
                    onClick={() => {
                      remember(null);
                      setBag(null);
                      setBagOpen(false);
                    }}
                  >
                    Back to the menu
                  </button>
                </>
              ) : checkout.order.state === 'REFUNDED' ? (
                <>
                  <h3>Your payment was refunded.</h3>
                  <p>
                    Payment completed after the ordering deadline. This order is
                    not on the baking list.
                  </p>
                  <button
                    onClick={() => {
                      remember(null);
                      setBag(null);
                    }}
                  >
                    Back to your bag
                  </button>
                </>
              ) : checkout.order.state === 'RELEASED' ? (
                <>
                  <h3>Payment canceled.</h3>
                  <p>
                    No paid order was created. Its capacity has been released.
                  </p>
                  <button
                    onClick={() => {
                      remember(null);
                      setBag((b) =>
                        b ? { ...b, checkoutId: crypto.randomUUID() } : null,
                      );
                    }}
                  >
                    Try again with your bag
                  </button>
                </>
              ) : (
                <>
                  <h3>
                    {checkout.order.state === 'REFUND_REQUIRED'
                      ? 'Refund needs review.'
                      : 'Complete your payment.'}
                  </h3>
                  <p>
                    {checkout.order.quote.quantity} cookies ·{' '}
                    {money(checkout.order.quote.totalCents)}
                  </p>
                  <p>
                    Pickup {day(checkout.order.quote.pickup.date)},{' '}
                    {hour(checkout.order.quote.pickup.startTime)}–
                    {hour(checkout.order.quote.pickup.endTime)}
                  </p>
                  <p className="fine">
                    The server has confirmed these prices and held capacity.
                    Unresolved payments stay off the baking list.
                  </p>
                  <Notice />
                  {checkout.order.state === 'PENDING' && local && (
                    <div className="payment-options">
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => void run(() => result('SUCCEEDED'))}
                      >
                        Simulate successful payment
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => void run(() => result('CANCELED'))}
                      >
                        Simulate failed / canceled payment
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => void run(() => result('UNKNOWN'))}
                      >
                        Simulate uncertain payment
                      </button>
                    </div>
                  )}
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const o = await api<Order>('recover', {
                          menuId: checkout.input.bag.menuId,
                          orderId: checkout.order!.orderId,
                          accessToken: checkout.input.accessToken,
                        });
                        remember({ ...checkout, order: o });
                        await refresh();
                      })
                    }
                  >
                    Check payment status
                  </button>
                  {checkout.order.state === 'PENDING' &&
                    !local &&
                    payment?.({
                      menuId: checkout.input.bag.menuId,
                      orderId: checkout.order.orderId,
                      accessToken: checkout.input.accessToken,
                      onUpdate: async () => {
                        const o = await api<Order>('recover', {
                          menuId: checkout.input.bag.menuId,
                          orderId: checkout.order!.orderId,
                          accessToken: checkout.input.accessToken,
                        });
                        remember({ ...checkout, order: o });
                        await refresh();
                      },
                    })}
                  {local && (
                    <p className="sample-note">
                      Local simulation only. No card details are requested.
                    </p>
                  )}
                </>
              )}
            </>
          ) : count && menu ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                void run(() => start(form));
              }}
            >
              {bag!.items.map((i) => {
                const p = menu.products.find(
                  (p) => p.productId === i.productId,
                );
                if (!p) return null;
                return (
                  <div className="bag-line" key={i.productId}>
                    <span>
                      {p.name}
                      <small>{money(p.priceCents)} each</small>
                    </span>
                    <Quantity
                      name={'bag ' + p.name}
                      value={i.quantity}
                      onChange={(n) => setQuantity(p.productId, n)}
                      disabled={busy}
                    />
                  </div>
                );
              })}
              <div className="bag-total">
                <strong>Cookie subtotal</strong>
                <strong>{money(subtotal)}</strong>
              </div>
              <p className="fine">
                Your bag does not reserve cookies. Prices and availability are
                checked when payment starts.
              </p>
              <fieldset>
                <legend>Choose your pickup day</legend>
                {menu.pickups.map((p, i) => (
                  <label className="pickup-option" key={p.date}>
                    <input
                      type="radio"
                      name="pickup"
                      value={p.date}
                      defaultChecked={i === 0}
                      required
                    />
                    {day(p.date)}
                    <small>
                      {hour(p.startTime)}–{hour(p.endTime)}
                    </small>
                  </label>
                ))}
              </fieldset>
              <div className="contact-fields">
                <label>
                  Name
                  <input
                    name="name"
                    required
                    autoComplete="name"
                    maxLength={200}
                  />
                </label>
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                  />
                </label>
                <label>
                  Phone
                  <input
                    name="phone"
                    type="tel"
                    required
                    autoComplete="tel"
                    placeholder="+1 303 555 0100"
                  />
                </label>
              </div>
              <Notice />
              <p className="sample-note">
                {local
                  ? 'Use fictional contact details. Taxes and fees are sample values pending verification.'
                  : 'Controlled test only. Use the approved test inbox. Prices and zero tax are test settings.'}
              </p>
              <button className="primary" disabled={busy || status !== 'OPEN'}>
                {busy
                  ? 'Checking your bag…'
                  : local
                    ? 'Continue to simulated payment'
                    : 'Continue to payment'}
              </button>
            </form>
          ) : (
            <p>Your bag is waiting for something sweet.</p>
          )}
        </section>
      )}
    </div>
  );
}
export function confirmationEmailMessage(delivery?: string) {
  if (delivery === 'LOCAL_OUTBOX')
    return 'Confirmation generated in the local outbox. No real charge or email was sent.';
  if (delivery === 'SENT')
    return 'Your confirmation email has been submitted for delivery. Please check your inbox.';
  if (delivery === 'DELIVERED') return 'Your confirmation email was delivered.';
  if (delivery === 'UNKNOWN')
    return 'Your order is confirmed. Email delivery is not yet verified; keep this reference.';
  if (delivery === 'FAILED')
    return 'Your order is confirmed, but the email could not be sent. Keep this reference for pickup.';
  return 'Your confirmation email is being prepared. Keep this reference for pickup.';
}
export function OrderConfirmation({ order }: { order: Order }) {
  return (
    <div className="order-confirmation">
      <span className="success-check" aria-hidden="true">
        ✓
      </span>
      <h3>You&apos;re on the baking list!</h3>
      <p>
        Your order is confirmed. We&apos;ll have your freshly baked cookies
        ready for pickup.
      </p>
      <ReceiptView order={order} />
      <p className="confirmation-email" role="status">
        {confirmationEmailMessage(order.confirmation?.delivery)}
      </p>
      <p className="bakery-thanks">
        Thank you for supporting our little bakery.
      </p>
    </div>
  );
}
export function ReceiptView({ order }: { order: Order }) {
  const q = order.quote;
  return (
    <div className="receipt">
      <p>
        <strong>Reference {order.orderId.slice(0, 12).toUpperCase()}</strong>
      </p>
      {q.items.map((i) => (
        <p key={i.productId}>
          {i.quantity} × {i.name}{' '}
          <span>{money(i.quantity * i.unitPriceCents)}</span>
        </p>
      ))}
      <p>
        Subtotal <span>{money(q.subtotalCents)}</span>
      </p>
      <p>
        Tax <span>{money(q.taxCents)}</span>
      </p>
      <p>
        Fees <span>{money(q.feeCents)}</span>
      </p>
      <p>
        <strong>
          Total paid <span>{money(q.totalCents)}</span>
        </strong>
      </p>
      <h3>See you at pickup.</h3>
      <p>
        {day(q.pickup.date)}
        <br />
        {hour(q.pickup.startTime)}–{hour(q.pickup.endTime)} · Denver time
      </p>
      <p>
        {q.pickup.location}
        <br />
        {q.pickup.instructions}
      </p>
      <p>
        {order.fulfillment?.status === 'PICKED_UP'
          ? 'Collected'
          : 'Awaiting pickup'}
      </p>
    </div>
  );
}
function Capacity({
  menuId,
  value,
  busy,
  run,
  refresh,
}: {
  menuId: string;
  value: NonNullable<State['capacity']>;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<State>;
}) {
  const { api } = useBakery();
  const [limit, setLimit] = useState(value.limit);
  useEffect(() => setLimit(value.limit), [value.limit]);
  return (
    <section className="admin-card">
      <div className="section-heading">
        <h2>Room in the oven.</h2>
        <strong>{Math.round(value.percent)}% committed</strong>
      </div>
      <progress
        value={value.limit - value.remaining}
        max={value.limit}
        aria-label="Weekly capacity committed"
      />
      <p>
        {value.paid} paid · {value.pending} payment in progress ·{' '}
        {value.retained} retained after cancellation · {value.limit} total
        capacity
      </p>
      {value.warning && (
        <p className="warning">
          At least 80% committed. Check your baking plan before adding capacity.
        </p>
      )}
      <div className="capacity-controls">
        <label>
          Weekly capacity
          <input
            type="number"
            min={value.limit - value.remaining || 1}
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
          />
        </label>
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await api('admin/limit', {
                menuId,
                revision: value.revision,
                limit,
              });
              await refresh();
            })
          }
        >
          Save capacity
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await api('admin/pause', {
                menuId,
                revision: value.revision,
                paused: !value.paused,
              });
              await refresh();
            })
          }
        >
          {value.paused ? 'Resume accepting orders' : 'Pause accepting orders'}
        </button>
      </div>
      <p className="fine">
        The regular bakery deadline is Wednesday at 9 PM Denver time. A private
        acceptance menu uses its displayed closing time. Increasing capacity
        preserves a manual pause.
      </p>
    </section>
  );
}
function Production({ data }: { data: State }) {
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Flavor</th>
              {data.menu!.pickups.map((p) => (
                <th key={p.date}>{day(p.date).split(',')[0]}</th>
              ))}
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {data.menu!.products.map((p) => {
              const f = data.report.flavors.find(
                (f) => f.productId === p.productId,
              );
              return (
                <tr key={p.productId}>
                  <th>{p.name}</th>
                  {data.menu!.pickups.map((d) => (
                    <td key={d.date}>{f?.byPickup[d.date] ?? 0}</td>
                  ))}
                  <td>{f?.quantity ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th>Cookies to bake</th>
              {data.menu!.pickups.map((p) => (
                <td key={p.date}>
                  {data.report.pickups.find((d) => d.date === p.date)
                    ?.cookies ?? 0}
                </td>
              ))}
              <td>{data.report.cookies}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="fine">
        Confirmed paid orders only. Unpaid, canceled and fully refunded orders
        are excluded. Collected orders remain in the week’s production totals.
      </p>
    </>
  );
}
function MenuEditor({
  draft,
  products,
  privateSchedule = false,
  busy,
  run,
  save,
  preview,
  publish,
  next,
}: {
  draft: PreorderDraft;
  products: State['products'];
  privateSchedule?: boolean;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  save: (d: PreorderDraft) => Promise<void>;
  preview: () => Promise<void>;
  publish: () => Promise<void>;
  next: () => Promise<void>;
}) {
  const { productImage } = useBakery();
  const [form, setForm] = useState(draft),
    dirty = JSON.stringify(form) !== JSON.stringify(draft),
    locked = draft.state === 'PUBLISHED';
  const update = <K extends keyof PreorderDraft>(
    key: K,
    value: PreorderDraft[K],
  ) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <section className="admin-card menu-editor">
      <h2>
        {locked ? 'Your published weekly menu.' : 'Make next week delicious.'}
      </h2>
      <p>
        Choose three to five flavors. Set one weekly baking limit across all
        cookies.
      </p>
      {locked && (
        <p className="sample-note">
          Published for this private test. Menu prices, recipes and pickup
          details are frozen. Capacity and pause controls are on Overview.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => save(form));
        }}
      >
        <fieldset disabled={busy || locked}>
          <legend>This week’s flavors</legend>
          <div className="menu-choices">
            {products
              .filter((p) => p.active)
              .map((p) => {
                const selected = form.lines.find(
                  (l) => l.productId === p.productId,
                );
                return (
                  <div className="menu-choice" key={p.productId}>
                    <label>
                      <input
                        type="checkbox"
                        checked={!!selected}
                        disabled={!selected && form.lines.length >= 5}
                        onChange={(e) =>
                          update(
                            'lines',
                            e.target.checked
                              ? [
                                  ...form.lines,
                                  { productId: p.productId, priceCents: 600 },
                                ]
                              : form.lines.filter(
                                  (l) => l.productId !== p.productId,
                                ),
                          )
                        }
                      />
                      {p.photos[0] && (
                        <img
                          src={productImage(p.productId, p.photos[0].mediaId)}
                          alt={p.photos[0].alt}
                        />
                      )}
                      <span>
                        {p.name}
                        <small>
                          {p.photos.length
                            ? 'Product photograph ready'
                            : 'Add a Product photograph first'}{' '}
                          · 6 oz
                        </small>
                      </span>
                    </label>
                    {selected && (
                      <label className="price-field">
                        Price ($)
                        <input
                          type="number"
                          min="0.50"
                          step="0.01"
                          value={selected.priceCents / 100}
                          aria-label={p.name + ' selling price'}
                          required
                          onChange={(e) =>
                            update(
                              'lines',
                              form.lines.map((l) =>
                                l.productId === p.productId
                                  ? {
                                      ...l,
                                      priceCents: Math.round(
                                        Number(e.target.value) * 100,
                                      ),
                                    }
                                  : l,
                              ),
                            )
                          }
                        />
                      </label>
                    )}
                  </div>
                );
              })}
          </div>
          <div className="menu-fields">
            <label>
              Monday menu date
              <input
                type="date"
                value={form.monday}
                disabled={privateSchedule}
                required
                onChange={(e) => update('monday', e.target.value)}
              />
            </label>
            <label>
              Monday opening time
              <input
                type="time"
                value={form.openingTime}
                disabled={privateSchedule}
                required
                onChange={(e) => update('openingTime', e.target.value)}
              />
            </label>
            <div className="deadline-field">
              <span>Wednesday ordering deadline</span>
              <strong>9:00 PM · America/Denver</strong>
              <small>
                Automatically follows this Monday. Daylight saving time is
                handled.
              </small>
            </div>
            <label>
              Weekly cookie capacity
              <input
                type="number"
                min={1}
                step={1}
                value={form.capacity}
                onChange={(e) => update('capacity', Number(e.target.value))}
              />
            </label>
            {(['friday', 'saturday'] as const).map((d) => (
              <div className="pickup-settings" key={d}>
                <h3>{d === 'friday' ? 'Friday' : 'Saturday'} pickup</h3>
                <label>
                  Starts
                  <input
                    type="time"
                    aria-label={d + ' pickup starts'}
                    required
                    value={form[d].startTime}
                    onChange={(e) =>
                      update(d, { ...form[d], startTime: e.target.value })
                    }
                  />
                </label>
                <label>
                  Ends
                  <input
                    type="time"
                    aria-label={d + ' pickup ends'}
                    required
                    value={form[d].endTime}
                    onChange={(e) =>
                      update(d, { ...form[d], endTime: e.target.value })
                    }
                  />
                </label>
              </div>
            ))}
            <label className="wide-field">
              Pickup location
              <input
                value={form.location}
                required
                maxLength={2000}
                onChange={(e) => update('location', e.target.value)}
              />
            </label>
            <label className="wide-field">
              Pickup instructions
              <textarea
                value={form.instructions}
                maxLength={4000}
                onChange={(e) => update('instructions', e.target.value)}
              />
            </label>
          </div>
          <p className="sample-note">
            Choose your pickup windows. The owner must verify apartment
            permission and permitted pickup hours before launch.
          </p>
          <button className="primary" disabled={busy || !dirty}>
            Save weekly menu
          </button>
        </fieldset>
      </form>
      <div className="menu-actions">
        <button
          disabled={busy || dirty || form.lines.length < 3}
          onClick={() => void run(preview)}
        >
          Preview menu
        </button>
        {!locked && (
          <button
            className="primary"
            disabled={busy || dirty || form.lines.length < 3}
            onClick={() => void run(publish)}
          >
            Publish weekly menu
          </button>
        )}
        {locked && !privateSchedule && (
          <button disabled={busy} onClick={() => void run(next)}>
            Prepare next week
          </button>
        )}
      </div>
      <p role="status">
        {dirty
          ? 'Save your changes before previewing or publishing.'
          : locked
            ? 'This menu is published in the private test environment.'
            : 'Draft saved. Nothing is customer-facing until publication.'}
      </p>
    </section>
  );
}
