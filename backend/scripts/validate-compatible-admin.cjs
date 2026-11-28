// Offline only. Inputs are hash-pinned deployed ZIPs; all repositories use memory.
const assert = require('node:assert/strict');
const { verifiedHandler: artifact } = require('./verified-handler.cjs');
const Module = require('node:module');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function load(code, name) {
  const m = new Module(path.join(root, 'dist', name));
  m.filename = path.join(root, 'dist', name);
  m.paths = module.paths;
  m._compile(code, m.filename);
  return m.exports;
}
const [apiZip, paymentZip, expiryZip, candidateZip, candidateSha] =
  process.argv.slice(2);
const baseline = artifact(
  apiZip,
  '3301a523d92ec3c48246ec922226042f678cb1353de01b31aca2700581a2697a',
  'handler.js',
);
const payment = artifact(
  paymentZip,
  '57a4c98fd6e773bd4b31aa53e248b0151376a85ea7640bb759f613ce5f4f5205',
  'payment-worker-handler.js',
);
const expiry = artifact(
  expiryZip,
  '6697aafd6f62df7224ee22845578f44be908f430ed53bee74fce4f6cf690997c',
  'expiry-worker-handler.js',
);
if (!candidateZip || !/^[a-f0-9]{64}$/.test(candidateSha ?? ''))
  throw Error('EXPLICIT_CANDIDATE_ZIP_AND_DIGEST_REQUIRED');
const candidate = artifact(candidateZip, candidateSha);
const packaged = load(candidate, 'packaged-api.cjs');
const standalone = load(baseline, 'installed-api.cjs');
assert.equal(
  candidate.split(baseline).length,
  2,
  'exact installed code occurs once',
);
const expose =
  '\nmodule.exports.review={PaymentRepository,DynamoCartRepository,startPaymentSchema,orderSchema,cartSchema};\n';
const legacy = load(baseline + expose, 'review-baseline.cjs').review;
// Instrument only the offline in-memory copy, never the candidate or installed ZIP.
const composed = load(
  candidate.replace(baseline, () => baseline + expose) +
    '\nmodule.exports.review=installed.review;',
  'review-candidate.cjs',
);
const worker = load(
  payment +
    '\nmodule.exports.review={orderSchema,cartSchema,paymentAttemptSchema,paymentMessageSchema};',
  'review-payment.cjs',
).review;
const expiration = load(
  expiry + '\nmodule.exports.review={cartSchema,expiryMessageSchema};',
  'review-expiry.cjs',
).review;
const { CartStore, pid, tokenHash } = require('../dist/test/cart-store');
const { FixtureProvider } = require('../dist/test/payment-execution-fixture');
const { pickup, dropId } = require('../dist/test/fixtures');
const { catalogKeys } = require('../dist/src/keys');
const { cartKey, etag } = require('../dist/src/cart-domain');
const { orderKey, attemptKey } = require('../dist/src/payment-domain');
const sdk = require('@aws-sdk/lib-dynamodb');
const body = (x) => {
  const { PK, SK, ...rest } = x;
  return rest;
};
async function exercise(api) {
  const s = new CartStore().seed(1, 100);
  s.put('catalog', { ...pickup, ...catalogKeys.pickup(dropId, pickup.date) });
  const client = {
    send: (c) =>
      s.send(new sdk[c.constructor.name.replace(/\d+$/, '')](c.input)),
  };
  const runtime = {
    now: () => s.now,
    monotonic: () => s.elapsed,
    sleep: async () => {},
    random: () => 0.5,
    id: () => pid(++s.sequence),
  };
  const events = [];
  const carts = new api.DynamoCartRepository(
    client,
    'catalog',
    'commerce',
    'operations',
    runtime,
    { send: async (m) => events.push(m) },
  );
  const request = s.request([{ productId: pid(2), quantity: 2 }]);
  const created = await carts.mutate(request, { attempts: 0 });
  const transactionCount = s.transactions.length;
  assert.deepEqual(await carts.mutate(request, { attempts: 0 }), created);
  assert.equal(
    s.transactions.length,
    transactionCount,
    'reservation replay does not write twice',
  );
  const provider = new FixtureProvider();
  provider.tokenNow = s.now;
  const repo = new api.PaymentRepository(
    client,
    'catalog',
    'commerce',
    'operations',
    { fixture: 'DEVELOPMENT_ONLY_ZERO_TAX_ZERO_FEE', currency: 'usd' },
    runtime,
    provider,
    'dev:acct_localfixture',
    true,
    async (m) => events.push(m),
  );
  const input = {
    confirmationTokenId: 'ctoken_LocalFixture',
    pickupDate: pickup.date,
    customer: {
      name: 'Synthetic',
      email: 'synthetic@example.test',
      phone: '+15555550123',
      smsTransactionalConsent: false,
    },
  };
  assert.equal(api.startPaymentSchema.safeParse(input).success, true);
  const req = {
    ...input,
    cartId: created.cart.cartId,
    tokenHash,
    key: s.keyValue(),
    ifMatch: etag(created.cart.updatedAt),
  };
  const started = await repo.start(req);
  const count = s.transactions.length;
  assert.deepEqual(await repo.start(req), started);
  assert.equal(
    s.transactions.length,
    count,
    'payment replay does not write twice',
  );
  const cart = body(s.row('commerce', cartKey(created.cart.cartId)));
  const order = body(s.row('commerce', orderKey(cart.orderId)));
  const attempt = body(s.row('commerce', attemptKey(cart.paymentAttemptId)));
  assert(worker.cartSchema.safeParse(cart).success);
  assert(expiration.cartSchema.safeParse(cart).success);
  assert(worker.orderSchema.safeParse(order).success);
  assert(worker.paymentAttemptSchema.safeParse(attempt).success);
  for (const key of [
    'displayOrderNumber',
    'GSI1PK',
    'GSI1SK',
    'GSI2PK',
    'GSI2SK',
  ])
    assert(!(key in order));
  for (const event of events)
    assert(
      event.operation === 'expireCart'
        ? expiration.expiryMessageSchema.safeParse(event).success
        : worker.paymentMessageSchema.safeParse(event).success,
    );
  assert(events.length >= 2, 'expiry and payment events generated');
  return JSON.parse(
    JSON.stringify({
      cart,
      order,
      attempt,
      events,
      started,
      rows: [...s.rows],
    }),
  );
}
(async () => {
  process.env.CATALOG_TABLE_NAME = 'synthetic-catalog';
  const probe = `
    module.exports.executionProbe = {
      initialReceiver: this === exports,
      isolatedExports: exports !== module.exports,
      strictThis: (function(){return this})() === undefined,
      assignmentError: (() => { try { Object.freeze({}).x=1 } catch(e) { return e.name } })(),
      localThrow: (() => { try { throw new RangeError('probe') } catch(e) { return e.name } })()
    };
  `;
  const expected = load(baseline + probe, 'probe-installed.cjs').executionProbe;
  assert.deepEqual(expected, {
    initialReceiver: true,
    isolatedExports: true,
    strictThis: true,
    assignmentError: 'TypeError',
    localThrow: 'RangeError',
  });
  const globals = Reflect.ownKeys(globalThis);
  const observed = load(
    candidate.replace(baseline, () => baseline + probe) +
      '\nmodule.exports.executionProbe=installed.executionProbe;',
    'probe-composed.cjs',
  );
  assert.deepEqual(observed.executionProbe, expected);
  assert.deepEqual(Reflect.ownKeys(globalThis), globals);
  assert.deepEqual(Object.keys(packaged), ['handler']);
  for (const routeKey of [
    'GET /admin/products',
    'GET /admin/products/{productId}',
    'GET /admin/drops',
    'PUT /admin/drops/{dropId}/draft',
  ]) {
    const method = routeKey.split(' ')[0];
    const claims = {
      token_use: 'access',
      sub: 'fixture',
      username: 'fixture',
      'cognito:groups': ['batch-and-batter-admins'],
    };
    for (const [token, verb, status] of [
      [undefined, method, 401],
      [{ ...claims, token_use: 'id' }, method, 403],
      [
        { ...claims, 'cognito:groups': 'batch-and-batter-admins-extra' },
        method,
        403,
      ],
      [claims, 'DELETE', 404],
    ]) {
      const result = await packaged.handler({
        routeKey,
        body: '{"admin":true}',
        requestContext: {
          http: { method: verb },
          authorizer: { jwt: { claims: token } },
        },
      });
      assert.equal(result.statusCode, status);
    }
    const bad = await packaged.handler({
      routeKey,
      body: '{',
      pathParameters: { productId: 'invalid', dropId: 'invalid' },
      queryStringParameters: { cursor: '!' },
      requestContext: { http: { method }, authorizer: { jwt: { claims } } },
    });
    assert.equal(bad.statusCode, 400);
  }
  assert.deepEqual(await exercise(composed.review), await exercise(legacy));
  for (const route of [
    'GET /health',
    'GET /admin/me',
    'POST /carts/{cartId}/payment/start',
  ]) {
    const e = {
      routeKey: route,
      requestContext: { http: { method: route.split(' ')[0] } },
      headers: {},
    };
    process.env.PAYMENT_START_ENABLED = 'false';
    assert.deepEqual(await packaged.handler(e), await standalone.handler(e));
  }
  console.log(
    'PASS: exact baseline embedding; installed/candidate Cart, Order, event and state parity; installed worker schemas; quote-free start; reservation/payment idempotency; representative HTTP parity. No external calls.',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
