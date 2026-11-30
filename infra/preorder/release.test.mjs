import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const template = JSON.parse(
  readFileSync(new URL('./template.json', import.meta.url)),
);
const resources = template.Resources;
const policies = (id) =>
  resources[id].Properties.Policies.flatMap((p) => p.PolicyDocument.Statement);
test('release has only bounded additions and no existing table, bucket, API, auth, payment worker or Product writer replacement', () => {
  assert.equal(Object.keys(resources).length, 24);
  assert.equal(
    Object.values(resources).filter((r) => r.Type === 'AWS::Lambda::Function')
      .length,
    3,
  );
  assert.equal(
    Object.values(resources).filter((r) => r.Type === 'AWS::IAM::Role').length,
    4,
  );
  assert.equal(
    Object.values(resources).filter((r) => r.Type === 'AWS::SES::EmailIdentity')
      .length,
    2,
  );
  for (const r of Object.values(resources))
    assert(
      ![
        'AWS::DynamoDB::Table',
        'AWS::S3::Bucket',
        'AWS::ApiGatewayV2::Api',
        'AWS::ApiGatewayV2::Authorizer',
        'AWS::Cognito::UserPool',
      ].includes(r.Type),
    );
  const routes = Object.values(resources).filter(
    (r) => r.Type === 'AWS::ApiGatewayV2::Route',
  );
  assert.equal(routes.length, 2);
  assert.deepEqual(routes.map((r) => r.Properties.RouteKey).sort(), [
    'ANY /admin/preorder/{proxy+}',
    'POST /preorder/stripe-webhook',
  ]);
  assert.equal(resources.ApiRoute.Properties.AuthorizationType, 'JWT');
  assert.equal(resources.ApiRoute.Properties.AuthorizerId, 'g2md57');
  assert.equal(resources.WebhookRoute.Properties.AuthorizationType, 'NONE');
});
test('every database mutation has bounded leading keys and cannot write legacy Products or ledger identities', () => {
  for (const id of ['ApiRole', 'WorkerRole', 'ProcessorRole'])
    for (const p of policies(id)) {
      if (
        p.Action.some((a) => /^dynamodb:(Put|Update|Delete|BatchWrite)/.test(a))
      ) {
        assert.equal(p.Condition.Null['dynamodb:LeadingKeys'], 'false');
        const keys =
          p.Condition['ForAllValues:StringLike']['dynamodb:LeadingKeys'];
        assert(keys.every((k) => /^(PREORDER|PRODUCT_MEDIA)/.test(k)));
        assert(!keys.includes('*'));
      }
      assert(
        !p.Action.some(
          (a) =>
            a.endsWith('DeleteItem') ||
            a.endsWith('DeleteTable') ||
            a === 'dynamodb:*',
        ),
      );
    }
});
test('Stripe keys and email exist only in worker policy; recipient and sender cannot be widened by request', () => {
  for (const id of ['ApiRole', 'ProcessorRole'])
    assert(
      !policies(id).some((p) =>
        p.Action.some((a) => /^(ssm|ses|kms):/.test(a)),
      ),
    );
  const statements = policies('WorkerRole'),
    ssm = statements.find((p) => p.Action.includes('ssm:GetParameter'));
  assert.equal(ssm.Resource.length, 2);
  assert(ssm.Resource.every((a) => !a.includes('*')));
  assert(
    ssm.Resource.some((a) => a.endsWith('/preorder-webhook-signing-secret')),
  );
  assert(
    !ssm.Resource.some((a) => a.endsWith('/stripe/webhook-signing-secret')),
  );
  assert(
    ssm.Resource.some((a) => a.endsWith('/stripe/preorder-payment-worker-key')),
  );
  assert(!ssm.Resource.some((a) => a.endsWith('/stripe/payment-worker-key')));
  const ses = statements.find((p) => p.Action.includes('ses:SendEmail'));
  assert.deepEqual(
    ses.Condition['ForAllValues:StringEquals']['ses:Recipients'],
    [{ Ref: 'EmailRecipient' }],
  );
  assert.deepEqual(ses.Condition.StringEquals['ses:FromAddress'], {
    Ref: 'EmailSender',
  });
});
test('immutable artifact versions, closed legacy admission, restricted invocation and bounded image storage remain required', () => {
  assert.equal(resources.RecoverySchedule.Properties.State, 'DISABLED');
  assert.equal(template.Parameters.AcceptanceSchedule.Default, '');
  for (const id of ['ApiFunction', 'WorkerFunction'])
    assert.deepEqual(
      resources[id].Properties.Environment.Variables
        .PREORDER_ACCEPTANCE_SCHEDULE,
      { Ref: 'AcceptanceSchedule' },
    );
  assert.equal(
    resources.ProcessorFunction.Properties.Environment.Variables
      .PREORDER_ACCEPTANCE_SCHEDULE,
    undefined,
  );
  for (const id of ['Api', 'Worker', 'Processor']) {
    const p = resources[id + 'Function'].Properties;
    assert(p.Code.S3ObjectVersion);
    assert.equal(p.Runtime, 'nodejs24.x');
    assert(p.ReservedConcurrentExecutions <= 4);
    if (id !== 'Processor')
      assert.equal(p.Environment.Variables.PAYMENT_START_ENABLED, 'false');
  }
  assert.equal(
    resources.ApiInvoke.Properties.SourceArn,
    'arn:aws:execute-api:us-east-2:302154194958:7otpu9y03a/$default/*/admin/preorder/*',
  );
  for (const id of ['ApiRole', 'ProcessorRole'])
    for (const p of policies(id))
      if (p.Action.includes('s3:PutObject')) {
        assert(!p.Resource.includes('isolated'));
        assert.equal(
          p.Condition.StringEquals['s3:x-amz-server-side-encryption'],
          'AES256',
        );
      }
  assert.equal(
    resources.RecoveryRole.Properties.AssumeRolePolicyDocument.Statement[0]
      .Condition.ArnEquals['aws:SourceArn'],
    'arn:aws:scheduler:us-east-2:302154194958:schedule-group/default',
  );
});
