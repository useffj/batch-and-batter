import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { S3Client } from '@aws-sdk/client-s3';
import { MediaRepository } from '../../backend/src/media-repository';
import { S3MediaStorage } from '../../backend/src/media-storage';
import { processMedia } from '../../backend/src/media-orchestration';
import { processImage } from './process-image.mjs';
export async function handler(event: unknown) {
  if (
    process.env.AWS_REGION !== 'us-east-2' ||
    process.env.CATALOG_TABLE_NAME !== 'batch-and-batter-dev-catalog' ||
    process.env.MEDIA_BUCKET_NAME !==
      'batch-and-batter-dev-product-media-302154194958-us-east-2'
  )
    throw Error('SHARED_MEDIA_CONFIGURATION_INVALID');
  const options = {
    region: 'us-east-2',
    maxAttempts: 1,
    requestHandler: {
      connectionTimeout: 500,
      requestTimeout: 3000,
      throwOnRequestTimeout: true,
    },
  };
  try {
    return await processMedia(
      event,
      new MediaRepository(
        DynamoDBDocumentClient.from(new DynamoDBClient(options)),
        process.env.CATALOG_TABLE_NAME,
      ),
      new S3MediaStorage(new S3Client(options), {
        enabled: true,
        region: 'us-east-2',
        bucket: process.env.MEDIA_BUCKET_NAME,
        processorArn:
          'arn:aws:lambda:us-east-2:302154194958:function:batch-and-batter-dev-media-processor',
      }),
      processImage,
    );
  } catch {
    throw Error('SHARED_MEDIA_PROCESSING_FAILED');
  }
}
