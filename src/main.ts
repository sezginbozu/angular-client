import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { nativeChatOrigin } from '@soci-all-ize/chat';
import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, RouterOutlet } from '@angular/router';
import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';
import { providePrimeNG } from 'primeng/config';
import { AndroidReleaseNoticeComponent } from './android-release-notice.component';

const Socialize = definePreset(Aura, {
  semantic: {
    primary: {
      50: '{indigo.50}', 100: '{indigo.100}', 200: '{indigo.200}', 300: '{indigo.300}',
      400: '{indigo.400}', 500: '{indigo.500}', 600: '{indigo.600}', 700: '{indigo.700}',
      800: '{indigo.800}', 900: '{indigo.900}', 950: '{indigo.950}',
    },
  },
});

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, AndroidReleaseNoticeComponent],
  template: '<router-outlet /><app-android-release-notice />',
})
class App {}

bootstrapApplication(App, {
  providers: [
    provideHttpClient(withInterceptors([(request, next) => {
      const origin = nativeChatOrigin();
      return next(origin && request.url.startsWith('/api/chat/')
        ? request.clone({ url: origin + request.url, withCredentials: true })
        : request);
    }])),
    providePrimeNG({ theme: { preset: Socialize, options: { darkModeSelector: false } } }),
    provideRouter([
      { path: 'sign-in', loadChildren: () => import('@soci-all-ize/auth').then(m => m.AuthModule) },
      { path: 'messages', loadChildren: () => import('@soci-all-ize/workspace').then(m => m.WorkspaceModule) },
      { path: '', pathMatch: 'full', redirectTo: 'messages' },
      { path: '**', redirectTo: 'messages' },
    ]),
  ],
}).catch(error => console.error('Unable to start Soci-all-ize', error));
