// Exercises the packaged Lambda handlers against loopback-only AWS responses.
// No cloud credentials, provider payments, or external requests are permitted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { readFile, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('packaged preorder handlers accept Cognito subjects and retain authorization boundaries', async (t) => {
  const configured = process.env.PREORDER_ARTIFACT_CONFIG_FILE
    ? JSON.parse(
        await readFile(process.env.PREORDER_ARTIFACT_CONFIG_FILE, 'utf8'),
      ).Environment.Variables
    : {};
  const owner =
    configured.PREORDER_OWNER_SUB ?? '11111111-2222-7333-2444-555555555555';
  const extracted = await mkdtemp(join(tmpdir(), 'preorder-artifact-'));
  t.after(() => rm(extracted, { recursive: true, force: true }));
  for (const kind of ['api', 'worker']) {
    const directory = join(extracted, kind);
    await mkdir(directory);
    execFileSync('python3', [
      '-c',
      "import pathlib,sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n assert z.namelist()==['handler.js']\n assert z.testzip() is None\n pathlib.Path(sys.argv[2]).write_bytes(z.read('handler.js'))",
      fileURLToPath(
        new URL(
          '../out/preorder-' + kind + '/preorder-' + kind + '.zip',
          import.meta.url,
        ),
      ),
      join(directory, 'handler.js'),
    ]);
    assert.deepEqual(
      await readFile(join(directory, 'handler.js')),
      await readFile(
        new URL('../out/preorder-' + kind + '/handler.js', import.meta.url),
      ),
    );
  }
  const savedEnv = { ...process.env };
  const requests = [];
  const networkFailures = [];
  const server = http.createServer((req, res) => {
    const target = req.headers['x-amz-target'];
    requests.push(target);
    let reply;
    if (target === 'AmazonSSM.GetParameter') {
      reply = {
        Parameter: {
          Type: 'SecureString',
          Value: 'rk_test_LOCALONLY',
          Version: 1,
        },
      };
    } else if (target === 'DynamoDB_20120810.GetItem') {
      reply = {};
    } else if (target === 'DynamoDB_20120810.UpdateItem') {
      reply = { Attributes: {} };
    } else if (target === 'DynamoDB_20120810.Query') {
      reply = { Items: [], Count: 0, ScannedCount: 0 };
    } else {
      res.writeHead(500);
      res.end('{}');
      return;
    }
    req.resume();
    res.writeHead(200, { 'content-type': 'application/x-amz-json-1.1' });
    res.end(JSON.stringify(reply));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const endpoint = 'http://127.0.0.1:' + server.address().port;
  const originalHttp = http.request;
  const originalHttps = https.request;
  const originalFetch = globalThis.fetch;
  http.request = function (options, ...args) {
    try {
      assert.equal(
        options.hostname ?? options.host,
        '127.0.0.1',
        'External HTTP is forbidden',
      );
      assert.equal(Number(options.port), server.address().port);
    } catch (error) {
      networkFailures.push(error.message);
      throw error;
    }
    return originalHttp.call(this, options, ...args);
  };
  https.request = () => {
    networkFailures.push('External HTTPS is forbidden');
    throw Error('External HTTPS is forbidden');
  };
  globalThis.fetch = () => {
    networkFailures.push('External fetch is forbidden');
    throw Error('External fetch is forbidden');
  };
  t.after(async () => {
    http.request = originalHttp;
    https.request = originalHttps;
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    assert.deepEqual(networkFailures, [], 'No external network attempts');
  });
  for (const key of Object.keys(process.env))
    if (
      key.startsWith('AWS_') ||
      key.startsWith('PREORDER_') ||
      key.startsWith('STRIPE_')
    )
      delete process.env[key];
  Object.assign(process.env, {
    AWS_REGION: 'us-east-2',
    CATALOG_TABLE_NAME: 'batch-and-batter-dev-catalog',
    COMMERCE_TABLE_NAME: 'batch-and-batter-dev-commerce',
    OPERATIONS_TABLE_NAME: 'batch-and-batter-dev-operations',
    PREORDER_MODE: 'CONTROLLED_DEV',
    PAYMENT_START_ENABLED: 'false',
    PREORDER_OWNER_SUB: owner,
    PREORDER_EMAIL_RECIPIENT: 'test@example.invalid',
    PREORDER_EMAIL_SENDER: 'sender@example.invalid',
    PREORDER_EMAIL_SENDER_NAME: 'Local test',
    PREORDER_EMAIL_REPLY_TO: 'support@example.invalid',
    PREORDER_EMAIL_SUBJECT: 'Local test',
    STRIPE_ENVIRONMENT: 'dev',
    STRIPE_ACCOUNT_ID: 'acct_LOCALONLY',
    STRIPE_LEDGER_ACCOUNT_ID: 'acct_LOCALONLY',
    STRIPE_LEDGER_NAMESPACE: 'dev:acct_LOCALONLY',
    ...configured,
    AWS_ACCESS_KEY_ID: 'LOCALONLY',
    AWS_SECRET_ACCESS_KEY: 'LOCALONLY',
    AWS_EC2_METADATA_DISABLED: 'true',
    AWS_ENDPOINT_URL_DYNAMODB: endpoint,
    AWS_ENDPOINT_URL_SSM: endpoint,
  });
  const require = createRequire(import.meta.url);
  const api = require(join(extracted, 'api', 'handler.js')).handler;
  const worker = require(join(extracted, 'worker', 'handler.js')).handler;
  const event = (sub, admin = true) => ({
    pathParameters: { proxy: 'shop' },
    requestContext: {
      http: { method: 'GET' },
      ...(sub === undefined
        ? {}
        : {
            authorizer: {
              jwt: {
                claims: {
                  sub,
                  username: 'local-test',
                  token_use: 'access',
                  ...(admin
                    ? { 'cognito:groups': ['batch-and-batter-admins'] }
                    : {}),
                },
              },
            },
          }),
    },
  });
  await t.test(
    'anonymous request remains 401 without service access',
    async () => {
      assert.equal((await api(event(undefined))).statusCode, 401);
      assert.equal(requests.length, 0);
    },
  );
  await t.test(
    'non-administrator remains 403 without service access',
    async () => {
      assert.equal((await api(event(owner, false))).statusCode, 403);
      assert.equal(requests.length, 0);
    },
  );
  await t.test(
    'a different administrator remains 403 without service access',
    async () => {
      assert.equal(
        (await api(event('aaaaaaaa-bbbb-7ccc-2ddd-eeeeeeeeeeee'))).statusCode,
        403,
      );
      assert.equal(requests.length, 0);
    },
  );
  await t.test('exact owner can read the unpublished shop', async () => {
    const result = await api(event(owner));
    assert.equal(result.statusCode, 200);
    assert.equal(JSON.parse(result.body).status, 'UNPUBLISHED');
    assert.equal(requests.at(-1), 'DynamoDB_20120810.GetItem');
  });
  await t.test(
    'malformed subjects and forged administrator claims never reach storage',
    async () => {
      const before = requests.length;
      for (const subject of [
        '',
        ' ',
        'owner',
        '11111111-2222-7333-2444-55555555555z',
      ]) {
        assert.ok([401, 403].includes((await api(event(subject))).statusCode));
      }
      for (const patch of [
        { token_use: 'id' },
        { username: '' },
        { 'cognito:groups': ['not-batch-and-batter-admins'] },
        { 'cognito:groups': 'batch-and-batter-admins,other' },
      ]) {
        const request = event(owner);
        Object.assign(request.requestContext.authorizer.jwt.claims, patch);
        assert.ok([401, 403].includes((await api(request)).statusCode));
      }
      assert.equal(requests.length, before);
    },
  );
  await t.test(
    'owner request validation rejects malformed input without side effects',
    async () => {
      const before = requests.length;
      const readWithBody = { ...event(owner), body: '{}' };
      const queryOverride = {
        ...event(owner),
        queryStringParameters: { owner: 'another' },
      };
      const write = (
        body,
        headers = { 'content-type': 'application/json' },
      ) => {
        const request = event(owner);
        request.pathParameters.proxy = 'admin/draft/save';
        request.requestContext.http.method = 'POST';
        return { ...request, body, headers };
      };
      for (const request of [
        readWithBody,
        queryOverride,
        write('{invalid'),
        write('{}', { 'content-type': 'text/plain' }),
        write('x'.repeat(65537)),
      ]) {
        assert.notEqual((await api(request)).statusCode, 200);
      }
      assert.equal(requests.length, before);
    },
  );
  await t.test(
    'worker rejects a different owner before payment work',
    async () => {
      assert.deepEqual(
        await worker({
          kind: 'api',
          subject: 'another-owner',
          action: 'begin',
          body: {},
        }),
        { error: 'FORBIDDEN' },
      );
      assert.equal(requests.at(-1), 'AmazonSSM.GetParameter');
    },
  );
  await t.test(
    'scheduled worker reaches bounded empty-registry recovery',
    async () => {
      assert.deepEqual(await worker({ kind: 'scheduled', version: 1 }), {
        recovered: true,
      });
      assert.deepEqual(requests.slice(-3), [
        'DynamoDB_20120810.UpdateItem',
        'DynamoDB_20120810.Query',
        'DynamoDB_20120810.UpdateItem',
      ]);
    },
  );
});
