import { Login } from '../../../components/admin/login';
import { loginDestination } from '../../../lib/admin/login-destination';
export const dynamic = 'force-dynamic';
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string; returnTo?: string }>;
}) {
  const { reason, returnTo } = await searchParams;
  return (
    <Login
      reason={typeof reason === 'string' ? reason : ''}
      returnTo={loginDestination(returnTo)}
    />
  );
}
