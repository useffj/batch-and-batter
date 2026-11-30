// Local generation only. This script cannot contact AWS or deploy a stack.
import { writeFile } from 'node:fs/promises';
const account = '302154194958',
  region = 'us-east-2',
  prefix = 'batch-and-batter-dev';
const arn = (service, resource) =>
  `arn:aws:${service}:${region}:${account}:${resource}`;
const table = (n) => arn('dynamodb', `table/${prefix}-${n}`);
const fn = (n) => arn('lambda', `function:${prefix}-${n}`);
const bucket = `${prefix}-product-media-${account}-${region}`;
const ref = (n) => ({ Ref: n });
const get = (n, a) => ({ 'Fn::GetAtt': [n, a] });
const parameters = {
  ArtifactBucket: {
    Type: 'String',
    AllowedValues: [`cdk-hnb659fds-assets-${account}-${region}`],
  },
  OwnerSubject: { Type: 'String', AllowedPattern: '[a-f0-9-]{36}' },
  EmailSenderName: { Type: 'String', MinLength: 1, MaxLength: 80 },
  EmailSender: { Type: 'String' },
  EmailRecipient: { Type: 'String' },
  EmailReplyTo: { Type: 'String' },
  EmailSubject: { Type: 'String' },
  AcceptanceSchedule: { Type: 'String', Default: '', MaxLength: 1024 },
  ...Object.fromEntries(
    ['Api', 'Worker', 'Processor'].flatMap((n) => [
      [
        n + 'Key',
        {
          Type: 'String',
          AllowedPattern: 'api-releases/[a-f0-9-]{36}/[a-f0-9]{64}\\.zip',
        },
      ],
      [n + 'Version', { Type: 'String', MinLength: 1 }],
    ]),
  ),
};
const resources = {};
const allow = (Action, Resource, Condition) => ({
  Effect: 'Allow',
  Action,
  Resource,
  ...(Condition ? { Condition } : {}),
});
const keys = (actions, t, patterns) =>
  allow(
    actions.map((a) => 'dynamodb:' + a),
    table(t),
    {
      'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': patterns },
      Null: { 'dynamodb:LeadingKeys': 'false' },
    },
  );
const role = (name, statements) => ({
  Type: 'AWS::IAM::Role',
  Properties: {
    RoleName: `${prefix}-${name}-role`,
    AssumeRolePolicyDocument: {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: { Service: 'lambda.amazonaws.com' },
          Action: 'sts:AssumeRole',
        },
      ],
    },
    Policies: [
      {
        PolicyName: 'ScopedRuntime',
        PolicyDocument: { Version: '2012-10-17', Statement: statements },
      },
    ],
  },
});
const logs = (name) =>
  allow(
    ['logs:CreateLogStream', 'logs:PutLogEvents'],
    arn('logs', `log-group:/aws/lambda/${prefix}-${name}:*`),
  );
const catalogReads = [
  'PRODUCT#*',
  'PRODUCT_SLUG#*',
  'PRODUCT_INTEGRITY#V1',
  'PRODUCT_MEDIA#*',
  'PRODUCT_MEDIA_UPLOAD#*',
  'PREORDER#*',
  'PREORDER_ADMIN#V1',
  'PREORDER_STOREFRONT#V1',
  'PREORDER_REGISTRY#V1',
];
resources.ApiRole = role('preorder-api', [
  logs('preorder-api'),
  keys(['GetItem', 'Query', 'ConditionCheckItem'], 'catalog', catalogReads),
  allow(['dynamodb:Scan'], table('catalog')),
  keys(['PutItem', 'UpdateItem'], 'catalog', [
    'PREORDER#*',
    'PREORDER_ADMIN#V1',
    'PREORDER_STOREFRONT#V1',
    'PREORDER_REGISTRY#V1',
    'PRODUCT_MEDIA#*',
    'PRODUCT_MEDIA_UPLOAD#*',
  ]),
  keys(
    ['GetItem', 'Query', 'PutItem', 'UpdateItem', 'ConditionCheckItem'],
    'commerce',
    ['PREORDER#*'],
  ),
  allow(['s3:PutObject'], `arn:aws:s3:::${bucket}/staging/products/*`, {
    StringEquals: { 's3:x-amz-server-side-encryption': 'AES256' },
  }),
  allow(['s3:GetObject'], `arn:aws:s3:::${bucket}/approved/products/*`),
  allow(
    ['lambda:InvokeFunction'],
    [fn('preorder-worker'), fn('media-processor')],
  ),
]);
const params = [
  'preorder-payment-worker-key',
  'preorder-webhook-signing-secret',
].map((n) => arn('ssm', `parameter/batch-and-batter/dev/stripe/${n}`));
resources.WorkerRole = role('preorder-worker', [
  logs('preorder-worker'),
  keys(['GetItem', 'Query', 'ConditionCheckItem'], 'catalog', [
    'PREORDER#*',
    'PREORDER_REGISTRY#V1',
  ]),
  keys(
    ['GetItem', 'Query', 'PutItem', 'UpdateItem', 'ConditionCheckItem'],
    'commerce',
    ['PREORDER#*', 'PREORDER_INTENT#*'],
  ),
  keys(['GetItem', 'ConditionCheckItem'], 'operations', [
    'PREORDER_CONTROL#DEV',
  ]),
  keys(['GetItem', 'PutItem', 'UpdateItem'], 'operations', [
    'PREORDER_RECOVERY#V1',
  ]),
  allow(['ssm:GetParameter'], params),
  allow(
    ['kms:Decrypt'],
    arn('kms', 'key/bbab61f8-a4a7-4627-a4fb-4016a8bfc803'),
    {
      StringEquals: {
        'kms:ViaService': 'ssm.us-east-2.amazonaws.com',
        'kms:EncryptionContext:PARAMETER_ARN': params,
      },
    },
  ),
  allow(
    ['ses:SendEmail'],
    {
      'Fn::Sub':
        `arn:aws:ses:${region}:${account}:identity/` + '${EmailSender}',
    },
    {
      StringEquals: { 'ses:FromAddress': ref('EmailSender') },
      'ForAllValues:StringEquals': {
        'ses:Recipients': [ref('EmailRecipient')],
      },
      Null: { 'ses:Recipients': 'false' },
    },
  ),
]);
resources.ProcessorRole = role('media-processor', [
  logs('media-processor'),
  keys(['GetItem', 'ConditionCheckItem'], 'catalog', [
    'PRODUCT#*',
    'PRODUCT_SLUG#*',
    'PRODUCT_INTEGRITY#V1',
    'PRODUCT_MEDIA#*',
    'PRODUCT_MEDIA_UPLOAD#*',
  ]),
  keys(['PutItem', 'UpdateItem'], 'catalog', [
    'PRODUCT_MEDIA#*',
    'PRODUCT_MEDIA_UPLOAD#*',
  ]),
  allow(['s3:GetObject'], `arn:aws:s3:::${bucket}/staging/products/*`),
  allow(['s3:PutObject'], `arn:aws:s3:::${bucket}/approved/products/*`, {
    StringEquals: { 's3:x-amz-server-side-encryption': 'AES256' },
  }),
]);
const common = {
  PREORDER_MODE: 'CONTROLLED_DEV',
  PAYMENT_START_ENABLED: 'false',
  CATALOG_TABLE_NAME: `${prefix}-catalog`,
  COMMERCE_TABLE_NAME: `${prefix}-commerce`,
  OPERATIONS_TABLE_NAME: `${prefix}-operations`,
  PREORDER_OWNER_SUB: ref('OwnerSubject'),
  PREORDER_EMAIL_RECIPIENT: ref('EmailRecipient'),
  PREORDER_ACCEPTANCE_SCHEDULE: ref('AcceptanceSchedule'),
};
for (const [id, name, memory, timeout, env] of [
  ['Api', 'preorder-api', 512, 29, common],
  [
    'Worker',
    'preorder-worker',
    512,
    60,
    {
      ...common,
      STRIPE_ENVIRONMENT: 'dev',
      STRIPE_ACCOUNT_ID: 'acct_1UL8LdDz3QSwRsAl',
      STRIPE_LEDGER_ACCOUNT_ID: 'acct_1UL8LdDz3QSwRsAl',
      STRIPE_LEDGER_NAMESPACE: 'dev:acct_1UL8xeDXKfaUH9bm',
      PREORDER_EMAIL_SENDER_NAME: ref('EmailSenderName'),
      PREORDER_EMAIL_SENDER: ref('EmailSender'),
      PREORDER_EMAIL_REPLY_TO: ref('EmailReplyTo'),
      PREORDER_EMAIL_SUBJECT: ref('EmailSubject'),
    },
  ],
  [
    'Processor',
    'media-processor',
    1536,
    30,
    { CATALOG_TABLE_NAME: `${prefix}-catalog`, MEDIA_BUCKET_NAME: bucket },
  ],
]) {
  resources[id + 'Log'] = {
    Type: 'AWS::Logs::LogGroup',
    DeletionPolicy: 'Retain',
    UpdateReplacePolicy: 'Retain',
    Properties: {
      LogGroupName: `/aws/lambda/${prefix}-${name}`,
      RetentionInDays: 14,
    },
  };
  resources[id + 'Function'] = {
    Type: 'AWS::Lambda::Function',
    DependsOn: [id + 'Log'],
    Properties: {
      FunctionName: `${prefix}-${name}`,
      Runtime: 'nodejs24.x',
      Architectures: ['x86_64'],
      Handler: id === 'Processor' ? 'index.handler' : 'handler.handler',
      MemorySize: memory,
      Timeout: timeout,
      ReservedConcurrentExecutions: id === 'Processor' ? 2 : 4,
      Role: get(id + 'Role', 'Arn'),
      Code: {
        S3Bucket: ref('ArtifactBucket'),
        S3Key: ref(id + 'Key'),
        S3ObjectVersion: ref(id + 'Version'),
      },
      Environment: { Variables: env },
      Tags: [
        { Key: 'Project', Value: 'BatchAndBatter' },
        { Key: 'Purpose', Value: 'ControlledPreorderDev' },
      ],
    },
  };
  resources[id + 'ErrorAlarm'] = {
    Type: 'AWS::CloudWatch::Alarm',
    Properties: {
      AlarmName: `${prefix}-${name}-errors`,
      Namespace: 'AWS/Lambda',
      MetricName: 'Errors',
      Dimensions: [{ Name: 'FunctionName', Value: ref(id + 'Function') }],
      Statistic: 'Sum',
      Period: 60,
      EvaluationPeriods: 1,
      Threshold: 1,
      ComparisonOperator: 'GreaterThanOrEqualToThreshold',
      TreatMissingData: 'notBreaching',
    },
  };
}
for (const [name, functionId, route, auth] of [
  ['Api', 'ApiFunction', 'ANY /admin/preorder/{proxy+}', 'JWT'],
  ['Webhook', 'WorkerFunction', 'POST /preorder/stripe-webhook', 'NONE'],
]) {
  resources[name + 'Integration'] = {
    Type: 'AWS::ApiGatewayV2::Integration',
    Properties: {
      ApiId: '7otpu9y03a',
      IntegrationType: 'AWS_PROXY',
      IntegrationUri: get(functionId, 'Arn'),
      PayloadFormatVersion: '2.0',
      TimeoutInMillis: 29000,
    },
  };
  resources[name + 'Route'] = {
    Type: 'AWS::ApiGatewayV2::Route',
    Properties: {
      ApiId: '7otpu9y03a',
      RouteKey: route,
      AuthorizationType: auth,
      ...(auth === 'JWT' ? { AuthorizerId: 'g2md57' } : {}),
      Target: {
        'Fn::Join': ['/', ['integrations', ref(name + 'Integration')]],
      },
    },
  };
  resources[name + 'Invoke'] = {
    Type: 'AWS::Lambda::Permission',
    Properties: {
      Action: 'lambda:InvokeFunction',
      FunctionName: ref(functionId),
      Principal: 'apigateway.amazonaws.com',
      SourceAccount: account,
      SourceArn: arn(
        'execute-api',
        `7otpu9y03a/$default/${name === 'Api' ? '*/admin/preorder/*' : 'POST/preorder/stripe-webhook'}`,
      ),
    },
  };
}
resources.RecoveryRole = {
  Type: 'AWS::IAM::Role',
  Properties: {
    RoleName: `${prefix}-preorder-recovery-role`,
    AssumeRolePolicyDocument: {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: { Service: 'scheduler.amazonaws.com' },
          Action: 'sts:AssumeRole',
          Condition: {
            StringEquals: { 'aws:SourceAccount': account },
            ArnEquals: {
              'aws:SourceArn': arn('scheduler', 'schedule-group/default'),
            },
          },
        },
      ],
    },
    Policies: [
      {
        PolicyName: 'InvokeOnlyPreorderRecovery',
        PolicyDocument: {
          Version: '2012-10-17',
          Statement: [allow(['lambda:InvokeFunction'], fn('preorder-worker'))],
        },
      },
    ],
  },
};
resources.RecoverySchedule = {
  Type: 'AWS::Scheduler::Schedule',
  Properties: {
    Name: `${prefix}-preorder-recovery`,
    GroupName: 'default',
    ScheduleExpression: 'rate(1 minute)',
    FlexibleTimeWindow: { Mode: 'OFF' },
    State: 'ENABLED',
    Target: {
      Arn: get('WorkerFunction', 'Arn'),
      RoleArn: get('RecoveryRole', 'Arn'),
      Input: JSON.stringify({ kind: 'scheduled', version: 1 }),
      RetryPolicy: { MaximumEventAgeInSeconds: 300, MaximumRetryAttempts: 1 },
    },
  },
};
resources.RecoveryAttention = {
  Type: 'AWS::Logs::MetricFilter',
  Properties: {
    LogGroupName: ref('WorkerLog'),
    FilterPattern: '"PREORDER_RECOVERY_ATTENTION"',
    MetricTransformations: [
      {
        MetricNamespace: 'BatchAndBatter/Preorder',
        MetricName: 'RecoveryAttention',
        MetricValue: '1',
        DefaultValue: 0,
      },
    ],
  },
};
resources.RecoveryAttentionAlarm = {
  Type: 'AWS::CloudWatch::Alarm',
  Properties: {
    AlarmName: `${prefix}-preorder-recovery-attention`,
    Namespace: 'BatchAndBatter/Preorder',
    MetricName: 'RecoveryAttention',
    Statistic: 'Sum',
    Period: 60,
    EvaluationPeriods: 1,
    Threshold: 1,
    ComparisonOperator: 'GreaterThanOrEqualToThreshold',
    TreatMissingData: 'notBreaching',
  },
};
for (const n of ['Sender', 'Recipient'])
  resources[n + 'EmailIdentity'] = {
    Type: 'AWS::SES::EmailIdentity',
    DeletionPolicy: 'Retain',
    UpdateReplacePolicy: 'Retain',
    Properties: { EmailIdentity: ref('Email' + n) },
  };
const template = {
  AWSTemplateFormatVersion: '2010-09-09',
  Description:
    'Additions-only controlled weekly preorder DEV release. Existing API routes, tables, workers and fences remain owned by their accepted stacks.',
  Parameters: parameters,
  Resources: resources,
  Outputs: {
    PreorderApi: { Value: get('ApiFunction', 'Arn') },
    PreorderWorker: { Value: get('WorkerFunction', 'Arn') },
    SharedProcessor: { Value: get('ProcessorFunction', 'Arn') },
  },
};
await writeFile(
  new URL('./template.json', import.meta.url),
  JSON.stringify(template, null, 2) + '\n',
);
console.log(
  'Prepared ' +
    Object.keys(resources).length +
    ' additions-only CloudFormation resources. No AWS calls.',
);
