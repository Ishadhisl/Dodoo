/** Sri Lankan mobile numbers only: 07XXXXXXXX or +947XXXXXXXX (spaces and hyphens allowed). Returns +947XXXXXXXX or null. */
export function normalizeLkMobile(input: string): string | null {
  const cleaned = input.replace(/[\s-]/g, "");
  if (!/^(?:\+94|0)7\d{8}$/.test(cleaned)) return null;
  return `+94${cleaned.slice(cleaned.startsWith("+94") ? 3 : 1)}`;
}
