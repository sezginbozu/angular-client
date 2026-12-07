import { NgIf } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { firstValueFrom } from 'rxjs';
import { ChatApi, chatError } from '../chat/chat-api.service';

@Component({
  selector: 'app-auth',
  imports: [NgIf, FormsModule, ButtonModule, InputTextModule],
  templateUrl: './auth.component.html',
  styleUrl: './auth.component.css',
})
export class AuthComponent {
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
