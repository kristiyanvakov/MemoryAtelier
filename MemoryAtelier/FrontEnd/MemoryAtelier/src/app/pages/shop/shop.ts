import { Component, ElementRef, OnInit, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { DOCUMENT } from '@angular/common';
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

  /** Филтрите/търсенето живеят в URL-а: работи бутонът "назад", линковете се споделят, резултатите се възстановяват. */
  private readonly params = toSignal(this.route.queryParamMap.pipe(map(p => ({
    q: (p.get('q') ?? '').trim(),
    category: p.get('category') ?? '',
    type: p.get('type') ?? '',
    occasion: p.get('occasion') ?? '',
    price: p.get('price') ?? '',
    min: p.get('min') ?? '',
    max: p.get('max') ?? '',
    sort: (SORTS.includes(p.get('sort') as SortKey) ? p.get('sort') : 'recommended') as SortKey
  }))), { requireSync: true });

  readonly q = computed(() => this.params().q);
  readonly sort = computed(() => this.params().sort);
  readonly selType = computed(() => this.params().type);
  readonly selOccasion = computed(() => this.params().occasion);
  readonly selPrice = computed(() => this.params().price);
  readonly selMin = computed(() => this.params().min);
  readonly selMax = computed(() => this.params().max);
  readonly selCategory = computed(() => this.params().category);

  private readonly doc = inject(DOCUMENT);
  /** Мобилният панел отдолу: филтри или подредба. */
  readonly sheet = signal<'filters' | 'sort' | null>(null);
  private opener: HTMLElement | null = null;
  @ViewChild('sheetEl') sheetEl?: ElementRef<HTMLElement>;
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
    const min = skip === 'price' ? NaN : parseFloat(this.selMin());
    const max = skip === 'price' ? NaN : parseFloat(this.selMax());
    return list.filter(p =>
      (!t || productInIds(p, t.ids)) && (!o || productInIds(p, o.ids)) && (!price || inBucket(p.price, price)) &&
      (isNaN(min) || p.price >= min) && (isNaN(max) || p.price <= max)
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

  readonly activeFilters = computed<ActiveFilter[]>(() => {
    const out: ActiveFilter[] = [];
    const cat = this.category();
    if (cat) out.push({ key: 'category', label: this.i18n.pick(cat.name, cat.nameEn) });
    const t = this.option(this.options().types, this.selType());
    if (t) out.push({ key: 'type', label: t.label });
    const o = this.option(this.options().occasions, this.selOccasion());
    if (o) out.push({ key: 'occasion', label: o.label });
    if (this.selPrice()) out.push({ key: 'price', label: this.priceLabel(this.selPrice()) });
    else if (this.selMin() || this.selMax()) out.push({ key: 'price', label: this.rangeLabel() });
    return out;
  });
  readonly hasRefinements = computed(() => !!(this.selType() || this.selOccasion() || this.selPrice() || this.selMin() || this.selMax()));
  readonly activeCount = computed(() => this.activeFilters().filter(f => f.key !== 'category').length);

  readonly title = computed(() => {
    if (this.q()) return `${this.i18n.t('home.searchResultsFor')} „${this.q()}“`;
    const cat = this.category();
    if (cat) return this.i18n.pick(cat.name, cat.nameEn);
    const o = this.option(this.options().occasions, this.selOccasion());
    const t = this.option(this.options().types, this.selType());
    if (o && !t && !this.selPrice()) return o.label;
    if (t && !o && !this.selPrice()) return t.label;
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
        if (p.min) queryParams['min'] = p.min;
        if (p.max) queryParams['max'] = p.max;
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
  readonly sortItems = computed<SelectOption[]>(() => this.sorts.map(s => ({ value: s, label: this.sortLabel(s) })));

  /** Цена „от – до“, въведена ръчно; празно поле = без ограничение. */
  setRange(minRaw: string, maxRaw: string): void {
    const num = (s: string) => { const n = parseFloat(s.replace(',', '.')); return isFinite(n) && n >= 0 ? n : NaN; };
    let min = num(minRaw), max = num(maxRaw);
    if (!isNaN(min) && !isNaN(max) && min > max) [min, max] = [max, min];
    this.setParams({ price: null, min: isNaN(min) ? null : String(min), max: isNaN(max) ? null : String(max) });
  }

  rangeLabel(): string {
    const e = this.i18n.t('shop.euro');
    const min = this.selMin(), max = this.selMax();
    if (min && max) return `${min} – ${max} ${e}`;
    return min ? this.i18n.pick(`От ${min} ${e}`, `From ${min} ${e}`) : this.i18n.pick(`До ${max} ${e}`, `Up to ${max} ${e}`);
  }

  setValue(key: 'type' | 'occasion' | 'price' | 'sort', value: string): void {
    this.setParams({ [key]: !value || (key === 'sort' && value === 'recommended') ? null : value });
  }

  removeFilter(key: ActiveFilter['key']): void {
    this.setParams(key === 'price' ? { price: null, min: null, max: null } : { [key]: null });
  }

  clearFilters(): void {
    this.setParams({ type: null, occasion: null, price: null, min: null, max: null });
  }

  readonly categoryName = computed(() => {
    const c = this.category();
    return c ? this.i18n.pick(c.name, c.nameEn) : '';
  });

  // ---- Панел отдолу (мобилно) ----

  openSheet(kind: 'filters' | 'sort'): void {
    this.opener = this.doc.activeElement as HTMLElement | null;
    this.sheet.set(kind);
    this.doc.body.style.overflow = 'hidden';
    setTimeout(() => this.sheetEl?.nativeElement.focus());
  }

  closeSheet(): void {
    this.sheet.set(null);
    this.doc.body.style.overflow = '';
    this.opener?.focus();
  }

  onSheetKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') { e.preventDefault(); this.closeSheet(); return; }
    if (e.key !== 'Tab') return;
    const root = this.sheetEl?.nativeElement;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]')).filter(el => !el.hasAttribute('disabled'));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    const active = this.doc.activeElement;
    if (e.shiftKey && (active === first || active === root)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  focusSearch(): void {
    this.nav.searchEditRequested.next();
  }

  priceLabel(id: string): string {
    const e = this.i18n.t('shop.euro');
    switch (id) {
      case 'lt2': return this.i18n.pick(`Под 2 ${e}`, `Under ${e}2`);
      case '2-5': return `2 – 5 ${e}`;
      case '5-10': return `5 – 10 ${e}`;
      default: return this.i18n.pick(`10 ${e} и нагоре`, `${e}10 and up`);
    }
  }

  sortLabel(s: SortKey): string {
    return this.i18n.t('shop.sort.' + s);
  }

  catName(c: Category): string {
    return this.i18n.pick(c.name, c.nameEn);
  }
}
