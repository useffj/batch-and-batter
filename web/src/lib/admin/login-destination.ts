// A fixed allowlist prevents open redirects and keeps payment capabilities out
// of URLs. The original checkout stays in this tab's existing sessionStorage.
export function loginDestination(value: unknown) {
  return value === '/preorder' || value === '/admin/preorder'
    ? value
    : '/admin';
}
export function preorderSignIn(view: 'Bakery dashboard' | 'Storefront') {
  const destination = view === 'Storefront' ? '/preorder' : '/admin/preorder';
  return (
    '/admin/login?reason=expired&returnTo=' + encodeURIComponent(destination)
  );
}
