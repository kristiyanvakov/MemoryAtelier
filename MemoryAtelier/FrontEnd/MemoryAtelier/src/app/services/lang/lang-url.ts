import { Location } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { DefaultUrlSerializer, NavigationStart, Router, UrlSerializer, UrlTree } from '@angular/router';
import { I18nService, Lang } from '../i18n/i18n';

const EN_PREFIX = /^\/en(?=$|[/?#])/;

/** '/en/faq?x=1' -> '/faq?x=1', '/en' -> '/'. */
export function stripLangPrefix(url: string): string {
  const stripped = url.replace(EN_PREFIX, '');
  return stripped.startsWith('/') ? stripped : '/' + stripped;
}

/** '/faq' -> '/en/faq', '/' -> '/en'. */
export function addLangPrefix(url: string): string {
  const prefixed = '/en' + url;
  return prefixed.replace(/^\/en\/(?=$|[?#])/, '/en');
}

export function langFromUrl(url: string): Lang {
  return EN_PREFIX.test(url) ? 'en' : 'bg';
}

/**
 * Езикът живее в URL-а: /en/... е английската версия, всичко останало е българското.
 * Рутовете се дефинират веднъж — префиксът /en се маха при parse и се връща при serialize,
 * така всички routerLink/navigate автоматично запазват езика.
 */
@Injectable()
export class LangUrlSerializer extends DefaultUrlSerializer {
  private readonly i18n = inject(I18nService);

  override parse(url: string): UrlTree {
    // Адрес с /en (първоначално зареждане, SSR заявка, ръчно въведен URL) превключва на английски.
    // Към български се връща само чрез навигация назад/напред или превключвателя (виж по-долу),
    // за да не прескача езикът при програмни navigateByUrl('/...') извиквания.
    if (EN_PREFIX.test(url)) this.i18n.applyLang('en');
    return super.parse(stripLangPrefix(url));
  }

  override serialize(tree: UrlTree): string {
    const url = super.serialize(tree);
    return this.i18n.lang() === 'en' ? addLangPrefix(url) : url;
  }
}

export const langUrlProviders = [{ provide: UrlSerializer, useClass: LangUrlSerializer }];

/** При навигация назад/напред езикът се взема от адреса в браузъра (/en/... или не). */
export function syncLangWithRouter(): void {
  const router = inject(Router);
  const location = inject(Location);
  const i18n = inject(I18nService);
  router.events.subscribe(event => {
    if (event instanceof NavigationStart && event.navigationTrigger && event.navigationTrigger !== 'imperative') {
      i18n.applyLang(langFromUrl(location.path()));
    }
  });
}
