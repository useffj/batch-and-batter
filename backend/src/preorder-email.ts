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
    .regex(/^[\x20-\x7e]+$/)
    .regex(/^[^<>]+$/),
  sender: z.email(),
  recipient: z.email(),
  replyTo: z.email(),
  subject: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[^\r\n]+$/),
});
export function emailSender(config: z.infer<typeof emailConfigSchema>) {
  // RFC 5322 quoted-string: the configured name contains a period, which
  // cannot appear in an unquoted modern phrase. Escape both quote and slash.
  const name = config.senderName.replace(/[\\"]/g, '\\$&');
  return `"${name}" <${config.sender}>`;
}
export function emailFailure(error: unknown) {
  const e = error as {
    name?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  } | null;
  const status = e?.$metadata?.httpStatusCode;
  const httpStatus =
    typeof status === 'number' && status >= 100 && status <= 599 ? status : 0;
  const known = new Set([
    'AccessDenied',
    'AccessDeniedException',
    'ForbiddenException',
    'InvalidParameterValue',
    'InvalidParameterValueException',
    'MessageRejected',
    'MessageRejectedException',
    'MailFromDomainNotVerifiedException',
    'NotFoundException',
    'BadRequestException',
    'AccountSuspendedException',
    'SendingPausedException',
    'TooManyRequestsException',
    'LimitExceededException',
    'ThrottlingException',
    'TimeoutError',
    'ExpiredToken',
    'InvalidClientTokenId',
    'SignatureDoesNotMatch',
  ]);
  // Never persist/log the arbitrary exception message, stack, headers or body.
  const code =
    typeof e?.name === 'string' && known.has(e.name) ? e.name : 'UNCLASSIFIED';
  const rejected = httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408;
  const throttled =
    rejected &&
    [
      'TooManyRequestsException',
      'LimitExceededException',
      'ThrottlingException',
    ].includes(code);
  return {
    state: throttled ? 'PENDING' : rejected ? 'FAILED' : 'UNKNOWN',
    code,
    httpStatus,
  };
}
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
      messageId: string | undefined,
      deliveryCode = 'MISSING_MESSAGE_ID',
      deliveryHttpStatus = 0;
    try {
      const result = await this.ses.send(
        new SendEmailCommand({
          FromEmailAddress: emailSender(this.config),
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
        deliveryCode = 'ACCEPTED';
      }
      deliveryHttpStatus = result.$metadata?.httpStatusCode ?? 0;
    } catch (e) {
      const failure = emailFailure(e);
      state = failure.state;
      deliveryCode = failure.code;
      deliveryHttpStatus = failure.httpStatus;
      // Network/unknown outcomes are never automatically retried: SES has no send idempotency key.
    }
    if (state !== 'SENT')
      console.warn(
        'preorder.email.result',
        JSON.stringify({
          delivery: state,
          code: deliveryCode,
          httpStatus: deliveryHttpStatus,
        }),
      );
    await this.db.send(
      new UpdateCommand({
        TableName: this.commerce,
        Key,
        UpdateExpression:
          'SET delivery = :state, deliveryUpdatedAt = :now, deliveryCode = :code, deliveryHttpStatus = :http' +
          (messageId ? ', messageId = :id' : ''),
        ConditionExpression: 'delivery = :dispatch',
        ExpressionAttributeValues: {
          ':state': state,
          ':now': this.now(),
          ':dispatch': 'DISPATCHED',
          ':code': deliveryCode,
          ':http': deliveryHttpStatus,
          ...(messageId ? { ':id': messageId } : {}),
        },
      }),
    );
  }
}
