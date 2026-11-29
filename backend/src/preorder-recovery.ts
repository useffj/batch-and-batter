import {
  UpdateCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'node:crypto';
export async function recoverPreorders({
  db,
  tables,
  runOrder,
  remaining,
  nowMs = Date.now,
}: {
  db: DynamoDBDocumentClient;
  tables: { catalog: string; commerce: string; operations: string };
  runOrder: (
    menuId: string,
    orderId: string,
    budgetUntil: number,
  ) => Promise<void>;
  remaining: () => number;
  nowMs?: () => number;
}) {
  // One bounded, leased page per tick; cursor persists progress across old menus.
  const Key = { PK: 'PREORDER_RECOVERY#V1', SK: 'CURSOR' },
    now = nowMs(),
    lease = randomUUID();
  let checkpoint;
  try {
    const r = await db.send(
      new UpdateCommand({
        TableName: tables.operations,
        Key,
        UpdateExpression: 'SET leaseToken = :token, leaseUntil = :until',
        ConditionExpression:
          'attribute_not_exists(leaseUntil) OR leaseUntil < :now',
        ExpressionAttributeValues: {
          ':token': lease,
          ':until': now + 65000,
          ':now': now,
        },
        ReturnValues: 'ALL_NEW',
      }),
    );
    checkpoint = r.Attributes!;
  } catch (e) {
    if (e instanceof Error && e.name === 'ConditionalCheckFailedException')
      return { busy: true };
    throw Error('PREORDER_RECOVERY_UNAVAILABLE');
  }
  try {
    const registry = await db.send(
      new QueryCommand({
        TableName: tables.catalog,
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': 'PREORDER_REGISTRY#V1' },
        ConsistentRead: true,
        Limit: 1,
        ExclusiveStartKey: checkpoint.menuCursor ?? undefined,
      }),
    );
    const menuId = registry.Items?.[0]?.menuId;
    let menuCursor = registry.LastEvaluatedKey,
      orderCursor = checkpoint.orderCursor ?? undefined;
    if (menuId) {
      const page = await db.send(
        new QueryCommand({
          TableName: tables.commerce,
          KeyConditionExpression: 'PK = :pk AND begins_with(SK, :orders)',
          ExpressionAttributeValues: {
            ':pk': 'PREORDER#' + menuId,
            ':orders': 'ORDER#',
          },
          ConsistentRead: true,
          Limit: 8,
          ExclusiveStartKey: checkpoint.orderCursor ?? undefined,
        }),
      );
      let completed = 0;
      for (const row of page.Items ?? []) {
        if (remaining() < 12000) break;
        const budgetUntil = nowMs() + Math.min(18000, remaining() - 8000);
        try {
          await runOrder(menuId, row.orderId, budgetUntil);
        } catch {
          console.warn('PREORDER_RECOVERY_ATTENTION');
        }
        completed++;
        orderCursor = { PK: row.PK, SK: row.SK };
        // Commit each completed (or safely deferred) attempt before starting another.
        await db.send(
          new UpdateCommand({
            TableName: tables.operations,
            Key,
            UpdateExpression: 'SET menuCursor = :menu, orderCursor = :order',
            ConditionExpression: 'leaseToken = :token',
            ExpressionAttributeValues: {
              ':menu': checkpoint.menuCursor ?? null,
              ':order': orderCursor,
              ':token': lease,
            },
          }),
        );
      }
      if (completed === (page.Items?.length ?? 0))
        orderCursor = page.LastEvaluatedKey;
      if (orderCursor || completed < (page.Items?.length ?? 0))
        menuCursor = checkpoint.menuCursor;
    }
    await db.send(
      new UpdateCommand({
        TableName: tables.operations,
        Key,
        UpdateExpression:
          'SET menuCursor = :menu, orderCursor = :order, leaseUntil = :zero, completedAt = :now',
        ConditionExpression: 'leaseToken = :token',
        ExpressionAttributeValues: {
          ':menu': menuCursor ?? null,
          ':order': orderCursor ?? null,
          ':zero': 0,
          ':now': nowMs(),
          ':token': lease,
        },
      }),
    );
    return { recovered: true };
  } catch {
    throw Error('PREORDER_RECOVERY_UNAVAILABLE');
  }
}
