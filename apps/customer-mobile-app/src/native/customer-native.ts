import { Capacitor } from '@capacitor/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beginCustomerGoogleSignIn } from '../auth/google-sign-in';
import { customerNativeAuthRedirect, nativeAuthCode } from './auth-callback';
export const isCustomerNative = () => Capacitor.isNativePlatform();
export async function openNativeGoogleSignIn(client: SupabaseClient): Promise<boolean> {
  if (!isCustomerNative()) return false;
  const { Browser } = await import('@capacitor/browser');
  const { App } = await import('@capacitor/app');
  const info = await App.getInfo();
  const url = await beginCustomerGoogleSignIn(client, customerNativeAuthRedirect(info.id));
  await Browser.open({ url });
  return true;
}
export async function initializeCustomerNative(client: SupabaseClient | null): Promise<void> {
  if (!isCustomerNative()) return;
  const { App } = await import('@capacitor/app');
  const handled = new Set<string>();
  const receive = async (url: string) => {
    const code = nativeAuthCode(url);
    if (!client || !code || handled.has(code)) return;
    handled.add(code);
    try {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (error) throw error;
      const { Browser } = await import('@capacitor/browser');
      await Browser.close().catch(() => undefined);
    } catch { window.dispatchEvent(new Event('hallo-native-auth-error')); }
  };
  await App.addListener('appUrlOpen', ({url}) => { void receive(url); });
  await App.addListener('backButton', () => {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
    if (dialog) { dialog.close(); return; }
    // Reuse the visible booking step's Back/Close action, preserving the draft.
    const bookingBack = document.querySelector<HTMLButtonElement>('.customer-booking-layer:not([hidden]) .customer-final-back');
    if (bookingBack && !bookingBack.disabled) { bookingBack.click(); return; }
    const event = new Event('hallo-native-back', {cancelable:true});
    if (!window.dispatchEvent(event)) return;
    void App.minimizeApp();
  });
  const launch = await App.getLaunchUrl();
  if (launch?.url) await receive(launch.url);
}
export async function customerCurrentPosition(options: PositionOptions): Promise<GeolocationPosition> {
  if (!isCustomerNative()) return new Promise((resolve,reject) => navigator.geolocation.getCurrentPosition(resolve,reject,options));
  try {
    const {Geolocation} = await import('@capacitor/geolocation');
    const position = await Geolocation.getCurrentPosition(options);
    return {timestamp:position.timestamp,coords:{...position.coords,altitudeAccuracy:position.coords.altitudeAccuracy ?? null,toJSON:()=>position.coords},toJSON:()=>position} as GeolocationPosition;
  } catch (error) {
    const code = String((error as {code?:string}).code ?? '');
    throw {code: /0003|0008|0009/.test(code) ? 1 : /0010|0014/.test(code) ? 3 : 2};
  }
}
