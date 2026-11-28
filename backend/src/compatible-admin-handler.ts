import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { ApiEvent } from './api';
import { adminCatalog, catalogRoutes } from './admin-catalog';
import { adminWeekly, weeklyRoutes } from './admin-weekly';
import { AdminError, requireAdmin } from './admin-auth';
import {
  CatalogWriteError,
  DynamoCatalogRepository,
  type CatalogRepository,
} from './repository';

const routes: readonly string[] = [...catalogRoutes, ...weeklyRoutes];
const response = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: {
    'content-type': 'application/json',
    'cache-control': 'no-store, private',
  },
  body: JSON.stringify(body),
});
let repository: DynamoCatalogRepository | undefined;
const getRepository = () =>
  (repository ??= new DynamoCatalogRepository(
    DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 2 })),
    process.env.CATALOG_TABLE_NAME ?? '',
  ));

// All existing HTTP and internal-event behavior stays in the hash-pinned deployed
// bundle. In particular this does NOT upgrade legacy Product writes: retain the
// Product-integrity IAM fence until those paths receive a separate safe upgrade.
export function withAdminRoutes(
  installed: (event: unknown, context?: unknown) => unknown,
  getCatalog: () => CatalogRepository = getRepository,
) {
  return (event: unknown, context?: unknown): unknown => {
    const request = event as ApiEvent | undefined;
    if (!request || !routes.includes(request.routeKey))
      return installed(event, context);
    return addedRoute(request, getCatalog);
  };
}
async function addedRoute(
  event: ApiEvent,
  getCatalog: () => CatalogRepository,
) {
  if (event.requestContext?.http?.method !== event.routeKey.split(' ')[0])
    return response(404, { code: 'NOT_FOUND', message: 'Route unavailable.' });
  try {
    const identity = requireAdmin(event);
    const result = catalogRoutes.includes(event.routeKey)
      ? await adminCatalog(event, getCatalog, identity.subject)
      : await adminWeekly(event, getCatalog);
    return response(result.status, result.body);
  } catch (error) {
    if (error instanceof AdminError)
      return response(error.status, {
        code: error.code,
        message: error.message,
      });
    if (error instanceof CatalogWriteError)
      return response(error.code.endsWith('NOT_FOUND') ? 404 : 409, {
        code: error.code,
        message: 'Catalog changed or is unavailable. Reload before retrying.',
      });
    return response(503, {
      code: 'UNAVAILABLE',
      message: 'Catalog temporarily unavailable.',
    });
  }
}
