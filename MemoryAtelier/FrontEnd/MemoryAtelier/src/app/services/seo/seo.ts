import { DOCUMENT, Injectable, effect, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { I18nService, Lang } from '../i18n/i18n';
import { stripLangPrefix } from '../lang/lang-url';

export interface SeoData {
  title: string;
  description: string;
  /** English variants; when missing the Bulgarian text is used on /en pages too. */
  titleEn?: string;
  descriptionEn?: string;
  image?: string;
  type?: 'website' | 'product' | 'article';
  path?: string;
  noindex?: boolean;
}

// Смени с реалния production домейн, ако е различен от memoryatelier.bg
const SITE_URL = 'https://memoryatelier.bg';
const DEFAULT_IMAGE = `${SITE_URL}/roundedLogo.png`;

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly doc = inject(DOCUMENT);
  private readonly i18n = inject(I18nService);
  private last: SeoData | null = null;

  constructor() {
    // При смяна на езика (превключвател / навигация към /en) метаданните се прерисуват.
    effect(() => {
      this.i18n.lang();
      if (this.last) this.apply(this.last);
    });
  }

  /** Път без езиков префикс ('/faq'); '/' за началната страница. */
  private neutralPath(path?: string): string {
    return stripLangPrefix(path ?? this.doc.location?.pathname ?? '/');
  }

  /** Път с езиков префикс за подадения (или текущия) език: '/faq' -> '/en/faq'. */
  localizedPath(path: string, lang: Lang = this.i18n.lang()): string {
    const p = stripLangPrefix(path);
    if (lang !== 'en') return p;
    return p === '/' ? '/en' : `/en${p}`;
  }

  absoluteUrl(path: string, lang: Lang = this.i18n.lang()): string {
    return `${SITE_URL}${this.localizedPath(path, lang)}`;
  }

  update(data: SeoData): void {
    this.last = data;
    this.apply(data);
  }

  private apply(data: SeoData): void {
    const lang = this.i18n.lang();
    const path = this.neutralPath(data.path);
    const url = this.absoluteUrl(path, lang);
    const image = data.image ?? DEFAULT_IMAGE;
    const title = lang === 'en' && data.titleEn ? data.titleEn : data.title;
    const description = lang === 'en' && data.descriptionEn ? data.descriptionEn : data.description;

    this.title.setTitle(title);
    this.setTag('description', description);
    this.setTag('robots', data.noindex ? 'noindex, nofollow' : 'index, follow');
    this.setTag('og:site_name', 'Memory Atelier', true);
    this.setTag('og:title', title, true);
    this.setTag('og:description', description, true);
    this.setTag('og:type', data.type ?? 'website', true);
    this.setTag('og:url', url, true);
    this.setTag('og:image', image, true);
    this.setTag('og:locale', lang === 'en' ? 'en_US' : 'bg_BG', true);
    this.setTag('og:locale:alternate', lang === 'en' ? 'bg_BG' : 'en_US', true);
    this.setTag('twitter:card', 'summary_large_image');
    this.setTag('twitter:title', title);
    this.setTag('twitter:description', description);
    this.setTag('twitter:image', image);
    this.setCanonical(url);
    this.setAlternates(data.noindex ? null : path);
  }

  setJsonLd(id: string, data: object): void {
    this.removeJsonLd(id);
    const script = this.doc.createElement('script');
    script.type = 'application/ld+json';
    script.id = id;
    script.text = JSON.stringify(data);
    this.doc.head.appendChild(script);
  }

  removeJsonLd(id: string): void {
    this.doc.getElementById(id)?.remove();
  }

  private setTag(name: string, content: string, isProperty = false): void {
    const attr = isProperty ? 'property' : 'name';
    this.meta.updateTag({ [attr]: name, content });
  }

  /** hreflang връзки между българската и английската версия (+ x-default = българската). */
  private setAlternates(path: string | null): void {
    this.doc.querySelectorAll('link[rel="alternate"][hreflang]').forEach(el => el.remove());
    if (path === null) return;
    const add = (hreflang: string, href: string) => {
      const link = this.doc.createElement('link');
      link.setAttribute('rel', 'alternate');
      link.setAttribute('hreflang', hreflang);
      link.setAttribute('href', href);
      this.doc.head.appendChild(link);
    };
    add('bg', this.absoluteUrl(path, 'bg'));
    add('en', this.absoluteUrl(path, 'en'));
    add('x-default', this.absoluteUrl(path, 'bg'));
  }

  private setCanonical(url: string): void {
    let link = this.doc.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = this.doc.createElement('link');
      link.setAttribute('rel', 'canonical');
      this.doc.head.appendChild(link);
    }
    link.setAttribute('href', url);
  }
}
