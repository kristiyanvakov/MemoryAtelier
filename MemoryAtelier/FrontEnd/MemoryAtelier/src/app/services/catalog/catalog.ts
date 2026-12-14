import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ProductService } from '../product/product';
import { CategoryService } from '../category/category';
import { I18nService } from '../i18n/i18n';
import { Category, Product } from '../auth/auth-types';
import { FilterOptions, buildFilterOptions, seasonalOccasion } from '../../shared/shop-utils';

/**
 * Общият каталог за началната страница и магазина: целият списък се тегли веднъж (само в браузъра —
 * ~250 KB не бива да влиза в SSR HTML-а, вж. SKIP_TRANSFER_CACHE) и се споделя между страниците,
 * така че връщането към резултатите е мигновено.
 */
@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly productService = inject(ProductService);
  private readonly categoryService = inject(CategoryService);
  private readonly i18n = inject(I18nService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly products = signal<Product[]>([]);
  readonly loading = signal(true);
  readonly failed = signal(false);
  private requested = false;

  readonly categories = this.categoryService.categories;

  readonly filterOptions = computed<FilterOptions>(() => buildFilterOptions(this.categories(), this.i18n.lang()));

  /** id на категория -> оригиналното (българско) име; ползва се за разпознаване на сезонния повод. */
  private readonly rawNames = computed(() => {
    const map = new Map<string, string>();
    const walk = (list: Category[]) => list.forEach(c => { map.set(c.id, c.name); walk(c.children); });
    walk(this.categories());
    return map;
  });

  /** Празнична колекция, релевантна за текущия месец (или null). */
  readonly seasonal = computed(() => {
    const options = buildFilterOptions(this.categories(), 'bg').occasions;
    const hit = seasonalOccasion(options, this.rawNames());
    // етикетът е на текущия език
    return hit ? (this.filterOptions().occasions.find(o => o.id === hit.id) ?? hit) : null;
  });

  load(force = false): void {
    if (!this.isBrowser) return;
    if (this.categories().length === 0) this.categoryService.refresh();
    if (this.requested && !force) return;
    this.requested = true;
    this.loading.set(true);
    this.failed.set(false);
    this.productService.getAll().subscribe({
      next: data => {
        this.products.set(data.filter(p => !p.isHidden));
        this.loading.set(false);
      },
      error: () => {
        this.requested = false;
        this.failed.set(true);
        this.loading.set(false);
      }
    });
  }
}
