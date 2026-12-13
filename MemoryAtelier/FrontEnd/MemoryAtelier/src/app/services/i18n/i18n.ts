import { DOCUMENT, Injectable, Injector, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TRANSLATIONS } from './translations';
import { CookieConsentService, LANG_COOKIE, writeCookie } from '../cookie-consent/cookie-consent';

export type Lang = 'bg' | 'en';

@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly consent = inject(CookieConsentService);
  private readonly injector = inject(Injector);
  private readonly doc = inject(DOCUMENT);
  // Езикът се определя от URL-а (/en/...) — виж lang-url.ts; тук е само началната стойност.
  lang = signal<Lang>('bg');

  constructor() {
    this.syncDocumentLang(this.lang());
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
      this.doc.documentElement.lang = lang;
    } catch {
      /* no DOM (e.g. during SSR) */
    }
  }

  /** Прилага език, определен от URL-а (без да записва бисквитка). */
  applyLang(lang: Lang): void {
    if (this.lang() === lang) return;
    this.lang.set(lang);
    this.syncDocumentLang(lang);
  }

  /** Превключва езика, като отива на същата страница в другата езикова версия (/en/...). */
  toggle(): void {
    const target: Lang = this.lang() === 'bg' ? 'en' : 'bg';
    const router = this.injector.get(Router);
    const tree = router.parseUrl(router.url); // parse маха /en префикса
    this.setLang(target);
    router.navigateByUrl(tree, { onSameUrlNavigation: 'reload' });
  }

  t(key: string): string {
    return TRANSLATIONS[this.lang()]?.[key] ?? TRANSLATIONS['bg'][key] ?? key;
  }

  /** Picks the English variant of a bilingual field (e.g. a category name) when available, otherwise falls back to the Bulgarian one. */
  pick(bg: string, en?: string | null): string {
    return this.lang() === 'en' && en ? en : bg;
  }
}
