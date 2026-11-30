import {
  GetCommand,
  ScanCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { PreorderMenus } from './preorder-menu';
import { PreorderRepository } from './preorder-repository';
import { PreorderMedia } from './preorder-shared-media';
import { ProductIntegrity } from './product-integrity';
import { productSchema, idSchema } from './domain';
import { generateUlid } from './ulid';
import {
  availability,
  capacitySummary,
  quote,
  bagSchema,
  localParts,
  dayAfter,
  type Preorder,
} from './preorder-domain';
import { preorderDraftSchema } from './preorder-menu-domain';
import { productionReport, productionCsv } from './preorder-production';
import { devPricing, hostedNames } from './preorder-hosted-config';
import {
  parsePreorderMenu,
  type AcceptanceSchedule,
} from './preorder-acceptance';
export async function publicPreorder(orders: PreorderRepository, o: Preorder) {
  const { accessHash, fingerprint, providerEventId, intentId, ...safe } = o;
  const confirmation = await orders.confirmation(o.quote.menuId, o.orderId);
  if (confirmation) {
    delete confirmation.text;
    delete confirmation.messageId;
  }
  return {
    ...safe,
    ...(confirmation ? { confirmation } : {}),
    fulfillment: await orders.fulfillment(o.quote.menuId, o.orderId),
  };
}
const menuRequest = z.strictObject({
  menuId: idSchema,
  revision: z.number().int().positive(),
});
export class HostedPreorderService {
  readonly orders: PreorderRepository;
  readonly menus: PreorderMenus;
  readonly media: PreorderMedia;
  constructor(
    private db: DynamoDBDocumentClient,
    private subject: string,
    private invokePayment: (action: string, body: unknown) => Promise<unknown>,
    private now = Date.now,
    private acceptance?: AcceptanceSchedule,
  ) {
    this.orders = new PreorderRepository(
      db,
      hostedNames.catalog,
      hostedNames.commerce,
      devPricing,
      now,
      {
        confirmationDelivery: 'PENDING',
        parseMenu: (raw) => parsePreorderMenu(raw, acceptance),
      },
    );
    this.menus = new PreorderMenus(
      db,
      hostedNames.catalog,
      hostedNames.commerce,
      now,
      true,
      acceptance,
    );
    this.media = new PreorderMedia(
      db,
      new ProductIntegrity(db, hostedNames.catalog),
    );
  }
  private pointer() {
    return { PK: 'PREORDER_ADMIN#V1', SK: 'DRAFT#' + this.subject };
  }
  private async draftPointer() {
    return (
      await this.db.send(
        new GetCommand({
          TableName: hostedNames.catalog,
          Key: this.pointer(),
          ConsistentRead: true,
        }),
      )
    ).Item;
  }
  private async makeDraft() {
    const pointer = await this.draftPointer();
    if (pointer) {
      const existing = await this.menus.draft(pointer.menuId);
      if (this.acceptance && pointer.menuId !== this.acceptance.menuId)
        throw Error('PRIVATE_MENU_SCOPE_MISMATCH');
      if (existing?.state === 'DRAFT') return existing;
      if (this.acceptance) throw Error('PRIVATE_MENU_ALREADY_PUBLISHED');
    }
    const today = localParts(new Date(this.now()).toISOString()).date;
    const weekday = new Date(today + 'T12:00:00Z').getUTCDay();
    let monday = dayAfter(today, weekday === 0 ? 1 : 1 - weekday);
    if (weekday > 3) monday = dayAfter(monday, 7);
    const current = await this.menus.current();
    if (current) {
      const m = await this.orders.menu(current);
      if (monday <= localParts(m.opensAt).date)
        monday = dayAfter(localParts(m.opensAt).date, 7);
    }
    if (this.acceptance) monday = this.acceptance.monday;
    const menuId = this.acceptance?.menuId ?? generateUlid();
    const draft = await this.menus.save(
      {
        menuId,
        revision: 1,
        state: 'DRAFT',
        monday,
        openingTime: '09:00',
        lines: [],
        friday: { startTime: '13:00', endTime: '15:00' },
        saturday: { startTime: '13:00', endTime: '15:00' },
        location: 'Controlled test pickup location — confirm before publishing',
        instructions: 'Controlled test only. No real cookie pickup is due.',
        capacity: await this.menus.suggestedCapacity(),
      },
      0,
      [
        {
          Put: {
            TableName: hostedNames.catalog,
            Item: { ...this.pointer(), menuId },
            ConditionExpression: pointer
              ? 'menuId = :prior'
              : 'attribute_not_exists(PK)',
            ...(pointer
              ? { ExpressionAttributeValues: { ':prior': pointer.menuId } }
              : {}),
          },
        },
      ],
    );
    return draft;
  }
  async request(path: string, input: unknown = {}) {
    if (['begin', 'recover', 'payment-action'].includes(path))
      return this.invokePayment(path, input);
    const currentId = await this.menus.current(),
      menu = currentId ? await this.orders.menu(currentId) : null;
    if (path === 'shop')
      return {
        menu,
        status: menu
          ? availability(
              menu,
              await this.orders.capacity(menu.menuId),
              this.now(),
            )
          : 'UNPUBLISHED',
        now: this.now(),
        acceptanceSchedule: this.acceptance ?? null,
      };
    if (path === 'admin/state') {
      const snapshot = menu
        ? await this.orders.consistentOrders(menu.menuId)
        : null;
      const products = [];
      let cursor: Record<string, unknown> | undefined;
      do {
        const page = await this.db.send(
          new ScanCommand({
            TableName: hostedNames.catalog,
            ConsistentRead: true,
            ExclusiveStartKey: cursor,
            FilterExpression: 'begins_with(PK, :product) AND SK = :meta',
            ExpressionAttributeValues: {
              ':product': 'PRODUCT#',
              ':meta': 'META',
            },
          }),
        );
        for (const row of page.Items ?? []) {
          const { PK, SK, ...raw } = row;
          const p = productSchema.parse(raw);
          products.push({
            ...p,
            photos:
              (await this.media.repository.manifest(p.productId))?.images ?? [],
          });
        }
        cursor = page.LastEvaluatedKey;
      } while (cursor);
      const pointer = await this.draftPointer();
      return {
        menu,
        draft: pointer ? await this.menus.draft(pointer.menuId) : null,
        products: products.sort((a, b) => a.name.localeCompare(b.name)),
        capacity: snapshot ? capacitySummary(snapshot.capacity) : null,
        status:
          menu && snapshot
            ? availability(menu, snapshot.capacity, this.now())
            : 'UNPUBLISHED',
        now: this.now(),
        acceptanceSchedule: this.acceptance ?? null,
        report: productionReport(snapshot?.orders ?? []),
        orders: await Promise.all(
          (snapshot?.orders ?? []).map((o) => publicPreorder(this.orders, o)),
        ),
      };
    }
    if (path === 'admin/draft/new') {
      z.strictObject({}).parse(input);
      return this.makeDraft();
    }
    if (path === 'admin/draft/save') {
      const b = z
        .strictObject({
          draft: z.unknown(),
          expectedRevision: z.number().int().nonnegative(),
        })
        .parse(input);
      const draft = preorderDraftSchema.parse(b.draft);
      const pointer = await this.draftPointer();
      if (pointer?.menuId !== draft.menuId) throw Error('DRAFT_NOT_CURRENT');
      return this.menus.save(draft, b.expectedRevision);
    }
    if (path === 'admin/draft/preview')
      return this.menus.preview(
        z.strictObject({ menuId: idSchema }).parse(input).menuId,
      );
    if (path === 'admin/draft/publish') {
      const b = menuRequest.parse(input);
      return this.menus.publish(b.menuId, b.revision);
    }
    if (path === 'admin/media') return this.media.request(input, this.subject);
    if (path === 'admin/limit') {
      const b = menuRequest
        .extend({ limit: z.number().int().positive().max(1000000) })
        .parse(input);
      return this.orders.setLimit(b.menuId, b.revision, b.limit);
    }
    if (path === 'admin/pause') {
      const b = menuRequest.extend({ paused: z.boolean() }).parse(input);
      return this.orders.setPaused(b.menuId, b.revision, b.paused);
    }
    if (path === 'admin/collect') {
      const b = z
        .strictObject({
          menuId: idSchema,
          orderId: z.string().regex(/^[a-f0-9]{64}$/),
          requestId: z.uuid(),
        })
        .parse(input);
      return this.orders.collect(
        b.menuId,
        b.orderId,
        b.requestId,
        this.subject,
      );
    }
    if (path === 'admin/csv') {
      if (!menu) throw Error('MENU_UNAVAILABLE');
      return productionCsv(
        productionReport(
          (await this.orders.consistentOrders(menu.menuId)).orders,
        ),
      );
    }
    if (path === 'quote') {
      const b = z
        .strictObject({ bag: bagSchema, pickupDate: z.iso.date() })
        .parse(input);
      if (!menu) throw Error('MENU_UNAVAILABLE');
      return quote(menu, b.bag, b.pickupDate, devPricing);
    }
    if (path === 'order') {
      const b = orderAccess.parse(input);
      return publicPreorder(
        this.orders,
        await this.orders.authorized(b.menuId, b.orderId, b.accessToken),
      );
    }
    throw Error('NOT_FOUND');
  }
}
export const orderAccess = z.strictObject({
  menuId: idSchema,
  orderId: z.string().regex(/^[a-f0-9]{64}$/),
  accessToken: z.string().regex(/^[a-f0-9]{64}$/),
});
