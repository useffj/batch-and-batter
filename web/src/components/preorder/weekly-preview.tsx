/* eslint-disable @next/next/no-img-element -- This loopback-only Vite preview has no Next image optimizer. */
/* Local evaluation surface. Not imported by any Next route or release bundle. */
import React, { useEffect, useState, useRef } from 'react';
import { bagKey, restoreBag, type SavedBag } from '../../lib/preorder/bag';
import type { Menu, Preorder } from '../../../../backend/src/preorder-domain';
import type { productionReport } from '../../../../backend/src/preorder-production';
type Snapshot = {
  menu: Menu;
  now: number;
  status: string;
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
  };
  report: ReturnType<typeof productionReport>;
  orders: Preorder[];
};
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
const time = (s: string) =>
  new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date('2000-01-01T' + s + ':00Z'));
const statusCopy: Record<string, [string, string]> = {
  OPEN: ["This week's batch.", 'Freshly baked. Made to order.'],
  FULLY_BOOKED: [
    'Our ovens are fully booked.',
    "You've kept us busy! We've reached our baking capacity for this week's batch.",
  ],
  PAYMENTS_PENDING: [
    'A little pause at the oven.',
    'Other customers are finishing their orders. Availability may change—please check back shortly.',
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
async function api(path: string, body?: unknown) {
  const r = await fetch('/__preview/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-local-preview': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const v = await r.json();
  if (!r.ok) throw Error(v.error ?? 'Please try again.');
  return v;
}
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
  disabled = false,
}: {
  name: string;
  value: number;
  onChange: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="quantity">
      <button
        aria-label={'Remove one ' + name}
        disabled={disabled || value === 0}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <output aria-label={name + ' quantity'}>{value}</output>
      <button
        aria-label={'Add one ' + name}
        disabled={disabled}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}
export function WeeklyPreview() {
  const [data, setData] = useState<Snapshot | null>(null),
    [view, setView] = useState('Storefront'),
    [section, setSection] = useState('Overview'),
    [bag, setBag] = useState<SavedBag | null>(null),
    [bagOpen, setBagOpen] = useState(false),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [pickup, setPickup] = useState(''),
    [orderId, setOrderId] = useState<string | null>(null),
    [limit, setLimit] = useState(96),
    [ready, setReady] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!bagOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const panel = dialogRef.current;
    panel?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setBagOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const elements = [
        ...panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]',
        ),
      ];
      const first = elements[0],
        last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [bagOpen]);
  const refresh = async () => {
    const v = (await api('state')) as Snapshot;
    setData(v);
    setLimit(v.capacity.limit);
    return v;
  };
  useEffect(() => {
    let active = true;
    api('state')
      .then((v: Snapshot) => {
        if (!active) return;
        setData(v);
        setLimit(v.capacity.limit);
        setPickup(v.menu.pickups[0].date);
        let saved = null;
        try {
          saved = localStorage.getItem(bagKey);
        } catch {}
        const restored = restoreBag(saved, v.menu, v.now);
        setBag(restored.bag);
        if (restored.expired)
          setNotice(
            'Your previous bag has expired. Please choose from this week’s menu.',
          );
        try {
          setOrderId(sessionStorage.getItem('bb-preview-order'));
        } catch {}
        setReady(true);
      })
      .catch(() => setNotice('The local preview is unavailable.'));
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      if (bag) localStorage.setItem(bagKey, JSON.stringify(bag));
      else localStorage.removeItem(bagKey);
    } catch {
      setNotice('This browser cannot save your bag between visits.');
    }
  }, [bag, ready]);
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNotice('');
    try {
      await fn();
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      setNotice(
        (
          {
            QUANTITY_UNAVAILABLE:
              'That quantity is no longer available. Please reduce your bag and try again.',
            PAYMENTS_PENDING:
              'Availability may change while other payments finish. Please check back.',
            PAUSED: 'Ordering is temporarily paused.',
            CLOSED: 'This week’s ordering deadline has passed.',
            REVISION_CONFLICT: 'The menu changed. Refresh and try again.',
          } as Record<string, string>
        )[code] ?? code,
      );
    } finally {
      setBusy(false);
    }
  };
  if (!data)
    return (
      <main className="loading">
        <Brand />
        <p role="status">{notice || 'Warming up the local preview…'}</p>
      </main>
    );
  const { menu, capacity, report, status } = data,
    copy = statusCopy[status] ?? statusCopy.CLOSED,
    order = data.orders.find((o) => o.orderId === orderId),
    pending = order?.state === 'PENDING',
    count = bag?.items.reduce((n, i) => n + i.quantity, 0) ?? 0,
    subtotal =
      bag?.items.reduce(
        (n, i) =>
          n +
          i.quantity *
            (menu.products.find((p) => p.productId === i.productId)
              ?.priceCents ?? 0),
        0,
      ) ?? 0;
  const change = (id: string, n: number) => {
    setBag((b) => ({
      menuId: menu.menuId,
      checkoutId: crypto.randomUUID(),
      expiresAt: menu.closesAt,
      items: [
        ...(b?.items ?? []).filter((i) => i.productId !== id),
        ...(n ? [{ productId: id, quantity: n }] : []),
      ],
    }));
  };
  const resolve = async (state: string) => {
    await api('resolve', { orderId, state });
    await refresh();
    if (state === 'SUCCEEDED') {
      setBag(null);
    } else {
      setOrderId(null);
      sessionStorage.removeItem('bb-preview-order');
    }
  };
  const flavorTable = (
    <table>
      <thead>
        <tr>
          <th>Flavor</th>
          {menu.pickups.map((p) => (
            <th key={p.date}>{day(p.date).split(',')[0]}</th>
          ))}
          <th>Total</th>
        </tr>
      </thead>
      <tbody>
        {menu.products.map((p) => {
          const f = report.flavors.find((f) => f.productId === p.productId);
          return (
            <tr key={p.productId}>
              <th>{p.name}</th>
              {menu.pickups.map((d) => (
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
          {menu.pickups.map((p) => (
            <td key={p.date}>
              {report.pickups.find((d) => d.date === p.date)?.cookies ?? 0}
            </td>
          ))}
          <td>{report.cookies}</td>
        </tr>
      </tfoot>
    </table>
  );
  return (
    <div className="weekly">
      <div className="preview-bar">
        <span>LOCAL PREVIEW · Sample menu, illustration & payments</span>
        <label>
          <span className="sr-only">Preview view</span>
          <select value={view} onChange={(e) => setView(e.target.value)}>
            <option>Storefront</option>
            <option>Bakery dashboard</option>
          </select>
        </label>
        <label>
          <span className="sr-only">Preview ordering state</span>
          <select
            value={status}
            disabled={busy}
            onChange={(e) =>
              void act(async () => {
                await api('scenario', { status: e.target.value });
                await refresh();
                setBag(null);
                setOrderId(null);
                sessionStorage.removeItem('bb-preview-order');
              })
            }
          >
            {Object.keys(statusCopy).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      <header className="masthead">
        <Brand />
        {view === 'Storefront' ? (
          <>
            <a href="#flavors">This week’s menu</a>
            <button
              className="bag-button"
              onClick={() => setBagOpen(!bagOpen)}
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
      {notice && (
        <div role="alert" className="notice">
          {notice}
        </div>
      )}
      {view === 'Storefront' ? (
        <>
          <main>
            <section
              className={'hero ' + (status === 'OPEN' ? '' : 'hero-status')}
            >
              <div className="hero-copy">
                <div className="eyebrow">
                  SMALL BATCHES. BIG COOKIES. · DENVER, CO
                </div>
                <h1>{copy[0]}</h1>
                <p className="lead">{copy[1]}</p>
                {status === 'FULLY_BOOKED' && (
                  <p>
                    A fresh selection of cookies arrives Monday. We&apos;ll see
                    you then.
                  </p>
                )}
                <div className="schedule">
                  <span>
                    {status === 'CLOSED'
                      ? 'Orders closed Wednesday at 9 PM'
                      : 'Order by Wednesday at 9 PM'}
                  </span>
                  <span>Pickup Friday & Saturday</span>
                </div>
                <a className="primary" href="#flavors">
                  {status === 'OPEN'
                    ? 'Explore this week’s flavors'
                    : "View this week's flavors"}
                  <span aria-hidden="true">↗</span>
                </a>
                <small>Six-ounce cookies. Baked for your weekend.</small>
              </div>
              <div className="hero-photo">
                <img
                  src="/cookies.png"
                  alt="Illustrative close-up of thick chocolate chip cookies on parchment"
                />
                <span>THE GOOD PART OF YOUR WEEK.</span>
              </div>
            </section>
            <section id="flavors" className="flavors">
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
              <div className="product-grid">
                {menu.products.map((p, i) => (
                  <article key={p.productId} className="cookie-card">
                    <div className={'product-art art-' + i}>
                      {i === 0 ? (
                        <img
                          src="/cookies.png"
                          alt="Illustrative chocolate chip cookie; actual Product photo to be supplied"
                        />
                      ) : (
                        <div className="photo-placeholder">
                          <span>{i === 1 ? '02' : '03'}</span>
                          <small>Your product photograph</small>
                        </div>
                      )}
                      <span className="size">6 OZ · MADE TO ORDER</span>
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
                        Sample recipes. Final labels require verification.
                      </small>
                    </details>
                    <div className="product-bottom">
                      <span>
                        {status === 'OPEN'
                          ? 'Make it a sweet week.'
                          : 'Back to baking soon.'}
                      </span>
                      <Quantity
                        name={p.name}
                        value={
                          bag?.items.find((x) => x.productId === p.productId)
                            ?.quantity ?? 0
                        }
                        onChange={(n) => change(p.productId, n)}
                        disabled={busy || status !== 'OPEN' || pending}
                      />
                    </div>
                  </article>
                ))}
              </div>
            </section>
            <section className="how">
              <div>
                <span>01</span>
                <h3>Choose your cookies.</h3>
                <p>Pick your favorites from this week’s menu.</p>
              </div>
              <div>
                <span>02</span>
                <h3>We bake your batch.</h3>
                <p>Freshly made for your Friday or Saturday.</p>
              </div>
              <div>
                <span>03</span>
                <h3>Make the weekend sweeter.</h3>
                <p>Pick up during your selected day’s window.</p>
              </div>
            </section>
          </main>
          <div className="bag-dock">
            <span>
              {count
                ? count +
                  (count === 1 ? ' cookie · ' : ' cookies · ') +
                  money(subtotal)
                : 'Your weekend starts here.'}
            </span>
            <button className="primary" onClick={() => setBagOpen(true)}>
              View bag & checkout <span aria-hidden="true">→</span>
            </button>
          </div>
          {bagOpen && (
            <section
              ref={dialogRef}
              className="bag-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Your shopping bag"
            >
              <div className="section-heading">
                <h2>Your bag.</h2>
                <button
                  className="text-button"
                  onClick={() => setBagOpen(false)}
                >
                  Close ×
                </button>
              </div>
              {order?.state === 'PAID' ? (
                <div role="status">
                  <h3>Your sample order is confirmed.</h3>
                  <p>
                    {order.quote.quantity} cookies ·{' '}
                    {day(order.quote.pickup.date)} ·{' '}
                    {time(order.quote.pickup.startTime)}–
                    {time(order.quote.pickup.endTime)}
                  </p>
                  <p>{order.quote.pickup.instructions}</p>
                  <p>No payment was collected and no email was sent.</p>
                  <button
                    onClick={() => {
                      setOrderId(null);
                      sessionStorage.removeItem('bb-preview-order');
                      setBagOpen(false);
                    }}
                  >
                    Back to the menu
                  </button>
                </div>
              ) : pending ? (
                <div role="status">
                  <h3>Your sample payment is in progress.</h3>
                  <p>
                    The local server is holding {order.quote.quantity} cookies
                    while the outcome is unresolved. No card details are needed.
                  </p>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => void act(() => resolve('SUCCEEDED'))}
                  >
                    Simulate paid order
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => void act(() => resolve('CANCELED'))}
                  >
                    Simulate canceled payment
                  </button>
                </div>
              ) : (
                <>
                  {!count ? (
                    <p>Your bag is waiting for something sweet.</p>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = new FormData(e.currentTarget);
                        void act(async () => {
                          const input = {
                            bag: {
                              menuId: bag!.menuId,
                              checkoutId: bag!.checkoutId,
                              items: bag!.items,
                            },
                            pickupDate: pickup,
                          };
                          const q = await api('quote', input);
                          const o = await api('begin', {
                            ...input,
                            quoteId: q.quoteId,
                            customer: {
                              name: form.get('name'),
                              email: form.get('email'),
                              phone: form.get('phone'),
                              smsTransactionalConsent: false,
                            },
                          });
                          setOrderId(o.orderId);
                          sessionStorage.setItem('bb-preview-order', o.orderId);
                          await refresh();
                        });
                      }}
                    >
                      {bag?.items.map((i) => {
                        const p = menu.products.find(
                          (p) => p.productId === i.productId,
                        )!;
                        return (
                          <div className="bag-line" key={i.productId}>
                            <span>
                              {p.name}
                              <small>{money(p.priceCents)} each</small>
                            </span>
                            <Quantity
                              name={'bag ' + p.name}
                              value={i.quantity}
                              onChange={(n) => change(i.productId, n)}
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
                        Your bag does not reserve cookies. Availability and
                        totals are checked when payment starts.
                      </p>
                      <fieldset>
                        <legend>Choose your pickup day</legend>
                        {menu.pickups.map((p) => (
                          <label className="pickup-option" key={p.date}>
                            <input
                              type="radio"
                              name="pickup"
                              value={p.date}
                              checked={pickup === p.date}
                              onChange={() => setPickup(p.date)}
                              required
                            />
                            {day(p.date)}
                            <small>
                              {time(p.startTime)}–{time(p.endTime)}
                            </small>
                          </label>
                        ))}
                      </fieldset>
                      <div className="contact-fields">
                        <label>
                          Name
                          <input
                            name="name"
                            autoComplete="name"
                            required
                            maxLength={200}
                          />
                        </label>
                        <label>
                          Email
                          <input
                            name="email"
                            type="email"
                            autoComplete="email"
                            required
                          />
                        </label>
                        <label>
                          Phone
                          <input
                            name="phone"
                            type="tel"
                            autoComplete="tel"
                            required
                            placeholder="+1 303 555 0100"
                          />
                        </label>
                      </div>
                      <p className="fine">
                        Local simulation only. Taxes and fees are sample values;
                        the launch tax policy is still to be verified.
                      </p>
                      <button
                        className="primary"
                        disabled={busy || status !== 'OPEN'}
                      >
                        {busy
                          ? 'Checking your bag…'
                          : 'Start synthetic payment'}
                      </button>
                    </form>
                  )}
                </>
              )}
            </section>
          )}
          <footer>
            <Brand />
            <p>
              A little batch. A lot of love.
              <small>Denver, Colorado · Local design preview</small>
            </p>
          </footer>
        </>
      ) : (
        <div className="admin-shell">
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
                onClick={() => setSection(s)}
              >
                {s}
              </button>
            ))}
          </nav>
          <main className="admin-content">
            <div className="section-heading">
              <div>
                <div className="eyebrow">WEEK OF NOVEMBER 30 · SAMPLE DATA</div>
                <h1>
                  {section === 'Overview'
                    ? 'A good week starts here.'
                    : section + '.'}
                </h1>
              </div>
              <span className="status-chip">{status.replaceAll('_', ' ')}</span>
            </div>
            {['Overview', 'Production'].includes(section) && (
              <>
                <div className="stats">
                  <div>
                    <span>Paid pickup orders</span>
                    <strong>{report.paidOrders}</strong>
                  </div>
                  <div>
                    <span>Cookies to bake</span>
                    <strong>{report.cookies}</strong>
                  </div>
                  <div>
                    <span>Gross cookie sales</span>
                    <strong>{money(report.salesCents)}</strong>
                  </div>
                  <div>
                    <span>Capacity remaining</span>
                    <strong>{capacity.remaining}</strong>
                  </div>
                </div>
                {section === 'Overview' && (
                  <section className="admin-card">
                    <div className="section-heading">
                      <h2>Room in the oven.</h2>
                      <strong>{Math.round(capacity.percent)}% committed</strong>
                    </div>
                    <progress
                      max={capacity.limit}
                      value={capacity.limit - capacity.remaining}
                      aria-label="Weekly capacity committed"
                    />
                    <p>
                      {capacity.paid} paid · {capacity.pending} payment in
                      progress · {capacity.retained} retained after cancellation
                      · {capacity.limit} total capacity
                    </p>
                    {capacity.warning && (
                      <p className="warning">
                        At least 80% committed. Check your production plan
                        before adding capacity.
                      </p>
                    )}
                    <div className="capacity-controls">
                      <label>
                        Weekly capacity
                        <input
                          type="number"
                          value={limit}
                          min={
                            capacity.paid +
                              capacity.pending +
                              capacity.retained || 1
                          }
                          onChange={(e) => setLimit(Number(e.target.value))}
                        />
                      </label>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void act(async () => {
                            await api('limit', {
                              revision: capacity.revision,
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
                          void act(async () => {
                            await api('pause', {
                              revision: capacity.revision,
                              paused: !capacity.paused,
                            });
                            await refresh();
                          })
                        }
                      >
                        {capacity.paused
                          ? 'Resume accepting orders'
                          : 'Pause accepting orders'}
                      </button>
                    </div>
                    <small>
                      Orders close Wednesday at 9 PM Denver time. More capacity
                      does not lift a manual pause.
                    </small>
                  </section>
                )}
                <section className="admin-card">
                  <div className="section-heading">
                    <h2>Your baking list.</h2>
                    {section === 'Production' && (
                      <div className="export">
                        <a
                          href="/__preview/csv"
                          download="weekly-production.csv"
                        >
                          Download CSV
                        </a>
                        <button onClick={() => window.print()}>
                          Print list
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="table-scroll">{flavorTable}</div>
                  <p className="fine">
                    Live paid-order quantities. Unpaid and fully refunded orders
                    are excluded. Partial cancellations use explicit cookie
                    quantities.
                  </p>
                </section>
                <div className="pickup-grid">
                  {menu.pickups.map((p) => {
                    const d = report.pickups.find((x) => x.date === p.date);
                    return (
                      <section className="admin-card" key={p.date}>
                        <div className="eyebrow">{day(p.date)}</div>
                        <h2>{d?.cookies ?? 0} cookies.</h2>
                        <p>
                          {d?.orders ?? 0} pickup orders · {time(p.startTime)}–
                          {time(p.endTime)}
                        </p>
                      </section>
                    );
                  })}
                </div>
                {section === 'Production' && (
                  <p>
                    Gross captured sales {money(report.salesCents)} · Tax{' '}
                    {money(report.taxCents)} · Customer fees{' '}
                    {money(report.feeCents)} · Refunds{' '}
                    {money(report.refundCents)} · Net collected{' '}
                    {money(report.netCollectedCents)}. Processor fees are not
                    yet connected.
                  </p>
                )}
                {report.exceptions.length > 0 && (
                  <section className="admin-card">
                    <h2>Needs a look.</h2>
                    {report.exceptions.map((e) => (
                      <p key={e.orderId}>
                        {e.reason} · {e.orderId.slice(0, 8)}
                      </p>
                    ))}
                  </section>
                )}
              </>
            )}
            {section === 'Products' && (
              <section className="admin-card">
                <h2>Your reusable recipes.</h2>
                <p>
                  The accepted shared Product editor and local photography
                  candidate are retained. This preview uses sample Products; no
                  real Catalog edits occur here.
                </p>
                {menu.products.map((p) => (
                  <div className="product-record" key={p.productId}>
                    <h3>{p.name}</h3>
                    <p>
                      {p.ingredients.join(', ')} · Contains{' '}
                      {p.allergens.join(', ')}
                    </p>
                    <span>Active · 6 oz · Actual photography pending</span>
                  </div>
                ))}
              </section>
            )}
            {section === 'Weekly Menu' && (
              <section className="admin-card">
                <h2>One menu. A whole sweet week.</h2>
                <p>Three selected flavors. No individual flavor inventory.</p>
                <div className="menu-schedule">
                  <div>
                    <span>Monday opening</span>
                    <strong>9:00 AM</strong>
                  </div>
                  <div>
                    <span>Wednesday deadline</span>
                    <strong>9:00 PM · Denver</strong>
                  </div>
                  {menu.pickups.map((p) => (
                    <div key={p.date}>
                      <span>{day(p.date)}</span>
                      <strong>
                        {time(p.startTime)}–{time(p.endTime)}
                      </strong>
                    </div>
                  ))}
                </div>
                {menu.products.map((p) => (
                  <p key={p.productId}>
                    {p.name} <strong>{money(p.priceCents)}</strong>
                  </p>
                ))}
                <button onClick={() => setView('Storefront')}>
                  Preview weekly menu
                </button>
                <p className="fine">
                  Schedule and publishing forms are the next local integration.
                  No live menu can be published from this preview.
                </p>
              </section>
            )}
            {section === 'Orders' && (
              <section className="admin-card">
                <h2>Every order, ready for pickup.</h2>
                {data.orders.map((o) => (
                  <details key={o.orderId} className="order-row">
                    <summary>
                      {o.customer.name} · {o.quote.quantity} cookies ·{' '}
                      {day(o.quote.pickup.date)} <span>{o.state}</span>
                    </summary>
                    <p>
                      Reference {o.orderId.slice(0, 12)} · {o.customer.email} ·{' '}
                      {o.customer.phone}
                    </p>
                    {o.quote.items.map((i) => (
                      <p key={i.productId}>
                        {i.quantity} × {i.name}
                      </p>
                    ))}
                    <p>
                      {time(o.quote.pickup.startTime)}–
                      {time(o.quote.pickup.endTime)} ·{' '}
                      {o.quote.pickup.instructions}
                    </p>
                    <p>
                      Fulfillment integration pending. Sample orders cannot be
                      marked collected.
                    </p>
                  </details>
                ))}
              </section>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
