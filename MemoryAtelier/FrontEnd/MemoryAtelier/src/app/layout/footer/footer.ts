import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CategoryService } from '../../services/category/category';
import { CookieConsentService } from '../../services/cookie-consent/cookie-consent';
import { I18nService } from '../../services/i18n/i18n';

@Component({
  selector: 'app-footer',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './footer.html',
  styleUrl: './footer.css'
})
export class Footer {
  readonly i18n = inject(I18nService);
  readonly consent = inject(CookieConsentService);
  private readonly categoryService = inject(CategoryService);

  readonly year = new Date().getFullYear();
  readonly email = 'memoryatelier25@gmail.com';

  /** Главните секции на магазина — бързи линкове в долния колонтитул. */
  readonly categories = computed(() => this.categoryService.categories().filter(c => !c.isHidden));
}
