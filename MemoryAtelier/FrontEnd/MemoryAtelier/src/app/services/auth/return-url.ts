/** Връща само вътрешен път (започва с един "/"), иначе резервния — защита срещу open-redirect през ?returnUrl=. */
export function safeReturnUrl(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return fallback;
  return raw;
}
