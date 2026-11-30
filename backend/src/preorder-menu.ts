import {
  GetCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import {
  ProductIntegrity,
  integrityReadyKey,
  slugKey,
} from './product-integrity';
import { MediaRepository } from './media-repository';
import { mediaKeys } from './media-contract';
import { catalogKeys } from './keys';
import {
  acceptanceMenu,
  parsePreorderMenu,
  type AcceptanceSchedule,
} from './preorder-acceptance';
import { idSchema } from './domain';
import {
  menuSchema,
  denverInstant,
  dayAfter,
  suggestedCapacity,
  fail,
  type Menu,
} from './preorder-domain';
import {
  preorderDraftSchema,
  type PreorderDraft,
} from './preorder-menu-domain';
const draftKey = (menuId: string) => ({
  PK: 'PREORDER#' + menuId,
  SK: 'DRAFT',
});
const menuKey = (menuId: string) => ({ PK: 'PREORDER#' + menuId, SK: 'MENU' });
const pointer = { PK: 'PREORDER_STOREFRONT#V1', SK: 'CURRENT' };
type Actions = NonNullable<TransactWriteCommandInput['TransactItems']>;
export class PreorderMenus {
  private products: ProductIntegrity;
  private media: MediaRepository;
  constructor(
    private db: DynamoDBDocumentClient,
    private catalog: string,
    private commerce: string,
    private now = Date.now,
    private registerForRecovery = false,
    private acceptance?: AcceptanceSchedule,
  ) {
    this.products = new ProductIntegrity(db, catalog);
    this.media = new MediaRepository(db, catalog, now);
  }
  private async get(Key: { PK: string; SK: string }) {
    return (
      await this.db.send(
        new GetCommand({ TableName: this.catalog, Key, ConsistentRead: true }),
      )
    ).Item;
  }
  async draft(menuId: string) {
    const raw = await this.get(draftKey(idSchema.parse(menuId)));
    if (!raw) return;
    const { PK, SK, ...v } = raw;
    return preorderDraftSchema.parse(v);
  }
  async current() {
    const p = await this.get(pointer);
    return p?.menuId as string | undefined;
  }
  async suggestedCapacity() {
    const id = await this.current();
    if (!id) return suggestedCapacity();
    const r = await this.db.send(
      new GetCommand({
        TableName: this.commerce,
        Key: { PK: 'PREORDER#' + id, SK: 'CAPACITY' },
        ConsistentRead: true,
      }),
    );
    return suggestedCapacity(r.Item?.limit);
  }
  async save(input: unknown, expectedRevision: number, extra: Actions = []) {
    const d = preorderDraftSchema.parse(input);
    if (
      this.acceptance &&
      (d.menuId !== this.acceptance.menuId ||
        d.monday !== this.acceptance.monday)
    )
      return fail('PRIVATE_MENU_SCOPE_MISMATCH');
    if (d.state !== 'DRAFT' || d.revision !== expectedRevision + 1)
      return fail('INVALID_DRAFT_REVISION');
    const old = await this.draft(d.menuId);
    if (old?.state === 'PUBLISHED') return fail('MENU_ALREADY_PUBLISHED');
    if ((old?.revision ?? 0) !== expectedRevision)
      return fail('REVISION_CONFLICT');
    for (const l of d.lines) {
      const p = await this.products.getProduct(l.productId);
      if (!p?.active) return fail('PRODUCT_UNAVAILABLE');
    }
    await this.db.send(
      new TransactWriteCommand({
        TransactItems: [
          ...extra,
          {
            Put: {
              TableName: this.catalog,
              Item: { ...draftKey(d.menuId), ...d },
              ConditionExpression: old
                ? 'revision = :r AND #s = :s'
                : 'attribute_not_exists(PK)',
              ...(old
                ? {
                    ExpressionAttributeNames: { '#s': 'state' },
                    ExpressionAttributeValues: {
                      ':r': expectedRevision,
                      ':s': 'DRAFT',
                    },
                  }
                : {}),
            },
          },
        ],
      }),
    );
    return d;
  }
  private async prepare(d: PreorderDraft) {
    if (d.lines.length < 3) return fail('SELECT_THREE_TO_FIVE_FLAVORS');
    const products: Menu['products'] = [],
      checks: Actions = [];
    for (const l of d.lines) {
      const p = await this.products.getProduct(l.productId),
        m = await this.media.manifest(l.productId);
      if (!p?.active) return fail('PRODUCT_UNAVAILABLE');
      if (!p.ingredients.length || !p.allergens.length)
        return fail('PRODUCT_LABEL_DETAILS_REQUIRED');
      if (!m?.images.length) return fail('PRODUCT_PHOTOGRAPH_REQUIRED');
      for (const image of m.images) {
        const asset = await this.media.asset(p.productId, image.mediaId);
        if (!asset || asset.state !== 'ATTACHED')
          return fail('PRODUCT_PHOTOGRAPH_UNAVAILABLE');
      }
      products.push({
        productId: p.productId,
        name: p.name,
        description: p.description,
        ingredients: p.ingredients,
        allergens: p.allergens,
        priceCents: l.priceCents,
        sizeOz: 6,
        active: true,
        productRevision: p.updatedAt,
        photos: m.images,
      });
      checks.push(
        {
          ConditionCheck: {
            TableName: this.catalog,
            Key: catalogKeys.product(p.productId),
            ConditionExpression: 'updatedAt = :r AND active = :active',
            ExpressionAttributeValues: { ':r': p.updatedAt, ':active': true },
          },
        },
        {
          ConditionCheck: {
            TableName: this.catalog,
            Key: slugKey(p.slug),
            ConditionExpression: 'productId = :id AND canonicalSlug = :slug',
            ExpressionAttributeValues: { ':id': p.productId, ':slug': p.slug },
          },
        },
        {
          ConditionCheck: {
            TableName: this.catalog,
            Key: mediaKeys.manifest(p.productId),
            ConditionExpression: 'revision = :r',
            ExpressionAttributeValues: { ':r': m.revision },
          },
        },
      );
    }
    const menu = menuSchema.parse({
      menuId: d.menuId,
      revision: 1,
      status: 'PUBLISHED',
      opensAt: denverInstant(d.monday, d.openingTime),
      closesAt: denverInstant(dayAfter(d.monday, 2), '21:00'),
      timezone: 'America/Denver',
      products,
      pickups: [
        { ...d.friday, date: dayAfter(d.monday, 4) },
        { ...d.saturday, date: dayAfter(d.monday, 5) },
      ].map((p) => ({
        ...p,
        location: d.location,
        instructions: d.instructions,
      })),
    });
    return { menu: acceptanceMenu(menu, this.acceptance), checks };
  }
  async preview(menuId: string) {
    const d = await this.draft(menuId);
    if (!d) return fail('DRAFT_NOT_FOUND');
    return (await this.prepare(d)).menu;
  }
  async publish(menuId: string, revision: number) {
    const d = await this.draft(menuId);
    if (!d) return fail('DRAFT_NOT_FOUND');
    if (d.state === 'PUBLISHED')
      return parsePreorderMenu(
        (({ PK, SK, ...v }) => v)((await this.get(menuKey(menuId)))!),
        this.acceptance,
      );
    if (d.revision !== revision) return fail('REVISION_CONFLICT');
    const { menu, checks } = await this.prepare(d);
    if (this.now() >= Date.parse(menu.closesAt)) return fail('DEADLINE_PASSED');
    const current = await this.get(pointer);
    if (current) {
      const previous = await this.get(menuKey(current.menuId));
      if (!previous || this.now() < Date.parse(previous.closesAt))
        return fail('CURRENT_WEEK_STILL_OPEN');
    }
    const actions: Actions = [
      ...(this.registerForRecovery
        ? [
            {
              Put: {
                TableName: this.catalog,
                Item: { PK: 'PREORDER_REGISTRY#V1', SK: menuId, menuId },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
          ]
        : []),
      {
        ConditionCheck: {
          TableName: this.catalog,
          Key: integrityReadyKey,
          ConditionExpression: '#s = :s AND #v = :v',
          ExpressionAttributeNames: { '#s': 'state', '#v': 'version' },
          ExpressionAttributeValues: { ':s': 'READY', ':v': 1 },
        },
      },
      ...checks,
      {
        Put: {
          TableName: this.catalog,
          Item: {
            ...draftKey(menuId),
            ...d,
            revision: d.revision + 1,
            state: 'PUBLISHED',
          },
          ConditionExpression: 'revision = :r AND #s = :s',
          ExpressionAttributeNames: { '#s': 'state' },
          ExpressionAttributeValues: { ':r': revision, ':s': 'DRAFT' },
        },
      },
      {
        Put: {
          TableName: this.catalog,
          Item: { ...menuKey(menuId), ...menu },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      {
        Put: {
          TableName: this.commerce,
          Item: {
            PK: 'PREORDER#' + menuId,
            SK: 'CAPACITY',
            menuId,
            revision: 1,
            limit: d.capacity,
            paid: 0,
            pending: 0,
            retained: 0,
            paused: false,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      {
        Put: {
          TableName: this.catalog,
          Item: { ...pointer, menuId, revision: (current?.revision ?? 0) + 1 },
          ConditionExpression: current
            ? 'revision = :r'
            : 'attribute_not_exists(PK)',
          ...(current
            ? { ExpressionAttributeValues: { ':r': current.revision } }
            : {}),
        },
      },
    ];
    try {
      await this.db.send(new TransactWriteCommand({ TransactItems: actions }));
    } catch (e) {
      const saved = await this.get(menuKey(menuId));
      if (saved && (await this.draft(menuId))?.state === 'PUBLISHED')
        return parsePreorderMenu(
          (({ PK, SK, ...value }) => value)(saved),
          this.acceptance,
        );
      throw e;
    }
    return menu;
  }
}
