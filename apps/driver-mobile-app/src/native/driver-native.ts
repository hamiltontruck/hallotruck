import { Capacitor, registerPlugin } from '@capacitor/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { signInWithNativeGoogle, type NativeGoogleSignIn } from './google-native-sign-in';
const NativeGoogle = registerPlugin<NativeGoogleSignIn>('HalloDriverGoogleSignIn');
export const isDriverNative = () => Capacitor.isNativePlatform();
export async function openDriverNativeGoogleSignIn(client: SupabaseClient): Promise<boolean> {
  if (!isDriverNative()) return false;
  if (Capacitor.getPlatform() !== 'android') throw new Error('Native Google sign-in is available on Android.');
  await signInWithNativeGoogle(client, NativeGoogle);
  return true;
}
export const driverHostedAuthUrl = 'https://hamiltontruck.github.io/hallotruck/driver-mobile/';
