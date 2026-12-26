import { ChangeDetectorRef, DestroyRef, ElementRef, isDevMode, viewChild } from '@angular/core';
import { android, loadGoogle, nativeGoogle } from './google';
import { NgIf } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { firstValueFrom } from 'rxjs';
import { ChatApi, chatError } from '@soci-all-ize/chat';

@Component({
  selector: 'app-auth',
  imports: [NgIf, FormsModule, ButtonModule, InputTextModule],
  templateUrl: './auth.component.html',
  styleUrl: './auth.component.css',
})
export class AuthComponent {
  protected readonly android = android;
  protected readonly googleReady = signal(false);
  private readonly changes = inject(ChangeDetectorRef);
  private readonly button = viewChild.required<ElementRef<HTMLElement>>('googleButton');
  private readonly destroy = inject(DestroyRef);
  private options?: {clientId: string; nonce: string};

  async ngAfterViewInit(): Promise<void> {
    try {
      const options = await firstValueFrom(this.api.googleOptions());
      if (this.destroy.destroyed) return;
      if (!options.clientId || !options.nonce) {
        if (isDevMode()) this.error.set('Google sign-in is disabled. Check GOOGLE_CLIENT_ID on the Spring API and restart it.');
        return;
      }
      this.options = options;
      if (!android) {
        const identity = await loadGoogle();
        if (this.destroy.destroyed) return;
        identity.initialize({
          client_id: options.clientId, nonce: options.nonce,
          callback: result => void this.google(result.credential),
        });
        // Google measures its container when creating the sign-in iframe.
        this.googleReady.set(true);
        this.changes.detectChanges();
        identity.renderButton(this.button().nativeElement, {
          theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill',
        });
      } else {
        this.googleReady.set(true);
      }
    } catch {
      this.googleReady.set(false);
      this.error.set(!this.options
        ? (isDevMode() ? 'Cannot load /api/chat/auth/google. Check the Spring API and Angular proxy, then reload.'
          : 'Google sign-in is unavailable. Reload to retry or use your password.')
        : 'Could not load Google Identity Services. Check whether accounts.google.com is blocked, then reload.');
    }
  }

  protected async google(credential?: string): Promise<void> {
    if (!this.options || this.busy() || this.destroy.destroyed) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (android) credential = (await nativeGoogle.signIn(this.options)).credential;
      if (!credential) throw new Error();
      await firstValueFrom(this.api.googleLogin(credential));
      this.password = '';
      await this.router.navigateByUrl('/messages', { replaceUrl: true });
    } catch (error) {
      if ((error as {code?: string})?.code === 'CANCELED') return;
      this.error.set(error instanceof HttpErrorResponse && error.status === 409
        ? 'This email is already registered. Use your original sign-in method.'
        : 'Google sign-in failed. Reload the page and try again.');
    } finally {
      this.busy.set(false);
    }
  }

  private readonly api = inject(ChatApi);
  private readonly router = inject(Router);
  protected readonly registering = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected username = '';
  protected displayName = '';
  protected email = '';
  protected password = '';

  protected changeMode(): void {
    this.registering.update(value => !value);
    this.error.set('');
    this.password = '';
  }

  protected async submit(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const isRegistration = this.registering();
    try {
      if (isRegistration) {
        await firstValueFrom(this.api.register({
          username: this.username.trim(), email: this.email.trim(),
          displayName: this.displayName.trim(), password: this.password,
        }));
        this.registering.set(false);
      }
      await firstValueFrom(this.api.login(this.username.trim(), this.password));
      this.password = '';
      await this.router.navigateByUrl('/messages', { replaceUrl: true });
    } catch (error) {
      const loginFailure = error instanceof HttpErrorResponse && error.status === 401;
      this.error.set(chatError(error, loginFailure
        ? 'The username or password was not accepted.'
        : 'Could not reach the messaging service. Check the connection and try again.'));
    } finally {
      this.busy.set(false);
    }
  }
}
