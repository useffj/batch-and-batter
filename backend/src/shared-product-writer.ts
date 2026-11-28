import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ApiEvent } from './api';
import { requireAdmin, AdminError } from './admin-auth';
import { body, productInput, validate } from './admin-writes';
import { ProductIntegrity, validateIdentity } from './product-integrity';
import { idSchema } from './domain';
import { generateUlid } from './ulid';
import { updatedAt } from './timestamps';

const response = (statusCode: number, value: unknown) => ({
  statusCode,
  headers: {
    'content-type': 'application/json',
    'cache-control': 'no-store, private',
  },
  body: JSON.stringify(value),
});
let store: ProductIntegrity;
function catalog() {
  if (process.env.CATALOG_TABLE_NAME !== 'batch-and-batter-dev-catalog')
    throw new Error('Catalog configuration unavailable');
  return (store ??= new ProductIntegrity(
    DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 2 })),
    process.env.CATALOG_TABLE_NAME,
  ));
}
export function productWriter(getStore = catalog) {
  return async (event: ApiEvent) => {
    try {
      const create = event?.routeKey === 'POST /admin/products';
      if (
        (!create && event?.routeKey !== 'PUT /admin/products/{productId}') ||
        event?.requestContext?.http?.method !== (create ? 'POST' : 'PUT')
      )
        return response(404, { code: 'NOT_FOUND' });
      const { subject } = requireAdmin(event);
      const fields = validate(productInput, body(event));
      if (create) {
        const identity = validateIdentity({
          subject,
          key:
            event.headers?.['idempotency-key'] ??
            event.headers?.['Idempotency-Key'] ??
            '',
        });
        const now = updatedAt();
        const product = await getStore().create(
          {
            ...fields,
            productId: generateUlid(),
            createdAt: now,
            updatedAt: now,
          },
          identity,
        );
        return response(201, { product });
      }
      const id = validate(idSchema, event.pathParameters?.productId);
      const revision =
        event.headers?.['if-match'] ?? event.headers?.['If-Match'];
      if (!revision)
        throw new AdminError(
          428,
          'REVISION_REQUIRED',
          'Reload the cookie before editing.',
        );
      const repository = getStore();
      const previous = await repository.getProduct(id);
      if (!previous)
        throw new AdminError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      if (revision !== previous.updatedAt)
        throw new AdminError(
          409,
          'PRODUCT_CONFLICT',
          'Product changed. Reload before editing.',
        );
      if (fields.active !== previous.active)
        throw new AdminError(
          409,
          'STATUS_CHANGE_UNAVAILABLE',
          'Product status cannot be changed.',
        );
      const product = {
        ...previous,
        ...fields,
        updatedAt: updatedAt(previous.updatedAt),
      };
      await repository.replace(product, previous);
      return response(200, { product });
    } catch (error) {
      return error instanceof AdminError
        ? response(error.status, { code: error.code, message: error.message })
        : response(503, {
            code: 'UNAVAILABLE',
            message: 'Product writer temporarily unavailable.',
          });
    }
  };
}
export const handler = productWriter();
