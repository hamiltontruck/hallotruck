import type { SupabaseClient } from '@supabase/supabase-js';

export interface NativeGoogleCredential { idToken: string }
export interface NativeGoogleSignIn { signIn(options: { nonce: string }): Promise<NativeGoogleCredential> }

/** Google receives the SHA-256 nonce; Supabase receives the original nonce. */
export async function signInWithNativeGoogle(client: SupabaseClient, native: NativeGoogleSignIn): Promise<void> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const nonce = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
  const hashedNonce = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
  const { idToken } = await native.signIn({ nonce: hashedNonce });
  if (!idToken) throw new Error('Google sign-in did not return an identity token.');
  const { error } = await client.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce });
  if (error) throw error;
}

export function nativeGoogleWasCancelled(error: unknown): boolean {
  return typeof error === 'object' && error !== null
    && 'code' in error && error.code === 'GOOGLE_SIGN_IN_CANCELLED';
}
