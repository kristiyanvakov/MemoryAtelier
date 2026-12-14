import { ApplicationConfig, provideAppInitializer, provideZoneChangeDetection } from '@angular/core';
import { PreloadAllModules, provideRouter, withInMemoryScrolling, withPreloading, withViewTransitions } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { authInterceptor } from './services/interceptors/auth-interceptor';
import { provideClientHydration, withEventReplay, withHttpTransferCacheOptions } from '@angular/platform-browser';
import { langUrlProviders, syncLangWithRouter } from './services/lang/lang-url';
import { SKIP_TRANSFER_CACHE } from './services/http-context-tokens';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(
      routes,
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
      // Лениво зареденото се дърпа във фонов режим след първоначалното зареждане, така че
      // следващите навигации да са мигновени, вместо да чакат мрежата.
      withPreloading(PreloadAllModules),
      // Плавен преход (cross-fade) между страниците в браузъри, които го поддържат.
      withViewTransitions({ skipInitialTransition: true }),
    ),
    ...langUrlProviders,
    provideAppInitializer(syncLangWithRouter),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideClientHydration(
      withEventReplay(),
      withHttpTransferCacheOptions({ filter: req => !req.context.get(SKIP_TRANSFER_CACHE) }),
    ),
  ],
};
