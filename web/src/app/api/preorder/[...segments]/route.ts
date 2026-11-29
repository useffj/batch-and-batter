import { preorderRelay } from '../../../../lib/preorder/server';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET(
  request: Request,
  context: { params: Promise<{ segments: string[] }> },
) {
  return preorderRelay(request, (await context.params).segments, process.env);
}
export const POST = GET;
