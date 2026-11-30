import {
  GetCommand,
  type DynamoDBDocumentClient,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { idSchema } from './domain';
import { fail } from './preorder-domain';
export const controlKey = { PK: 'PREORDER_CONTROL#DEV', SK: 'STATE' };
export const controlSchema = z
  .strictObject({
    version: z.literal(1),
    revision: z.number().int().positive(),
    enabled: z.boolean(),
    runId: z.uuid(),
    menuId: idSchema,
    subject: z.string().min(1).max(256),
    recipient: z.email(),
    opensAt: z.iso.datetime(),
    validUntil: z.iso.datetime(),
    pricingPolicy: z.literal('CONTROLLED_DEV_ZERO_TAX_FEES'),
  })
  .refine(
    (v) =>
      Date.parse(v.validUntil) > Date.parse(v.opensAt) &&
      Date.parse(v.validUntil) - Date.parse(v.opensAt) <= 2 * 3600000,
  );
export class PreorderControl {
  constructor(
    private db: DynamoDBDocumentClient,
    private table: string,
    private now = Date.now,
    private scope?: { menuId: string; runId: string },
  ) {}
  async read() {
    const raw = (
      await this.db.send(
        new GetCommand({
          TableName: this.table,
          Key: controlKey,
          ConsistentRead: true,
        }),
      )
    ).Item;
    if (!raw) return;
    const { PK, SK, ...value } = raw;
    return controlSchema.parse(value);
  }
  async permits(menuId: string, recipient: string, subject?: string) {
    const c = await this.read();
    if (
      !c ||
      !c.enabled ||
      (this.scope !== undefined &&
        (c.menuId !== this.scope.menuId || c.runId !== this.scope.runId)) ||
      c.menuId !== menuId ||
      c.recipient !== recipient ||
      (subject !== undefined && c.subject !== subject) ||
      this.now() < Date.parse(c.opensAt) ||
      this.now() >= Date.parse(c.validUntil)
    )
      return;
    return c;
  }
  async admission(
    menuId: string,
    recipient: string,
    subject: string,
  ): Promise<NonNullable<TransactWriteCommandInput['TransactItems']>> {
    const c = await this.permits(menuId, recipient, subject);
    if (!c) return fail('PAYMENT_ADMISSION_CLOSED');
    return [
      {
        ConditionCheck: {
          TableName: this.table,
          Key: controlKey,
          ConditionExpression:
            'revision = :r AND enabled = :yes AND validUntil > :now AND opensAt <= :now',
          ExpressionAttributeValues: {
            ':r': c.revision,
            ':yes': true,
            ':now': new Date(this.now()).toISOString(),
          },
        },
      },
    ];
  }
}
