// Offline contract check for the proposed dedicated role. Managed IAM evaluation
// against the installed role is a separate activation gate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('dedicated writer grants only the reviewed Catalog transaction members', () => {
  const { Resources } = JSON.parse(
    readFileSync(
      new URL(
        '../../infra/templates/shared-product-writer-role.json',
        import.meta.url,
      ),
    ),
  );
  assert.deepEqual(Object.keys(Resources), ['ProductWriterRole']);
  const role = Resources.ProductWriterRole.Properties;
  assert.equal(role.ManagedPolicyArns, undefined);
  assert.equal(role.Policies.length, 1);
  const statements = role.Policies[0].PolicyDocument.Statement;
  const expected = {
    GetItem: [
      'PRODUCT#*',
      'PRODUCT_SLUG#*',
      'PRODUCT_CREATE#*',
      'PRODUCT_INTEGRITY#V1',
    ],
    ConditionCheckItem: ['PRODUCT_INTEGRITY#V1', 'PRODUCT_SLUG#*'],
    PutItem: ['PRODUCT#*', 'PRODUCT_SLUG#*', 'PRODUCT_CREATE#*'],
    DeleteItem: ['PRODUCT_SLUG#*'],
  };
  assert.equal(statements.length, 5);
  for (const [action, keys] of Object.entries(expected)) {
    const grant = statements.find((s) => s.Action === 'dynamodb:' + action);
    assert.equal(grant.Effect, 'Allow');
    assert.equal(
      grant.Resource,
      'arn:aws:dynamodb:us-east-2:302154194958:table/batch-and-batter-dev-catalog',
    );
    assert.deepEqual(grant.Condition, {
      Null: { 'dynamodb:LeadingKeys': 'false' },
      'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': keys },
      ...(['GetItem', 'ConditionCheckItem'].includes(action)
        ? {}
        : {
            'ForAnyValue:StringEquals': {
              'dynamodb:EnclosingOperation': 'TransactWriteItems',
            },
          }),
    });
  }
  const log = statements.find((s) => Array.isArray(s.Action));
  assert.deepEqual(log.Action, ['logs:CreateLogStream', 'logs:PutLogEvents']);
  assert.equal(
    log.Resource,
    'arn:aws:logs:us-east-2:302154194958:log-group:/aws/lambda/batch-and-batter-dev-shared-product-writer:log-stream:*',
  );
});
