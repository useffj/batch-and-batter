import { createHash } from 'node:crypto';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { LambdaClient } from '@aws-sdk/client-lambda';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { MediaRepository } from './media-repository';
import { MediaOrchestration } from './media-orchestration';
import { LambdaMediaDispatch, S3MediaStorage } from './media-storage';
import { adminMedia } from './admin-media';
import type { ProductIntegrity } from './product-integrity';
import type { CatalogRepository } from './repository';
import type { ApiEvent } from './api';
import { hostedNames } from './preorder-hosted-config';
import { idSchema } from './domain';
import { z } from 'zod';
export class PreorderMedia {
  readonly repository: MediaRepository;
  private services: MediaOrchestration;
  constructor(
    db: DynamoDBDocumentClient,
    private products: ProductIntegrity,
    private s3 = new S3Client({ region: hostedNames.region, maxAttempts: 1 }),
  ) {
    this.repository = new MediaRepository(db, hostedNames.catalog);
    const config = {
      enabled: true,
      region: hostedNames.region,
      bucket: hostedNames.bucket,
      processorArn: hostedNames.processor,
    };
    this.services = new MediaOrchestration(
      this.repository,
      new S3MediaStorage(s3, config, Date.now, true),
      new LambdaMediaDispatch(
        new LambdaClient({ region: hostedNames.region, maxAttempts: 1 }),
        config,
      ),
    );
  }
  async request(input: unknown, subject: string) {
    const b = z
      .strictObject({
        target: z.strictObject({
          kind: z.enum([
            'manifest',
            'uploads',
            'status',
            'complete',
            'asset',
            'ready',
          ]),
          productId: idSchema,
          itemId: z.string().optional(),
          after: z.string().optional(),
        }),
        method: z.enum(['GET', 'POST', 'PUT']),
        body: z.unknown().optional(),
        key: z.uuid().optional(),
      })
      .parse(input);
    const t = b.target,
      params: Record<string, string> = { productId: t.productId };
    let route = b.method + ' /admin/products/{productId}/media';
    if (t.kind === 'uploads') route += '/uploads';
    if (['status', 'complete'].includes(t.kind)) {
      route += '/uploads/{uploadId}';
      params.uploadId = t.itemId ?? '';
      if (t.kind === 'complete') route += '/complete';
    }
    if (t.kind === 'asset') {
      route += '/assets/{mediaId}';
      params.mediaId = t.itemId ?? '';
    }
    const e: ApiEvent = {
      routeKey: route,
      requestContext: {
        requestId: 'preorder-media',
        http: { method: b.method },
      },
      headers: {
        'content-type': 'application/json',
        ...(b.key ? { 'idempotency-key': b.key } : {}),
      },
      pathParameters: params,
      ...(b.method === 'GET' ? {} : { body: JSON.stringify(b.body) }),
      ...(t.kind === 'ready'
        ? {
            queryStringParameters: {
              view: 'ready',
              ...(t.after ? { after: t.after } : {}),
            },
          }
        : {}),
    };
    return (
      await adminMedia(
        e,
        () => this.products as unknown as CatalogRepository,
        () => this.repository,
        subject,
        this.services,
      )
    ).body;
  }
  async image(productId: string, mediaId: string) {
    idSchema.parse(productId);
    idSchema.parse(mediaId);
    if (!(await this.products.getProduct(productId)))
      throw Error('PRODUCT_UNAVAILABLE');
    const asset = await this.repository.asset(productId, mediaId);
    if (!asset || !['READY', 'ATTACHED', 'RETIRED'].includes(asset.state))
      throw Error('IMAGE_UNAVAILABLE');
    const variant =
      asset.result.variants.find(
        (v) => v.size === 960 && v.format === 'webp',
      ) ??
      asset.result.variants.find((v) => v.size === 480 && v.format === 'webp');
    if (!variant) throw Error('IMAGE_UNAVAILABLE');
    const r = await this.s3.send(
      new GetObjectCommand({ Bucket: hostedNames.bucket, Key: variant.key }),
    );
    if (!r.Body) throw Error('IMAGE_UNAVAILABLE');
    let size = 0;
    const chunks: Buffer[] = [];
    try {
      if (r.ContentLength !== variant.bytes || r.ContentType !== 'image/webp')
        throw Error('IMAGE_INVALID');
      for await (const chunk of r.Body as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > variant.bytes || size > 1048576)
          throw Error('IMAGE_INVALID');
        chunks.push(Buffer.from(chunk));
      }
    } finally {
      if ('destroy' in r.Body) (r.Body as { destroy: () => void }).destroy();
    }
    const bytes = Buffer.concat(chunks);
    if (
      size !== variant.bytes ||
      createHash('sha256').update(bytes).digest('hex') !== variant.sha256
    )
      throw Error('IMAGE_INVALID');
    return bytes;
  }
}
