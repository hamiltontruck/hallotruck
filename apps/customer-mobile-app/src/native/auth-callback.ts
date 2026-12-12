export const CUSTOMER_NATIVE_SCHEME = 'com.hallotruck.customer:';
export const CUSTOMER_NATIVE_AUTH_REDIRECT = 'https://hamiltontruck.github.io/hallotruck/customer-mobile/?native_auth=1';
export function isNativeAuthRelay(url: URL): boolean {
  return url.origin === 'https://hamiltontruck.github.io' && url.pathname === '/hallotruck/customer-mobile/' && url.searchParams.get('native_auth') === '1';
}
// Only the fixed Android application can receive the PKCE authorization code.
export function nativeAuthRelayTarget(url: URL): string | null {
  if (!isNativeAuthRelay(url)) return null;
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error') || new URLSearchParams(url.hash.slice(1)).get('error');
  if (!code && !error) return null;
  const target = new URL('com.hallotruck.customer://auth/callback');
  if (code && code.length <= 4096) target.searchParams.set('code', code);
  else target.searchParams.set('error', 'oauth_failed');
  return target.href;
}
export function nativeAuthCode(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== CUSTOMER_NATIVE_SCHEME || url.hostname !== 'auth' || url.pathname !== '/callback') return null;
    const code = url.searchParams.get('code');
    return code && code.length <= 4096 ? code : null;
  } catch { return null; }
}
