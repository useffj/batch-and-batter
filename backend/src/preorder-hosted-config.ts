import { z } from 'zod';
import { emailConfigSchema } from './preorder-email';
import { acceptanceScheduleSchema } from './preorder-acceptance';
export const hostedNames = {
  region: 'us-east-2',
  catalog: 'batch-and-batter-dev-catalog',
  commerce: 'batch-and-batter-dev-commerce',
  operations: 'batch-and-batter-dev-operations',
  bucket: 'batch-and-batter-dev-product-media-302154194958-us-east-2',
  processor:
    'arn:aws:lambda:us-east-2:302154194958:function:batch-and-batter-dev-media-processor',
  worker:
    'arn:aws:lambda:us-east-2:302154194958:function:batch-and-batter-dev-preorder-worker',
};
export function hostedConfig(env: NodeJS.ProcessEnv = process.env) {
  if (
    env.AWS_REGION !== hostedNames.region ||
    env.CATALOG_TABLE_NAME !== hostedNames.catalog ||
    env.COMMERCE_TABLE_NAME !== hostedNames.commerce ||
    env.OPERATIONS_TABLE_NAME !== hostedNames.operations ||
    env.PREORDER_MODE !== 'CONTROLLED_DEV' ||
    env.PAYMENT_START_ENABLED !== 'false'
  )
    throw Error('PREORDER_CONFIGURATION_INVALID');
  return {
    ...hostedNames,
    // Cognito subjects are GUID-shaped, but do not require RFC UUID variant bits.
    // Authorization still compares the authenticated subject to this exact value.
    owner: z.guid().parse(env.PREORDER_OWNER_SUB),
    recipient: z.email().parse(env.PREORDER_EMAIL_RECIPIENT),
    acceptance: env.PREORDER_ACCEPTANCE_SCHEDULE
      ? acceptanceScheduleSchema.parse(
          JSON.parse(env.PREORDER_ACCEPTANCE_SCHEDULE),
        )
      : undefined,
  };
}
export function hostedEmailConfig(env: NodeJS.ProcessEnv = process.env) {
  return emailConfigSchema.parse({
    senderName: env.PREORDER_EMAIL_SENDER_NAME,
    sender: env.PREORDER_EMAIL_SENDER,
    recipient: env.PREORDER_EMAIL_RECIPIENT,
    replyTo: env.PREORDER_EMAIL_REPLY_TO,
    subject: env.PREORDER_EMAIL_SUBJECT,
  });
}
export const devPricing = {
  policyId: 'CONTROLLED_DEV_ZERO_TAX_FEES',
  calculate: () => ({ taxCents: 0, feeCents: 0 }),
};
