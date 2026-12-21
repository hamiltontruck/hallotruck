export const DIRECT_BANK_PROVIDERS = [
  ["cbe", "CBE"], ["telebirr", "Telebirr"], ["awash_bank", "Awash Bank"],
  ["bank_of_abyssinia", "Bank of Abyssinia"], ["dashen_bank", "Dashen Bank"],
  ["coop_bank_oromia", "Cooperative Bank of Oromia"],
] as const;

export function validDirectBankDetails(provider: string, reference: string): boolean {
  return DIRECT_BANK_PROVIDERS.some(([key]) => key === provider)
    && reference.trim().length > 0 && reference.trim().length <= 120;
}

const copy = {
  en: { title: "Bank / Telebirr received by me", help: "Confirm only money received directly in your own account. HALLO-held payments use the existing platform workflow. The 2% commission is charged once to your deposit.", provider: "Bank / wallet", reference: "Actual transaction reference", amount: "Exact amount received", confirm: "Confirm received", cancel: "Cancel", saving: "Saving…" },
  om: { title: "Bank / Telebirr ani fudhadhe", help: "Maallaqa kallattiin account kee keessa gale qofa mirkaneessi. Kaffaltiin HALLO bira jiru karaa platform duraan jiru fayyadama. Komishiniin 2% deposit irraa yeroo tokko murama.", provider: "Baankii / wallet", reference: "Reference transaction dhugaa", amount: "Maallaqa guutuu fudhatte", confirm: "Fudhachuu mirkaneessi", cancel: "Haqi", saving: "Galmeessaa jira…" },
  am: { title: "እኔ የተቀበልኩት ባንክ / ቴሌብር", help: "በቀጥታ ወደ ራስዎ ሂሳብ የገባውን ብቻ ያረጋግጡ። HALLO የያዘው ክፍያ ነባሩን የፕላትፎርም ሂደት ይጠቀማል። 2% ኮሚሽን ከተቀማጭ አንድ ጊዜ ይቀነሳል።", provider: "ባንክ / ዋሌት", reference: "ትክክለኛ የግብይት ማጣቀሻ", amount: "የተቀበሉት ሙሉ መጠን", confirm: "መቀበልዎን ያረጋግጡ", cancel: "ሰርዝ", saving: "በመመዝገብ ላይ…" },
};
export function directBankCopy(language: string) {
  return copy[language === "om" || language === "am" ? language : "en"];
}
