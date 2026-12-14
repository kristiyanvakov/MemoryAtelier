import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18nService } from '../../services/i18n/i18n';
import { SeoService } from '../../services/seo/seo';

@Component({
  selector: 'app-about',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './about.html',
  styleUrl: './about.css'
})
export class About {
  readonly i18n = inject(I18nService);

  constructor() {
    inject(SeoService).update({
      title: 'За нас | Memory Atelier',
      description: 'Memory Atelier е български онлайн магазин за ръчно изработени свещи, декор и подаръци.',
      titleEn: 'About us | Memory Atelier',
      descriptionEn: 'Memory Atelier is a Bulgarian online shop for handmade candles, decor and gifts.',
      path: '/about'
    });
  }
}
