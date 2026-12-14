import { Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogService } from '../../services/catalog/catalog';
import { I18nService } from '../../services/i18n/i18n';
import { SeoService } from '../../services/seo/seo';
import { Category, Product } from '../../services/auth/auth-types';
import { ProductCard } from '../../shared/product-card/product-card';
import { ThumbUrlPipe } from '../../shared/thumb-url';
import { groupVariants, productInIds, collectCategoryProducts } from '../../shared/shop-utils';

const FEATURED_COUNT = 8;

@Component({
  selector: 'app-home-page',
  standalone: true,
  imports: [RouterLink, ProductCard, ThumbUrlPipe],
  templateUrl: './home-page.html',
  styleUrl: './home-page.css'
})
export class HomePage implements OnInit {
  readonly i18n = inject(I18nService);
  readonly catalog = inject(CatalogService);
  private readonly seo = inject(SeoService);

  /** Четирите основни категории — в ясно обозначена решетка веднага под hero-то. */
  readonly rootCategories = computed(() => this.catalog.categories().filter(c => !c.isHidden));

  readonly tiles = computed(() => {
    const products = this.catalog.products();
    return this.rootCategories().map(cat => {
      const inCat = collectCategoryProducts(cat, products);
      const cover = inCat.find(p => p.stock > 0 && p.images.length) ?? inCat.find(p => p.images.length);
      return { cat, count: inCat.length, image: cover?.images[0]?.imageUrl ?? '' };
    });
  });

  /** Празнична колекция за текущия сезон; ако няма такава — най-новите продукти. */
  readonly featured = computed(() => {
    const season = this.catalog.seasonal();
    const all = this.catalog.products();
    if (all.length === 0) return { season, items: [] as ReturnType<typeof groupVariants>, total: 0 };
    const pool = season ? all.filter(p => productInIds(p, season.ids)) : [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    // наличните първо, за да не започва витрината с изчерпани артикули
    const sorted = [...pool].sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0));
    const grouped = groupVariants(sorted);
    return { season, items: grouped.slice(0, FEATURED_COUNT), total: grouped.length };
  });

  readonly typeLabel = (p: Product) =>
    this.catalog.filterOptions().types.find(t => productInIds(p, t.ids))?.label ?? '';

  ngOnInit(): void {
    this.seo.update({
      title: 'Memory Atelier — Ръчно изработени свещи, декор и подаръци',
      description: 'Ръчно изработени свещи, декорации, кашпи и подаръци с любов към детайла. Разгледайте магазина на Memory Atelier.',
      titleEn: 'Memory Atelier — Handmade candles, decor and gifts',
      descriptionEn: 'Handmade candles, home decor, planters and gifts made with love for detail. Browse the Memory Atelier shop.',
      path: '/'
    });
    this.catalog.load();
  }

  catName(c: Category): string {
    return this.i18n.pick(c.name, c.nameEn);
  }
}
