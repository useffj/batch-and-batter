// Local-only composition of real Product, Media and Preorder repositories.
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  DynamoDBClient,
  CreateTableCommand,
  DeleteTableCommand,
} from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  PutCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  ProductIntegrity,
  integrityReadyKey,
} from '../dist/src/product-integrity.js';
import { productWriter } from '../dist/src/shared-product-writer.js';
import { MediaRepository } from '../dist/src/media-repository.js';
import {
  MediaOrchestration,
  processMedia,
} from '../dist/src/media-orchestration.js';
import { adminMedia } from '../dist/src/admin-media.js';
import { productSummary } from '../dist/src/admin-catalog.js';
import { requireAdmin } from '../dist/src/admin-auth.js';
import { PreorderRepository } from '../dist/src/preorder-repository.js';
import { PreorderMenus } from '../dist/src/preorder-menu.js';
import { PreorderPayments } from '../dist/src/preorder-payments.js';
import {
  quote,
  bagSchema,
  availability,
  capacitySummary,
  digest,
} from '../dist/src/preorder-domain.js';
import {
  productionReport,
  productionCsv,
} from '../dist/src/preorder-production.js';
import { generateUlid } from '../dist/src/ulid.js';
import { processImage } from '../../media-processor/src/process-image.mjs';
import { LocalPreorderProvider } from './local-preorder-provider.mjs';
const subject = 'local-preview-owner';
export const localAdminClaims = {
  sub: subject,
  username: 'local-owner',
  token_use: 'access',
  'cognito:groups': ['batch-and-batter-admins'],
};
const event = (
  routeKey,
  method,
  body,
  params = {},
  headers = {},
  claims = localAdminClaims,
) => ({
  routeKey,
  requestContext: {
    http: { method },
    ...(claims ? { authorizer: { jwt: { claims } } } : {}),
  },
  headers: { 'content-type': 'application/json', ...headers },
  pathParameters: params,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const retry = async (fn) => {
  for (let i = 0; i < 10; i++) {
    try {
      return await fn();
    } catch (e) {
      if (
        ![
          'TransactionCanceledException',
          'TransactionConflictException',
        ].includes(e.name)
      )
        throw e;
      await new Promise((r) => setTimeout(r, 15 + i * 10));
    }
  }
  throw Error('PLEASE_RETRY_SAME_REQUEST');
};
const hash = (b) => createHash('sha256').update(b).digest('hex');
export async function integratedStore({ seed = true } = {}) {
  const client = new DynamoDBClient({
    region: 'local',
    endpoint: 'http://127.0.0.1:18765',
    credentials: { accessKeyId: 'LOCALONLY', secretAccessKey: 'LOCALONLY' },
    maxAttempts: 1,
  });
  client.middlewareStack.add(
    (next) => async (args) => {
      if (args.request.hostname !== '127.0.0.1' || args.request.port !== 18765)
        throw Error('Non-local endpoint blocked');
      return next(args);
    },
    { step: 'finalizeRequest', name: 'localOnly' },
  );
  const db = DynamoDBDocumentClient.from(client),
    suffix = randomUUID(),
    catalog = 'bb-integrated-local-catalog-' + suffix,
    commerce = 'bb-integrated-local-commerce-' + suffix,
    created = [];
  for (const TableName of [catalog, commerce]) {
    await client.send(
      new CreateTableCommand({
        TableName,
        KeySchema: [
          { AttributeName: 'PK', KeyType: 'HASH' },
          { AttributeName: 'SK', KeyType: 'RANGE' },
        ],
        AttributeDefinitions: [
          { AttributeName: 'PK', AttributeType: 'S' },
          { AttributeName: 'SK', AttributeType: 'S' },
        ],
        BillingMode: 'PAY_PER_REQUEST',
      }),
    );
    created.push(TableName);
  }
  await db.send(
    new PutCommand({
      TableName: catalog,
      Item: { ...integrityReadyKey, version: 1, state: 'READY' },
    }),
  );
  let now = Date.parse('2026-12-01T18:00:00Z'),
    draftId;
  const pricing = {
    policyId: 'LOCAL_SIMULATION_ZERO_TAX_FEES',
    calculate: () => ({ taxCents: 0, feeCents: 0 }),
  };
  const products = new ProductIntegrity(db, catalog),
    writer = productWriter(() => products),
    media = new MediaRepository(db, catalog),
    menus = new PreorderMenus(db, catalog, commerce, () => now),
    orders = new PreorderRepository(db, catalog, commerce, pricing, () => now),
    provider = new LocalPreorderProvider(db, commerce, () => now),
    payments = new PreorderPayments(orders, db, commerce, provider, () => now);
  const files = new Map(),
    staging = new Map();
  const storage = {
    async preflight() {},
    async authorize(i) {
      return {
        url: '/__preview/media-upload/' + i.productId + '/' + i.uploadId,
        fields: {},
        expiresAt: Date.now() + 300000,
      };
    },
    async source(i) {
      const b = staging.get(i.uploadId);
      if (!b) throw Error('SOURCE_UNAVAILABLE');
      return b;
    },
    async output(i, attempt, v) {
      const key = `approved/products/${i.productId}/${i.mediaId}/${attempt}/${v.size}.${v.format}`;
      files.set(key, v.data);
      return key;
    },
  };
  const dispatch = {
    async invoke(i) {
      await processMedia(
        {
          version: 1,
          productId: i.productId,
          subject: i.subject,
          uploadId: i.uploadId,
        },
        media,
        storage,
        processImage,
      );
    },
  };
  const orchestration = new MediaOrchestration(media, storage, dispatch);
  async function listProducts() {
    const result = [];
    let key;
    do {
      const page = await db.send(
        new ScanCommand({
          TableName: catalog,
          ConsistentRead: true,
          ExclusiveStartKey: key,
        }),
      );
      for (const r of page.Items ?? [])
        if (r.PK.startsWith('PRODUCT#') && r.SK === 'META') {
          const { PK, SK, ...p } = r;
          result.push(p);
        }
      key = page.LastEvaluatedKey;
    } while (key);
    return result.sort((a, b) => a.name.localeCompare(b.name));
  }
  async function productRequest(path, method, body, headers = {}) {
    const parts = path.split('?')[0].split('/').filter(Boolean),
      id = parts[3],
      query = new URL('http://local' + path).searchParams;
    if (method === 'GET') {
      if (query.has('creationKey'))
        return {
          creation:
            (await products.result({ subject, key: query.get('creationKey') }))
              ?.product ?? null,
        };
      if (id) {
        const product = await products.getProduct(id);
        if (!product) throw Error('PRODUCT_NOT_FOUND');
        return { product };
      }
      return {
        products: (await listProducts()).map(productSummary),
        nextCursor: null,
        loadedAt: new Date().toISOString(),
      };
    }
    const { revision, ...fields } = body;
    const result = await writer(
      event(
        method === 'POST'
          ? 'POST /admin/products'
          : 'PUT /admin/products/{productId}',
        method,
        fields,
        { productId: id },
        { ...headers, ...(revision ? { 'if-match': revision } : {}) },
      ),
    );
    const value = JSON.parse(result.body);
    if (result.statusCode >= 400)
      throw Object.assign(Error(value.message ?? value.code), {
        code: value.code,
        status: result.statusCode,
      });
    return value;
  }
  async function mediaRequest(target, method = 'GET', body, key) {
    let route = method + ' /admin/products/{productId}/media',
      params = { productId: target.productId };
    if (target.kind === 'uploads') route += '/uploads';
    if (['status', 'complete'].includes(target.kind)) {
      route += '/uploads/{uploadId}';
      params.uploadId = target.itemId;
      if (target.kind === 'complete') route += '/complete';
    }
    if (target.kind === 'asset') {
      route += '/assets/{mediaId}';
      params.mediaId = target.itemId;
    }
    const e = event(
      route,
      method,
      body,
      params,
      key ? { 'idempotency-key': key } : {},
    );
    if (target.kind === 'ready')
      e.queryStringParameters = {
        view: 'ready',
        ...(target.after ? { after: target.after } : {}),
      };
    const r = await adminMedia(
      e,
      () => ({ getProduct: (id) => products.getProduct(id) }),
      () => media,
      subject,
      orchestration,
    );
    return r.body;
  }
  async function upload(productId, uploadId, bytes) {
    const i = await media.upload(productId, subject, uploadId);
    if (
      !i ||
      i.state !== 'PENDING' ||
      i.authorizationExpiresAt < Date.now() ||
      i.request.bytes !== bytes.length ||
      i.request.sha256 !== hash(bytes)
    )
      throw Error('INVALID_UPLOAD');
    staging.set(uploadId, bytes);
    return { ok: true };
  }
  async function attach(productId, bytes, alt) {
    const request = {
        bytes: bytes.length,
        contentType: 'image/png',
        sha256: hash(bytes),
      },
      r = await mediaRequest(
        { productId, kind: 'uploads' },
        'POST',
        request,
        randomUUID(),
      );
    await upload(productId, r.upload.uploadId, bytes);
    await mediaRequest(
      { productId, kind: 'complete', itemId: r.upload.uploadId },
      'POST',
      {},
    );
    const m = await media.manifest(productId);
    await mediaRequest({ productId, kind: 'manifest' }, 'PUT', {
      expectedRevision: m?.revision ?? 0,
      images: [...(m?.images ?? []), { mediaId: r.upload.mediaId, alt }],
    });
    return r.upload.mediaId;
  }
  async function currentMenu() {
    const id = await menus.current();
    return id ? orders.menu(id) : null;
  }
  async function makeDraft() {
    draftId = generateUlid();
    const current = await currentMenu();
    let monday = '2026-11-30';
    if (current)
      monday = new Date(Date.parse(current.opensAt) + 7 * 86400000)
        .toISOString()
        .slice(0, 10);
    const d = {
      menuId: draftId,
      revision: 1,
      state: 'DRAFT',
      monday,
      openingTime: '09:00',
      lines: [],
      friday: { startTime: '13:00', endTime: '15:00' },
      saturday: { startTime: '13:00', endTime: '15:00' },
      location: 'Illustrative Denver pickup point',
      instructions:
        'Bring your order reference during your selected pickup window. Sample location only.',
      capacity: await menus.suggestedCapacity(),
    };
    return menus.save(d, 0);
  }
  if (seed) {
    const bytes = await readFile(
      new URL('../../web/preview/preorder/cookies.png', import.meta.url),
    );
    for (const [index, name] of [
      'Chocolate chunk',
      'Cookies & cream',
      'Lemon sugar',
    ].entries()) {
      const { product } = await productRequest(
        '/api/admin/products',
        'POST',
        {
          name,
          slug: ['chocolate-chunk', 'cookies-cream', 'lemon-sugar'][index],
          description: [
            'Golden edges, a soft brown-butter center, and pools of dark chocolate.',
            'A tender vanilla cookie with chocolate cookie crumbles and white chocolate.',
            'Bright lemon zest, a tender center, and a sparkling sugar finish.',
          ][index],
          ingredients: [
            'Wheat flour',
            'Butter',
            'Sugar',
            'Eggs',
            index === 2 ? 'Lemon zest' : 'Chocolate',
          ],
          allergens: ['Wheat', 'Milk', 'Eggs', ...(index === 1 ? ['Soy'] : [])],
          active: true,
        },
        { 'idempotency-key': randomUUID() },
      );
      await attach(
        product.productId,
        bytes,
        'Illustrative cookie photograph for ' +
          name +
          '. Actual bakery photography pending.',
      );
    }
    await makeDraft();
  }
  async function publicOrder(o) {
    const { accessHash, fingerprint, providerEventId, intentId, ...safe } = o;
    return {
      ...safe,
      confirmation: await orders.confirmation(o.quote.menuId, o.orderId),
      fulfillment: await orders.fulfillment(o.quote.menuId, o.orderId),
    };
  }
  const store = {
    db,
    catalog,
    commerce,
    products,
    media,
    menus,
    orders,
    provider,
    payments,
    productRequest,
    mediaRequest,
    upload,
    attach,
    makeDraft,
    setNow(value) {
      if (!Number.isSafeInteger(value)) throw Error('INVALID_CLOCK');
      now = value;
    },
    get now() {
      return now;
    },
    async image(productId, mediaId, publicMenuId) {
      if (publicMenuId) {
        const menu = await orders.menu(publicMenuId);
        if (
          !menu.products.some(
            (p) =>
              p.productId === productId &&
              p.photos?.some((i) => i.mediaId === mediaId),
          )
        )
          throw Error('IMAGE_NOT_PUBLISHED');
      }
      const asset = await media.asset(productId, mediaId);
      if (!asset || !['READY', 'ATTACHED', 'RETIRED'].includes(asset.state))
        throw Error('IMAGE_UNAVAILABLE');
      const v =
        asset.result.variants.find(
          (v) => v.size === 960 && v.format === 'webp',
        ) ?? asset.result.variants.find((v) => v.format === 'webp');
      const bytes = files.get(v.key);
      if (!bytes) throw Error('IMAGE_UNAVAILABLE');
      return { bytes, contentType: 'image/webp' };
    },
    async request(path, b = {}, claims = localAdminClaims) {
      if (path.startsWith('admin/'))
        requireAdmin(
          event('GET /admin/preorder', 'GET', undefined, {}, {}, claims),
        );
      const menu = await currentMenu();
      if (path === 'shop')
        return {
          menu,
          status: menu
            ? availability(menu, await orders.capacity(menu.menuId), now)
            : 'UNPUBLISHED',
          now,
        };
      if (path === 'admin/state') {
        const snapshot = menu
          ? await orders.consistentOrders(menu.menuId)
          : null;
        return {
          menu,
          draft: draftId ? await menus.draft(draftId) : null,
          products: await Promise.all(
            (await listProducts()).map(async (p) => ({
              ...p,
              photos: (await media.manifest(p.productId))?.images ?? [],
            })),
          ),
          capacity: snapshot ? capacitySummary(snapshot.capacity) : null,
          status: menu
            ? availability(menu, snapshot.capacity, now)
            : 'UNPUBLISHED',
          now,
          report: productionReport(snapshot?.orders ?? []),
          orders: await Promise.all((snapshot?.orders ?? []).map(publicOrder)),
        };
      }
      if (path === 'admin/draft/new') return makeDraft();
      if (path === 'admin/draft/save') {
        const d = await menus.save(b.draft, b.expectedRevision);
        draftId = d.menuId;
        return d;
      }
      if (path === 'admin/draft/preview') return menus.preview(b.menuId);
      if (path === 'admin/draft/publish')
        return menus.publish(b.menuId, b.revision);
      if (path === 'admin/media')
        return mediaRequest(b.target, b.method, b.body, b.key);
      if (path === 'admin/limit')
        return orders.setLimit(b.menuId, b.revision, b.limit);
      if (path === 'admin/pause')
        return orders.setPaused(b.menuId, b.revision, b.paused);
      if (path === 'admin/collect')
        return orders.collect(b.menuId, b.orderId, b.requestId, subject);
      if (path === 'admin/csv') {
        if (!menu) throw Error('MENU_UNAVAILABLE');
        return productionCsv(
          productionReport((await orders.consistentOrders(menu.menuId)).orders),
        );
      }
      if (path === 'admin/clock') {
        if (!['TUESDAY', 'DEADLINE', 'FRIDAY', 'SATURDAY'].includes(b.time))
          throw Error('INVALID_CLOCK');
        const m = menu ?? (await menus.preview(draftId));
        now =
          b.time === 'DEADLINE'
            ? Date.parse(m.closesAt)
            : b.time === 'TUESDAY'
              ? Date.parse(m.opensAt) + 86400000
              : Date.parse(
                  m.pickups[b.time === 'FRIDAY' ? 0 : 1].date + 'T20:00:00Z',
                );
        return { now };
      }
      if (path === 'quote') {
        if (!menu) throw Error('MENU_UNAVAILABLE');
        return quote(menu, bagSchema.parse(b.bag), b.pickupDate, pricing);
      }
      if (path === 'begin')
        return publicOrder(await retry(() => payments.start(b)));
      if (path === 'order') {
        const o = await orders.authorized(b.menuId, b.orderId, b.accessToken);
        return publicOrder(o);
      }
      if (path === 'recover') {
        await orders.authorized(b.menuId, b.orderId, b.accessToken);
        return publicOrder(
          await retry(() => payments.continue(b.menuId, b.orderId)),
        );
      }
      // This adapter is the only source of simulated provider state; it is never packaged for hosting.
      if (path === 'simulate') {
        const o = await orders.authorized(b.menuId, b.orderId, b.accessToken);
        if (!o.intentId) {
          await payments.continue(b.menuId, b.orderId);
          return publicOrder(await orders.order(b.menuId, b.orderId));
        }
        await provider.transition(o.intentId, b.outcome);
        return publicOrder(
          await retry(() => payments.reconcile(b.menuId, b.orderId)),
        );
      }
      throw Error('NOT_FOUND');
    },
    close() {
      return (closing ??= (async () => {
        for (const TableName of created)
          await client.send(new DeleteTableCommand({ TableName }));
        files.clear();
        staging.clear();
        client.destroy();
      })());
    },
  };
  let closing;
  return store;
}
