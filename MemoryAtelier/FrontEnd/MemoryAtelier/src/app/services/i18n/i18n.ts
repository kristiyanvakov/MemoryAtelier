import { Injectable, inject, signal } from '@angular/core';
import { TRANSLATIONS } from './translations';
import { CookieConsentService, LANG_COOKIE, readCookie, writeCookie } from '../cookie-consent/cookie-consent';

export type Lang = 'bg' | 'en';

/** Legacy storage key from before the language moved to the `ma_lang` cookie. */
const LEGACY_STORAGE_KEY = 'ma-lang';

@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly consent = inject(CookieConsentService);
  lang = signal<Lang>(this.readInitialLang());

  constructor() {
    this.syncDocumentLang(this.lang());
  }

  private readInitialLang(): Lang {
    const fromCookie = readCookie(LANG_COOKIE);
    if (fromCookie === 'bg' || fromCookie === 'en') return fromCookie;
    try {
      // One-time migration of the old localStorage value.
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy === 'bg' || legacy === 'en') {
        localStorage.removeItem(LEGACY_STORAGE_KEY);
        if (this.consent.preferences()) writeCookie(LANG_COOKIE, legacy, 365);
        return legacy;
      }
    } catch {
      /* localStorage unavailable */
    }
    return 'bg';
  }

  setLang(lang: Lang): void {
    this.lang.set(lang);
    this.syncDocumentLang(lang);
    // Remember the choice only with the user's consent to "preferences" cookies.
    if (this.consent.preferences()) writeCookie(LANG_COOKIE, lang, 365);
  }

  /** Persists the current language once the user grants preferences consent. */
  persistLang(): void {
    if (this.consent.preferences()) writeCookie(LANG_COOKIE, this.lang(), 365);
  }

  private syncDocumentLang(lang: Lang): void {
    try {
      document.documentElement.lang = lang;
    } catch {
      /* no DOM (e.g. during SSR) */
    }
  }

  toggle(): void {
    this.setLang(this.lang() === 'bg' ? 'en' : 'bg');
  }

  t(key: string): string {
    return TRANSLATIONS[this.lang()]?.[key] ?? TRANSLATIONS['bg'][key] ?? key;
  }

  /** Picks the English variant of a bilingual field (e.g. a category name) when available, otherwise falls back to the Bulgarian one. */
  pick(bg: string, en?: string | null): string {
    return this.lang() === 'en' && en ? en : bg;
  }
}
