import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import type { ApiEvent } from './api';
import { requireAdmin, AdminError } from './admin-auth';
import { PreorderError } from './preorder-domain';
import { HostedPreorderService } from './preorder-hosted-service';
import { hostedConfig } from './preorder-hosted-config';
import { ZodError } from 'zod';
const headers = {
  'content-type': 'application/json',
  'cache-control': 'no-store, private',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};
export async function handler(e: ApiEvent) {
  try {
    const c = hostedConfig(),
      actor = requireAdmin(e);
    if (actor.subject !== c.owner)
      throw new AdminError(403, 'FORBIDDEN', 'Controlled test owner required.');
    const path = e.pathParameters?.proxy ?? '',
      method = e.requestContext.http.method;
    const read =
      ['shop', 'admin/state', 'admin/csv'].includes(path) ||
      path.startsWith('image/');
    if (
      method !== (read ? 'GET' : 'POST') ||
      Object.keys(e.queryStringParameters ?? {}).length ||
      (read && e.body)
    )
      throw Error('INVALID_REQUEST');
    let input: unknown = {};
    if (!read) {
      if (
        e.isBase64Encoded ||
        !e.body ||
        Buffer.byteLength(e.body) > 65536 ||
        !/^application\/json(?:;|$)/i.test(e.headers?.['content-type'] ?? '')
      )
        throw Error('INVALID_REQUEST');
      input = JSON.parse(e.body);
    }
    const db = DynamoDBDocumentClient.from(
      new DynamoDBClient({ region: c.region, maxAttempts: 1 }),
      { marshallOptions: { removeUndefinedValues: true } },
    );
    const service = new HostedPreorderService(
      db,
      actor.subject,
      async (action, body) => {
        const r = await new LambdaClient({
          region: c.region,
          maxAttempts: 1,
        }).send(
          new InvokeCommand({
            FunctionName: c.worker,
            InvocationType: 'RequestResponse',
            Payload: Buffer.from(
              JSON.stringify({
                kind: 'api',
                subject: actor.subject,
                action,
                body,
              }),
            ),
          }),
        );
        if (r.FunctionError || !r.Payload)
          throw Error('PAYMENT_RECOVERY_REQUIRED');
        const result = JSON.parse(Buffer.from(r.Payload).toString());
        if (result.error) throw new PreorderError(result.error);
        return result.value;
      },
      Date.now,
      c.acceptance,
    );
    if (path.startsWith('image/')) {
      const parts = path.split('/');
      if (parts.length !== 3) throw Error('INVALID_REQUEST');
      return {
        statusCode: 200,
        headers: { ...headers, 'content-type': 'image/webp' },
        isBase64Encoded: true,
        body: (await service.media.image(parts[1], parts[2])).toString(
          'base64',
        ),
      };
    }
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify(await service.request(path, input)),
    };
  } catch (e) {
    const known = e instanceof AdminError || e instanceof PreorderError;
    return {
      statusCode:
        e instanceof AdminError
          ? e.status
          : e instanceof ZodError || e instanceof SyntaxError
            ? 400
            : known
              ? 409
              : 503,
      headers,
      body: JSON.stringify({ error: known ? e.code : 'PREORDER_UNAVAILABLE' }),
    };
  }
}
