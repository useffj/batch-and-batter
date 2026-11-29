import { HostedBakeryPage } from '../../components/preorder/hosted-page';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const metadata = { robots: { index: false, follow: false } };
export default function Page() {
  return <HostedBakeryPage view="Storefront" />;
}
