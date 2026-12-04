// Currency helpers. Amounts are minor units (cents, yen) as the API sends them.

export function currencyDigits(code: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/**
 * Converts minor units. `ratesToTarget[code]` means: units of `code` per 1 target unit
 * (the shape returned by GET /money/rates?base=<target>).
 */
export function convertMinor(amount: number, from: string, to: string, ratesToTarget: Record<string, number>): number | null {
  if (from === to) return amount;
  const rate = ratesToTarget[from];
  if (!rate) return null;
  const major = amount / 10 ** currencyDigits(from);
  return Math.round((major / rate) * 10 ** currencyDigits(to));
}

export function formatMinor(amount: number, code: string, locale = "en-US"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: code }).format(amount / 10 ** currencyDigits(code));
}
