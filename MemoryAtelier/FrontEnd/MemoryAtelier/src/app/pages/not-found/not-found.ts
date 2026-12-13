import { Component, RESPONSE_INIT, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18nService } from '../../services/i18n/i18n';
import { SeoService } from '../../services/seo/seo';

@Component({
  selector: 'app-not-found',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './not-found.html',
  styleUrl: './not-found.css'
})
export class NotFound {
  constructor(public i18n: I18nService, seo: SeoService) {
    // Реален HTTP 404 при SSR (иначе търсачките го броят за soft-404 с код 200).
    const response = inject(RESPONSE_INIT, { optional: true });
    if (response) response.status = 404;
    seo.update({
      title: 'Страницата не е намерена | Memory Atelier',
      description: 'Страницата, която търсите, не съществува.',
      titleEn: 'Page not found | Memory Atelier',
      descriptionEn: 'The page you are looking for does not exist.',
      path: '/404',
      noindex: true
    });
  }
}
