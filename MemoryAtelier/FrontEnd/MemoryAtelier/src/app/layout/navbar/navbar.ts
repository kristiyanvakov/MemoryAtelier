import { Component, ElementRef, OnDestroy, OnInit, afterNextRender, computed, effect, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { Footer } from '../footer/footer';
import { AuthService } from '../../services/auth/auth';
import { CartService } from '../../services/cartService/cartService';
import { FavouritesService } from '../../services/favourites/favourites';
import { CategoryService } from '../../services/category/category';
import { ShopNavService } from '../../services/catalog/shop-nav';
import { ProductService } from '../../services/product/product';
import { Category, Product } from '../../services/auth/auth-types';
import { I18nService } from '../../services/i18n/i18n';

const MAX_SEARCH_SUGGESTIONS = 6;

export interface NavChild {
  label: string;
  value: string;
}

export interface NavCategory {
  label: string;
  value: string;
  subcategories?: { label: string; value: string; children?: NavChild[] }[];
}

@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, Footer],
  templateUrl: './navbar.html',
  styleUrl: './navbar.css'
})
export class Navbar implements OnInit, OnDestroy {
  megaMenuOpen = signal(false);
  hoveredRoot = signal<string | null>(null);
  activeSubcategory = signal<string | null>(null);
  mobileMenuOpen = signal(false);
  activeMobileSection = signal<string | null>(null);
  mobileSearchOpen = signal(false);
  /** Името на последния добавен артикул; показва се в лентата „Добавено в количката“. */
  toastName = signal<string | null>(null);
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  searchTerm = signal('');
  searchSuggestionsOpen = signal(false);
  private readonly desktopSearchInput = viewChild<ElementRef<HTMLInputElement>>('desktopSearchInput');
  private readonly mobileSearchInput = viewChild<ElementRef<HTMLInputElement>>('mobileSearchInput');
  private allProducts = signal<Product[] | null>(null);

  navItems = computed<NavCategory[]>(() =>
    this.categoryService.categories()
      .filter(category => !category.isHidden)
      .map(category => this.toNavCategory(category))
  );

  currentRoot = computed<NavCategory | undefined>(() =>
    this.navItems().find(item => item.label === this.hoveredRoot())
  );

  searchSuggestions = computed<Product[]>(() => {
    const q = this.searchTerm().trim().toLowerCase();
    const products = this.allProducts();
    if (!q || !products) return [];
    return products
      .filter(p => !p.isHidden && this.i18n.pick(p.name, p.nameEn).toLowerCase().includes(q))
      .slice(0, MAX_SEARCH_SUGGESTIONS);
  });

  constructor(
    public authService: AuthService,
    private router: Router,
    public cartService: CartService,            // ← public
    public favouritesService: FavouritesService,
    private categoryService: CategoryService,
    private productService: ProductService,
    public i18n: I18nService,
    shopNav: ShopNavService
  ) {
    shopNav.searchEditRequested.pipe(takeUntilDestroyed()).subscribe(() => this.editSearch());

    // Гостската количка живее в localStorage; бройката се чете едва след хидратацията,
    // за да не се разминава сървърно и браузърно изрисуваният бадж.
    afterNextRender(() => {
      this.cartService.init();
      if (this.authService.isLoggedIn()) this.favouritesService.getCount().subscribe();
    });

    effect(() => {
      const added = this.cartService.lastAdded();
      if (!added) return;
      this.toastName.set(added.name);
      if (this.toastTimer) clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => this.toastName.set(null), 5000);
    });

    // докато си на страницата с резултати от търсене, полето показва какво си търсил;
    // при напускане ѝ (или при навигация без ?q) се изчиства, за да не остава стар текст в друга секция
    this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        const q = this.router.parseUrl(event.urlAfterRedirects).queryParams['q'] || '';
        this.searchTerm.set(q);
        this.searchSuggestionsOpen.set(false);
        // след всяка навигация менютата се затварят, за да не остават отворени върху новата страница
        this.mobileMenuOpen.set(false);
        this.mobileSearchOpen.set(false);
        this.closeMegaMenu();
      }
    });
  }

  ngOnInit() {
    this.categoryService.refresh();

  }

  ngOnDestroy() {
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }

  dismissToast() { this.toastName.set(null); }

  onSearchInput(value: string) {
    this.searchTerm.set(value);
    this.searchSuggestionsOpen.set(value.trim().length > 0);
    if (value.trim().length > 0 && this.allProducts() === null) {
      this.productService.getAll().subscribe(products => this.allProducts.set(products));
    }
  }

  selectSuggestion(product: Product) {
    this.searchTerm.set('');
    this.searchSuggestionsOpen.set(false);
    this.closeMobileSearch();
    this.router.navigate(['/product', product.id, product.slug]);
  }

  closeSearchSuggestions() {
    this.searchSuggestionsOpen.set(false);
  }

  // забавяне на затварянето, за да мине click/mousedown на предложение преди blur да скрие dropdown-а
  closeSearchSuggestionsDelayed() {
    setTimeout(() => this.searchSuggestionsOpen.set(false), 150);
  }

  private toNavCategory(category: Category): NavCategory {
    const visibleChildren = category.children.filter(sub => !sub.isHidden);
    return {
      label: this.i18n.pick(category.name, category.nameEn),
      value: category.id,
      subcategories: visibleChildren.length
        ? visibleChildren.map(sub => {
            const visibleGrandchildren = sub.children.filter(child => !child.isHidden);
            return {
              label: this.i18n.pick(sub.name, sub.nameEn),
              value: sub.id,
              children: visibleGrandchildren.length
                ? visibleGrandchildren.map(child => ({ label: this.i18n.pick(child.name, child.nameEn), value: child.id }))
                : undefined
            };
          })
        : undefined
    };
  }

  openMegaMenu() {
    this.megaMenuOpen.set(true);
    if (!this.hoveredRoot() && this.navItems().length) {
      this.hoveredRoot.set(this.navItems()[0].label);
    }
  }
  closeMegaMenu() {
    this.megaMenuOpen.set(false);
    this.hoveredRoot.set(null);
    this.activeSubcategory.set(null);
  }
  openSubcategory(label: string) { this.activeSubcategory.set(label); }
  clearSubcategory() { this.activeSubcategory.set(null); }
  toggleMobileMenu() { this.mobileMenuOpen.update(v => !v); }
  closeMobileMenu() { this.mobileMenuOpen.set(false); }
  toggleMobileSearch() {
    if (this.mobileSearchOpen()) {
      this.closeMobileSearch();
    } else {
      this.openMobileSearch();
    }
  }

  private editSearch(): void {
    const input = this.desktopSearchInput()?.nativeElement;
    if (input?.getClientRects().length) {
      input.focus();
      input.select();
      return;
    }
    this.openMobileSearch(true);
  }

  private openMobileSearch(selectText = false): void {
    this.mobileSearchOpen.set(true);
    // The field is created by the @if, so wait for Angular to render it.
    setTimeout(() => {
      const input = this.mobileSearchInput()?.nativeElement;
      input?.focus();
      if (selectText) input?.select();
    });
  }

  closeMobileSearch() {
    this.mobileSearchOpen.set(false);
    this.searchSuggestionsOpen.set(false);
  }
  // потребителят затваря панела без да търси (backdrop клик) — изчиства недовършения текст
  cancelMobileSearch() {
    this.closeMobileSearch();
    this.searchTerm.set('');
  }

  filterBy(category: string) {
    this.router.navigate(['/shop'], { queryParams: { category } });
    this.closeMobileMenu();
  }

  submitSearch(term: string) {
    const q = term.trim();
    if (!q) return;
    this.router.navigate(['/shop'], { queryParams: { q } });
    this.searchSuggestionsOpen.set(false);
    this.closeMobileMenu();
    this.closeMegaMenu();
    this.closeMobileSearch();
  }

  logout() { this.authService.logout(); }
  goToAdmin() { this.router.navigate(['/admin']); this.closeMobileMenu(); }
  goToLogin() { this.router.navigate(['/sign-in']); this.closeMobileMenu(); }
  goToProfile() { this.router.navigate(['/profile']); this.closeMobileMenu(); }
  goHome() { this.router.navigate(['/']); this.closeMobileMenu(); }
  goToCart() { this.router.navigate(['/cart']); this.closeMobileMenu(); }
  goToFavourites() { this.router.navigate(['/favourites']); this.closeMobileMenu(); }
  toggleMobileSection(label: string) {
    this.activeMobileSection.update(v => v === label ? null : label);
  }
}
