import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { authGuard } from './services/AuthGuard/auth-guard-guard';
import { adminGuard } from './services/admin/admin';
import { Navbar } from './layout/navbar/navbar';
import { SignIn } from './pages/sign-in/sign-in';
import { Signup } from './pages/signup/signup';
import { Cart } from './pages/cart/cart/cart';
import { Favourites } from './pages/favourites/favourites';
import { ProductDetail } from './pages/product-detail/product-detail';
import { Checkout } from './pages/checkout/checkout';


// Стари адреси /home?category=…&q=… (линкове, търсачки) водят към новата страница с резултати.
const legacyHomeRedirect: CanActivateFn = route => {
  const q = route.queryParams;
  return q['category'] || q['q'] ? inject(Router).createUrlTree(['/shop'], { queryParams: q }) : true;
};

export const routes: Routes = [
  { path: 'sign-in', component: SignIn },
  { path: 'signup', component: Signup },
  { path: 'forgot-password', loadComponent: () => import('./pages/forgot-password/forgot-password').then(m => m.ForgotPassword) },
  { path: 'reset-password', loadComponent: () => import('./pages/reset-password/reset-password').then(m => m.ResetPassword) },
  // Извън Navbar wrapper-а нарочно — админ панелът има собствен sidebar и не му трябва сайтовият navbar.
  { path: 'admin', loadComponent: () => import('./pages/admin/admin').then(m => m.Admin), canActivate: [authGuard, adminGuard] },
  // QR код страница за базари — стои извън Navbar-а и не се линква никъде в сайта, само чрез QR кода.
  { path: 'links', loadComponent: () => import('./pages/links/links').then(m => m.Links) },
  {
    path: '',
    component: Navbar,
    children: [
      // Магазинът е на главния адрес — без междинен екран. /home остава като псевдоним (стари линкове).
      { path: '', pathMatch: 'full', canActivate: [legacyHomeRedirect], loadComponent: () => import('./pages/home-page/home-page').then(m => m.HomePage) },
      { path: 'home', canActivate: [legacyHomeRedirect], loadComponent: () => import('./pages/home-page/home-page').then(m => m.HomePage) },
      // Категории, търсене и филтри: /shop?category=…&q=…&type=…&occasion=…&price=…&sort=…
      { path: 'shop', loadComponent: () => import('./pages/shop/shop').then(m => m.Shop) },
      { path: 'about', loadComponent: () => import('./pages/about/about').then(m => m.About) },
      { path: 'product/:id/:slug', loadComponent: () => import('./pages/product-detail/product-detail').then(m => m.ProductDetail) },
      { path: 'product/:id', loadComponent: () => import('./pages/product-detail/product-detail').then(m => m.ProductDetail) },
      // Количката е достъпна и без вход (гостова количка) — само поръчката изисква профил.
      { path: 'cart', component: Cart },
      { path: 'favourites', component: Favourites, canActivate: [authGuard] },
      { path: 'profile', loadComponent: () => import('./pages/profile/profile').then(m => m.Profile), canActivate: [authGuard] },
      { path: 'checkout', component: Checkout, canActivate: [authGuard] },
      { path: 'contact', loadComponent: () => import('./pages/contact/contact').then(m => m.Contact) },
      { path: 'sitemap', loadComponent: () => import('./pages/sitemap/sitemap').then(m => m.Sitemap) },
      { path: 'terms', loadComponent: () => import('./pages/terms/terms').then(m => m.Terms) },
      { path: 'faq', loadComponent: () => import('./pages/faq/faq').then(m => m.Faq) },
      { path: 'privacy', loadComponent: () => import('./pages/privacy/privacy').then(m => m.Privacy) }
    ]
  },
  // Извън Navbar wrapper-а нарочно — 404 страницата е самостоятелна, без меню.
  { path: '**', loadComponent: () => import('./pages/not-found/not-found').then(m => m.NotFound) } // последен
];