import { Component, ElementRef, OnInit, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { CatalogService } from '../../services/catalog/catalog';
import { ShopNavService } from '../../services/catalog/shop-nav';
import { I18nService } from '../../services/i18n/i18n';
import { SeoService } from '../../services/seo/seo';
import { Category, Product } from '../../services/auth/auth-types';
import { CustomSelect, SelectOption } from '../../shared/custom-select/custom-select';
import { ProductCard } from '../../shared/product-card/product-card';
import {
  FilterOption, ListingItem, PRICE_BUCKETS, categorySubtreeIds, findCategory, groupVariants, inBucket, productInIds
} from '../../shared/shop-utils';

type SortKey = 'recommended' | 'price-asc' | 'price-desc' | 'newest';
const SORTS: SortKey[] = ['recommended', 'price-asc', 'price-desc', 'newest'];

interface ActiveFilter { key: 'category' | 'type' | 'occasion' | 'price'; label: string; }

@Component({
  selector: 'app-shop',
  standalone: true,
  imports: [RouterLink, ProductCard, CustomSelect],
  templateUrl: './shop.html',
  styleUrl: './shop.css'
})
export class Shop implements OnInit {
  readonly i18n = inject(I18nService);
  readonly catalog = inject(CatalogService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly seo = inject(SeoService);
  private readonly nav = inject(ShopNavService);

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  /** Филтрите/търсенето живеят в URL-а: работи бутонът "назад", линковете се споделят, резултатите се възстановяват. */
  private readonly params = toSignal(this.route.queryParamMap.pipe(map(p => ({
    q: (p.get('q') ?? '').trim(),
    category: p.get('category') ?? '',
    type: p.get('type') ?? '',
    occasion: p.get('occasion') ?? '',
    price: p.get('price') ?? '',
    sort: (SORTS.includes(p.get('sort') as SortKey) ? p.get('sort') : 'recommended') as SortKey
  }))), { requireSync: true });

  readonly q = computed(() => this.params().q);
  readonly sort = computed(() => this.params().sort);
  readonly selType = computed(() => this.params().type);
  readonly selOccasion = computed(() => this.params().occasion);
  readonly selPrice = computed(() => this.params().price);
  readonly selCategory = computed(() => this.params().category);

  readonly filtersOpen = signal(false);
  readonly sorts = SORTS;
  readonly priceBuckets = PRICE_BUCKETS;

  readonly options = this.catalog.filterOptions;

  private readonly category = computed<Category | null>(() => {
    const id = this.selCategory();
    return id ? findCategory(this.catalog.categories(), id) : null;
  });

  /** Пътят от главната секция до избраната категория (breadcrumb). */
  readonly categoryPath = computed<Category[]>(() => {
    const id = this.selCategory();
    const out: Category[] = [];
    const walk = (nodes: Category[], trail: Category[]): boolean => {
      for (const n of nodes) {
        const t = [...trail, n];
        if (n.id === id) { out.push(...t); return true; }
        if (walk(n.children, t)) return true;
      }
      return false;
    };
    if (id) walk(this.catalog.categories(), []);
    return out;
  });

  // ---- Филтриране ----

  private matchesQuery(p: Product, q: string): number {
    // 0 = не съвпада, 2 = в името, 1 = само в описанието (за подредба по релевантност)
    const name = `${p.name} ${p.nameEn ?? ''}`.toLowerCase();
    if (name.includes(q)) return 2;
    const desc = `${p.description ?? ''} ${p.descriptionEn ?? ''}`.toLowerCase();
    return desc.includes(q) ? 1 : 0;
  }

  private option(list: FilterOption[], id: string): FilterOption | undefined {
    return list.find(o => o.id === id);
  }

  /** Продуктите след търсене + категория (без вид/повод/цена) — основа за броячите във филтрите. */
  private readonly base = computed(() => {
    const all = this.catalog.products();
    const q = this.q().toLowerCase();
    let list = all;
    let rank = new Map<string, number>();
    if (q) {
      list = [];
      for (const p of all) {
        const r = this.matchesQuery(p, q);
        if (r) { list.push(p); rank.set(p.id, r); }
      }
    }
    const catId = this.selCategory();
    if (catId) {
      const ids = categorySubtreeIds(this.catalog.categories(), catId);
      list = list.filter(p => productInIds(p, ids));
    }
    return { list, rank };
  });

  private apply(list: Product[], skip?: 'type' | 'occasion' | 'price'): Product[] {
    const t = skip === 'type' ? undefined : this.option(this.options().types, this.selType());
    const o = skip === 'occasion' ? undefined : this.option(this.options().occasions, this.selOccasion());
    const price = skip === 'price' ? '' : this.selPrice();
    return list.filter(p =>
      (!t || productInIds(p, t.ids)) && (!o || productInIds(p, o.ids)) && (!price || inBucket(p.price, price))
    );
  }

  readonly items = computed<ListingItem[]>(() => {
    const { list, rank } = this.base();
    let grouped = groupVariants(this.apply(list));
    const minPrice = (i: ListingItem) => Math.min(...i.variants.map(v => v.price));
    switch (this.sort()) {
      case 'price-asc': grouped = [...grouped].sort((a, b) => minPrice(a) - minPrice(b)); break;
      case 'price-desc': grouped = [...grouped].sort((a, b) => minPrice(b) - minPrice(a)); break;
      case 'newest': grouped = [...grouped].sort((a, b) => b.product.createdAt.localeCompare(a.product.createdAt)); break;
      default:
        if (this.q()) grouped = [...grouped].sort((a, b) => (rank.get(b.product.id) ?? 0) - (rank.get(a.product.id) ?? 0));
    }
    return grouped;
  });

  /** Опции със съответен брой резултати при останалите активни филтри (скриваме празните). */
  private facet(opts: FilterOption[], selected: string, key: 'type' | 'occasion') {
    const pool = this.apply(this.base().list, key);
    return opts
      .map(o => ({ ...o, count: groupVariants(pool.filter(p => productInIds(p, o.ids))).length }))
      .filter(o => o.count > 0 || o.id === selected);
  }
  readonly typeOptions = computed(() => this.facet(this.options().types, this.selType(), 'type'));
  readonly occasionOptions = computed(() => this.facet(this.options().occasions, this.selOccasion(), 'occasion'));
  readonly priceOptions = computed(() => {
    const pool = this.apply(this.base().list, 'price');
    return PRICE_BUCKETS
      .map(b => ({ id: b.id, count: groupVariants(pool.filter(p => inBucket(p.price, b.id))).length }))
      .filter(b => b.count > 0 || b.id === this.selPrice());
  });

  readonly activeFilters = computed<ActiveFilter[]>(() => {
    const out: ActiveFilter[] = [];
    const cat = this.category();
    if (cat) out.push({ key: 'category', label: this.i18n.pick(cat.name, cat.nameEn) });
    const t = this.option(this.options().types, this.selType());
    if (t) out.push({ key: 'type', label: t.label });
    const o = this.option(this.options().occasions, this.selOccasion());
    if (o) out.push({ key: 'occasion', label: o.label });
    if (this.selPrice()) out.push({ key: 'price', label: this.priceLabel(this.selPrice()) });
    return out;
  });
  readonly hasRefinements = computed(() => !!(this.selType() || this.selOccasion() || this.selPrice()));
  readonly activeCount = computed(() => this.activeFilters().filter(f => f.key !== 'category').length);

  readonly title = computed(() => {
    if (this.q()) return `${this.i18n.t('home.searchResultsFor')} „${this.q()}“`;
    const cat = this.category();
    if (cat) return this.i18n.pick(cat.name, cat.nameEn);
    const o = this.option(this.options().occasions, this.selOccasion());
    if (o && !this.selType() && !this.selPrice()) return o.label;
    return this.i18n.t('shop.allProducts');
  });

  readonly categoryDescription = computed(() => {
    const cat = this.category();
    if (!cat || this.q()) return '';
    return this.i18n.pick(cat.description ?? '', cat.descriptionEn) ?? '';
  });

  readonly rootCategories = computed(() => this.catalog.categories().filter(c => !c.isHidden));

  readonly typeLabel = (p: Product) => this.options().types.find(t => productInIds(p, t.ids))?.label ?? '';

  constructor() {
    // запомняме адреса на резултатите, за да може продуктът да върне към тях
    effect(() => {
      const p = this.params();
      untracked(() => {
        const queryParams: Params = {};
        if (p.q) queryParams['q'] = p.q;
        if (p.category) queryParams['category'] = p.category;
        if (p.type) queryParams['type'] = p.type;
        if (p.occasion) queryParams['occasion'] = p.occasion;
        if (p.price) queryParams['price'] = p.price;
        if (p.sort !== 'recommended') queryParams['sort'] = p.sort;
        this.nav.lastResultsUrl.set(this.router.serializeUrl(this.router.createUrlTree(['/shop'], { queryParams })));
      });
    });
    effect(() => {
      const title = this.title();
      untracked(() => this.seo.update({
        title: `${title} | Memory Atelier`,
        description: 'Ръчно изработени свещи, декорации, кашпи и подаръци — Memory Atelier.',
        titleEn: `${title} | Memory Atelier`,
        descriptionEn: 'Handmade candles, decor, planters and gifts — Memory Atelier.',
        path: '/shop',
        noindex: !!(this.q() || this.hasRefinements() || this.sort() !== 'recommended')
      }));
    });
  }

  ngOnInit(): void {
    this.catalog.load();
  }

  // ---- Действия ----

  setParams(change: Params, push = false): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: change,
      queryParamsHandling: 'merge',
      replaceUrl: !push
    });
  }

  readonly typeItems = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('shop.all') },
    ...this.typeOptions().map(o => ({ value: o.id, label: `${o.label} (${o.count})` }))
  ]);
  readonly occasionItems = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('shop.all') },
    ...this.occasionOptions().map(o => ({ value: o.id, label: `${o.label} (${o.count})` }))
  ]);
  readonly priceItems = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('shop.anyPrice') },
    ...this.priceOptions().map(b => ({ value: b.id, label: `${this.priceLabel(b.id)} (${b.count})` }))
  ]);
  readonly sortItems = computed<SelectOption[]>(() => this.sorts.map(s => ({ value: s, label: this.sortLabel(s) })));

  setValue(key: 'type' | 'occasion' | 'price' | 'sort', value: string): void {
    this.setParams({ [key]: !value || (key === 'sort' && value === 'recommended') ? null : value });
  }

  removeFilter(key: ActiveFilter['key']): void {
    this.setParams({ [key]: null });
  }

  clearFilters(): void {
    this.setParams({ type: null, occasion: null, price: null });
  }

  submitSearch(value: string): void {
    const q = value.trim();
    // нова дума = ново търсене в целия магазин (филтрите на предишното не остават)
    this.router.navigate(['/shop'], { queryParams: q ? { q } : {} });
  }

  focusSearch(): void {
    this.searchInput?.nativeElement.focus();
    this.searchInput?.nativeElement.select();
  }

  priceLabel(id: string): string {
    const e = this.i18n.t('shop.euro');
    switch (id) {
      case 'lt2': return `${this.i18n.t('shop.priceUpTo')} 2 ${e}`;
      case '2-5': return `2 – 5 ${e}`;
      case '5-10': return `5 – 10 ${e}`;
      default: return `${this.i18n.t('shop.priceOver')} 10 ${e}`;
    }
  }

  sortLabel(s: SortKey): string {
    return this.i18n.t('shop.sort.' + s);
  }

  catName(c: Category): string {
    return this.i18n.pick(c.name, c.nameEn);
  }
}
