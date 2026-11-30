import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostedConfig, hostedNames } from '../src/preorder-hosted-config';

const env = {
  AWS_REGION: hostedNames.region,
  CATALOG_TABLE_NAME: hostedNames.catalog,
  COMMERCE_TABLE_NAME: hostedNames.commerce,
  OPERATIONS_TABLE_NAME: hostedNames.operations,
  PREORDER_MODE: 'CONTROLLED_DEV',
  PAYMENT_START_ENABLED: 'false',
  PREORDER_EMAIL_RECIPIENT: 'test@example.invalid',
};

test('hosted configuration preserves Cognito subjects without imposing RFC UUID version or variant bits', () => {
  for (const subject of [
    '11111111-2222-7333-2444-555555555555',
    'aaaaaaaa-bbbb-0ccc-0ddd-eeeeeeeeeeee',
    'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  ]) {
    assert.equal(
      hostedConfig({ ...env, PREORDER_OWNER_SUB: subject }).owner,
      subject,
    );
  }
});

test('hosted configuration rejects missing, malformed, or normalized owner identities', () => {
  for (const subject of [
    undefined,
    '',
    'owner',
    '11111111-2222-7333-2444-55555555555',
    '11111111-2222-7333-2444-55555555555z',
    '11111111222273332444555555555555',
    ' 11111111-2222-7333-2444-555555555555',
    '11111111-2222-7333-2444-555555555555\n',
  ]) {
    assert.throws(() => hostedConfig({ ...env, PREORDER_OWNER_SUB: subject }));
  }
});
