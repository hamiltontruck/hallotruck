import { Capacitor, registerPlugin } from '@capacitor/core';

export type BiometricLockStatus = { available: boolean; enabled: boolean; locked: boolean };
export interface BiometricLockPlugin {
  getStatus(options: { userId: string }): Promise<BiometricLockStatus>;
  unlock(options: { userId: string; title: string; cancel: string }): Promise<BiometricLockStatus>;
  setEnabled(options: { userId: string; enabled: boolean; title: string; cancel: string }): Promise<BiometricLockStatus>;
  forgetAccount(options: { userId: string }): Promise<void>;
}
export const biometricLock = registerPlugin<BiometricLockPlugin>('HalloDriverBiometricLock');
export const hasNativeBiometricLock = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

const copy = {
  en: { title: 'Fingerprint app lock', help: 'Lock this signed-in account when you leave the app. Google/email sign-in and session expiry stay unchanged.', unavailable: 'Set up fingerprint or a strong biometric in Android Settings first.', unlock: 'Unlock HALLO Driver', cancel: 'Cancel', locked: 'App locked', checking: 'Checking app lock…', retry: 'Try again', signOut: 'Sign out and use Google/email', error: 'Fingerprint was not completed. Try again or sign out.', on: 'ON', off: 'OFF' },
  om: { title: 'Qulfii app fingerprint', help: 'App keessaa yeroo baatu account seename kana qulfi. Google/email login fi yeroo session akkuma jirutti turu.', unavailable: 'Dura Android Settings keessatti fingerprint qindeessi.', unlock: 'HALLO Driver bani', cancel: 'Haqi', locked: 'App qulfameera', checking: 'Qulfii app ilaalaa jira…', retry: 'Irra deebi’i', signOut: 'Ba’i; Google/email fayyadami', error: 'Fingerprint hin xumuramne. Irra deebi’i yookaan ba’i.', on: 'ON', off: 'OFF' },
  am: { title: 'የጣት አሻራ የመተግበሪያ መቆለፊያ', help: 'ከመተግበሪያው ሲወጡ የገቡበትን መለያ ይቆልፉ። በGoogle/ኢሜይል መግባትና የክፍለ ጊዜ ማብቂያ አይቀየሩም።', unavailable: 'መጀመሪያ በAndroid Settings የጣት አሻራ ያዘጋጁ።', unlock: 'HALLO Driver ክፈት', cancel: 'ሰርዝ', locked: 'መተግበሪያው ተቆልፏል', checking: 'መቆለፊያውን በማረጋገጥ ላይ…', retry: 'እንደገና ይሞክሩ', signOut: 'ይውጡና Google/ኢሜይል ይጠቀሙ', error: 'የጣት አሻራ አልተጠናቀቀም። እንደገና ይሞክሩ ወይም ይውጡ።', on: 'ON', off: 'OFF' },
};
export function biometricCopy(language: string) { return copy[language === 'om' || language === 'am' ? language : 'en']; }
