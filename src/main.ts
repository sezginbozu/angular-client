import { provideHttpClient } from '@angular/common/http';
import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, RouterOutlet } from '@angular/router';
import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';
import { providePrimeNG } from 'primeng/config';

const Socialize = definePreset(Aura, {
  semantic: {
    primary: {
      50: '{indigo.50}', 100: '{indigo.100}', 200: '{indigo.200}', 300: '{indigo.300}',
      400: '{indigo.400}', 500: '{indigo.500}', 600: '{indigo.600}', 700: '{indigo.700}',
      800: '{indigo.800}', 900: '{indigo.900}', 950: '{indigo.950}',
    },
  },
});

@Component({ selector: 'app-root', imports: [RouterOutlet], template: '<router-outlet />' })
class App {}

bootstrapApplication(App, {
  providers: [
    provideHttpClient(),
    providePrimeNG({ theme: { preset: Socialize, options: { darkModeSelector: false } } }),
    provideRouter([
      { path: 'sign-in', loadComponent: () => import('./app/auth/auth.component').then(m => m.AuthComponent) },
      { path: 'messages', loadComponent: () => import('./app/workspace/workspace.component').then(m => m.WorkspaceComponent) },
      { path: '', pathMatch: 'full', redirectTo: 'messages' },
      { path: '**', redirectTo: 'messages' },
    ]),
  ],
}).catch(error => console.error('Unable to start Soci-all-ize', error));
