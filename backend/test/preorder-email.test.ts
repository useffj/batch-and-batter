import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import {
  GetCommand,
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import {
  PreorderEmail,
  emailConfigSchema,
  emailSender,
  emailFailure,
} from '../src/preorder-email';
import type { PreorderRepository } from '../src/preorder-repository';
const config = {
  senderName: 'Batch & Batter Cookie Co.',
  sender: 'orders@batchandbatter.com',
  recipient: 'hello@batchandbatter.com',
  replyTo: 'support@batchandbatter.com',
  subject: "You're on the baking list!",
};
function fixture(
  outcome: () => Promise<unknown> = async () => ({
    MessageId: 'local-message',
    $metadata: { httpStatusCode: 200 },
  }),
) {
  let time = 1000,
    sends = 0,
    failCommit = false;
  const row: Record<string, any> = {
    recipient: config.recipient,
    delivery: 'PENDING',
    text: 'LOCAL fixture: 2 cookies, Friday pickup. No order is due.',
  };
  const order = { state: 'PAID', customer: { email: config.recipient } };
  const db = {
    send: async (command: GetCommand | UpdateCommand) => {
      if (command instanceof GetCommand) return { Item: structuredClone(row) };
      const v = command.input.ExpressionAttributeValues!;
      if (
        row.delivery !== (v[':pending'] ?? v[':dispatched'] ?? v[':dispatch'])
      )
        throw Object.assign(Error(), {
          name: 'ConditionalCheckFailedException',
        });
      if (v[':state'] && failCommit) {
        failCommit = false;
        throw Error('local database response lost');
      }
      row.delivery = v[':pending']
        ? v[':dispatch']
        : (v[':unknown'] ?? v[':state']);
      if (v[':pending']) row.dispatchedAt = v[':now'];
      if (v[':state']) {
        row.deliveryCode = v[':code'];
        row.deliveryHttpStatus = v[':http'];
      }
      if (v[':id']) row.messageId = v[':id'];
      return {};
    },
  } as unknown as DynamoDBDocumentClient;
  const orders = {
    order: async () => order,
    confirmPaid: async () => {},
  } as unknown as PreorderRepository;
  const sent: unknown[] = [];
  const ses = {
    send: async (command: SendEmailCommand) => {
      sends++;
      sent.push(command.input);
      return outcome();
    },
  } as unknown as SESv2Client;
  const email = new PreorderEmail(
    db,
    'LOCAL_ONLY',
    orders,
    ses,
    config,
    () => time,
  );
  return {
    email,
    row,
    order,
    sent,
    count: () => sends,
    advance: () => {
      time += 61000;
    },
    loseCommit: () => {
      failCommit = true;
    },
  };
}
test('the exact old sender contains RFC phrase defects; the corrected configured sender parses cleanly', () => {
  const parse = (value: string) =>
    JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          "import sys,json\nfrom email import policy\nfrom email.parser import Parser\nh=Parser(policy=policy.default).parsestr('From: '+sys.stdin.read()+'\\n\\n')['From']\nprint(json.dumps({'defects':[str(x) for x in h.defects],'addresses':[x.addr_spec for x in h.addresses]}))",
        ],
        { input: value, encoding: 'utf8' },
      ),
    );
  assert(
    parse(config.senderName + ' <' + config.sender + '>').defects.length > 0,
  );
  for (const name of [
    config.senderName,
    'Batch, Batter',
    'Owner "Cookies" \\ Bakery',
  ]) {
    const result = parse(emailSender({ ...config, senderName: name }));
    assert.deepEqual(result, { defects: [], addresses: [config.sender] });
  }
  for (const name of [
    'Injected\r\nBcc: other@example.com',
    'tab\tname',
    'bad<name>',
    'control\u0000',
  ])
    assert.throws(() =>
      emailConfigSchema.parse({ ...config, senderName: name }),
    );
});
test('pinned SES SDK serializes the approved sender, recipient, reply-to and subject through a local transport only', async () => {
  let wire: Record<string, any> | undefined;
  const client = new SESv2Client({
    region: 'us-east-2',
    maxAttempts: 1,
    credentials: { accessKeyId: 'LOCAL_ONLY', secretAccessKey: 'LOCAL_ONLY' },
    requestHandler: {
      handle: async (request: {
        hostname: string;
        path: string;
        body: Uint8Array;
      }) => {
        assert.equal(request.hostname, 'email.us-east-2.amazonaws.com');
        assert.equal(request.path, '/v2/email/outbound-emails');
        wire = JSON.parse(new TextDecoder().decode(request.body));
        return {
          response: {
            statusCode: 200,
            headers: { 'content-type': 'application/json' },
            body: Buffer.from('{"MessageId":"local-message"}'),
          },
        };
      },
    },
  });
  const f = fixture(async () =>
    client.send(new SendEmailCommand(f.sent[0] as any)),
  );
  await f.email.deliver('menu', 'order');
  assert.equal(
    wire!.FromEmailAddress,
    '"Batch & Batter Cookie Co." <orders@batchandbatter.com>',
  );
  assert.deepEqual(wire!.Destination, { ToAddresses: [config.recipient] });
  assert.deepEqual(wire!.ReplyToAddresses, [config.replyTo]);
  assert.equal(wire!.Content.Simple.Subject.Data, config.subject);
  assert.equal(f.row.delivery, 'SENT');
  await f.email.deliver('menu', 'order');
  assert.equal(f.count(), 1);
});
test('concurrent webhook/recovery delivery claims send once; unpaid and foreign recipients send nothing', async () => {
  const f = fixture();
  await Promise.all([
    f.email.deliver('menu', 'order'),
    f.email.deliver('menu', 'order'),
  ]);
  assert.equal(f.count(), 1);
  for (const patch of [
    { state: 'PENDING' },
    { customer: { email: 'someone@example.com' } },
  ]) {
    const f = fixture();
    Object.assign(f.order, patch);
    await f.email.deliver('menu', 'order');
    assert.equal(f.count(), 0);
  }
});
test('definite SES rejection is FAILED with bounded diagnostics; never automatically resent', async () => {
  for (const [name, status] of [
    ['AccessDeniedException', 403],
    ['InvalidParameterValue', 400],
    ['BadRequestException', 400],
    ['MessageRejected', 400],
  ] as const) {
    const f = fixture(async () => {
      throw Object.assign(Error('secret recipient token MUST NOT PERSIST'), {
        name,
        $metadata: { httpStatusCode: status },
      });
    });
    await f.email.deliver('menu', 'order');
    await f.email.deliver('menu', 'order');
    assert.equal(f.row.delivery, 'FAILED');
    assert.equal(f.row.deliveryCode, name);
    assert.equal(f.row.deliveryHttpStatus, status);
    assert.equal(f.count(), 1);
    assert(!JSON.stringify(f.row).includes('MUST NOT PERSIST'));
  }
});
test('uncertain outcomes, missing receipts and old UNKNOWN records never send again', async () => {
  for (const outcome of [
    async () => {
      throw Object.assign(Error(), { name: 'TimeoutError' });
    },
    async () => ({}),
    async () => {
      throw Object.assign(Error(), {
        name: 'ServiceError',
        $metadata: { httpStatusCode: 500 },
      });
    },
  ]) {
    const f = fixture(outcome);
    await f.email.deliver('menu', 'order');
    f.advance();
    await f.email.deliver('menu', 'order');
    assert.equal(f.row.delivery, 'UNKNOWN');
    assert.equal(f.count(), 1);
  }
  const f = fixture();
  f.row.delivery = 'UNKNOWN';
  await f.email.deliver('menu', 'order');
  assert.equal(f.count(), 0);
  assert.deepEqual(
    emailFailure({
      name: 'secret-token-value',
      $metadata: { httpStatusCode: 408 },
    }),
    { state: 'UNKNOWN', code: 'UNCLASSIFIED', httpStatus: 408 },
  );
});
test('accepted SES send with lost database result stays uncertain instead of duplicate sending', async () => {
  const f = fixture();
  f.loseCommit();
  await assert.rejects(f.email.deliver('menu', 'order'));
  assert.equal(f.row.delivery, 'DISPATCHED');
  f.advance();
  await f.email.deliver('menu', 'order');
  await f.email.deliver('menu', 'order');
  assert.equal(f.row.delivery, 'UNKNOWN');
  assert.equal(f.count(), 1);
});
test('a confirmed throttle may retry; a response-lost throttle remains UNKNOWN', async () => {
  let n = 0;
  const f = fixture(async () => {
    if (!n++)
      throw Object.assign(Error(), {
        name: 'TooManyRequestsException',
        $metadata: { httpStatusCode: 429 },
      });
    return { MessageId: 'local-accepted' };
  });
  await f.email.deliver('menu', 'order');
  assert.equal(f.row.delivery, 'PENDING');
  await f.email.deliver('menu', 'order');
  assert.equal(f.row.delivery, 'SENT');
  assert.equal(f.count(), 2);
  assert.equal(
    emailFailure({ name: 'TooManyRequestsException' }).state,
    'UNKNOWN',
  );
});
