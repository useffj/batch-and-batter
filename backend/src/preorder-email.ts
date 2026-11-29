import {
  GetCommand,
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { z } from 'zod';
import type { PreorderRepository } from './preorder-repository';
export const emailConfigSchema = z.strictObject({
  senderName: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[^<>\r\n]+$/),
  sender: z.email(),
  recipient: z.email(),
  replyTo: z.email(),
  subject: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[^\r\n]+$/),
});
export class PreorderEmail {
  constructor(
    private db: DynamoDBDocumentClient,
    private commerce: string,
    private orders: PreorderRepository,
    private ses: Pick<SESv2Client, 'send'>,
    private config: z.infer<typeof emailConfigSchema>,
    private now = Date.now,
  ) {
    emailConfigSchema.parse(config);
  }
  async deliver(menuId: string, orderId: string) {
    const o = await this.orders.order(menuId, orderId);
    if (!o || o.state !== 'PAID' || o.customer.email !== this.config.recipient)
      return;
    await this.orders.confirmPaid(menuId, orderId);
    const Key = { PK: 'PREORDER#' + menuId, SK: 'CONFIRMATION#' + orderId };
    const row = (
      await this.db.send(
        new GetCommand({ TableName: this.commerce, Key, ConsistentRead: true }),
      )
    ).Item;
    if (!row || row.recipient !== this.config.recipient)
      throw Error('EMAIL_RECIPIENT_INVALID');
    if (
      row.delivery === 'DISPATCHED' &&
      this.now() - row.dispatchedAt > 60000
    ) {
      await this.db.send(
        new UpdateCommand({
          TableName: this.commerce,
          Key,
          UpdateExpression: 'SET delivery = :unknown',
          ConditionExpression: 'delivery = :dispatched',
          ExpressionAttributeValues: {
            ':unknown': 'UNKNOWN',
            ':dispatched': 'DISPATCHED',
          },
        }),
      );
      return;
    }
    if (row.delivery !== 'PENDING') return;
    try {
      await this.db.send(
        new UpdateCommand({
          TableName: this.commerce,
          Key,
          UpdateExpression:
            'SET delivery = :dispatch, dispatchedAt = :now, subject = :subject',
          ConditionExpression: 'delivery = :pending AND recipient = :recipient',
          ExpressionAttributeValues: {
            ':dispatch': 'DISPATCHED',
            ':pending': 'PENDING',
            ':now': this.now(),
            ':recipient': this.config.recipient,
            ':subject': this.config.subject,
          },
        }),
      );
    } catch (e) {
      if (e instanceof Error && e.name === 'ConditionalCheckFailedException')
        return;
      throw e;
    }
    let state = 'UNKNOWN',
      messageId: string | undefined;
    try {
      const result = await this.ses.send(
        new SendEmailCommand({
          FromEmailAddress: `${this.config.senderName} <${this.config.sender}>`,
          Destination: { ToAddresses: [this.config.recipient] },
          ReplyToAddresses: [this.config.replyTo],
          Content: {
            Simple: {
              Subject: { Charset: 'UTF-8', Data: this.config.subject },
              Body: {
                Text: {
                  Charset: 'UTF-8',
                  Data: `${row.text}\n\nThank you for supporting our little bakery.\n\nThis is a controlled Stripe test order. No real payment or cookie pickup is due.`,
                },
              },
            },
          },
        }),
      );
      if (result.MessageId) {
        state = 'SENT';
        messageId = result.MessageId;
      }
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      if (['TooManyRequestsException', 'LimitExceededException'].includes(name))
        state = 'PENDING';
      else if (
        [
          'MessageRejected',
          'MailFromDomainNotVerifiedException',
          'NotFoundException',
          'BadRequestException',
          'AccountSuspendedException',
          'SendingPausedException',
        ].includes(name)
      )
        state = 'FAILED';
      // Network/unknown outcomes are never automatically retried: SES has no send idempotency key.
    }
    await this.db.send(
      new UpdateCommand({
        TableName: this.commerce,
        Key,
        UpdateExpression:
          'SET delivery = :state, deliveryUpdatedAt = :now' +
          (messageId ? ', messageId = :id' : ''),
        ConditionExpression: 'delivery = :dispatch',
        ExpressionAttributeValues: {
          ':state': state,
          ':now': this.now(),
          ':dispatch': 'DISPATCHED',
          ...(messageId ? { ':id': messageId } : {}),
        },
      }),
    );
  }
}
