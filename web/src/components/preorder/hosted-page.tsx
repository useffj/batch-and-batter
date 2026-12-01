import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { authorize } from '../../lib/admin/runtime';
import { preorderEnabled } from '../../lib/preorder/server';
import { HostedBakery } from './hosted-bakery';
import { preorderSignIn } from '../../lib/admin/login-destination';
import '../../app/admin/admin.css';
import './weekly.css';
import './integrated.css';
export async function HostedBakeryPage({
  view,
}: {
  view: 'Bakery dashboard' | 'Storefront';
}) {
  if (!preorderEnabled(process.env)) notFound();
  let expiresAt: number;
  try {
    expiresAt = (await authorize((await cookies()).toString(), process.env))
      .expiresAt;
  } catch {
    redirect(preorderSignIn(view));
  }
  return (
    <HostedBakery
      view={view}
      expiresAt={expiresAt}
      publishableKey={process.env.PREORDER_STRIPE_PUBLISHABLE_KEY ?? ''}
    />
  );
}
