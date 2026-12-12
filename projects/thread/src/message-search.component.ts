import { DatePipe } from '@angular/common';
import { Component, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { takeUntil, Subject } from 'rxjs';
import { ChatApi, ChatConversation, ChatMessage, chatError } from '@soci-all-ize/chat';

@Component({
  selector: 'app-message-search',
  imports: [DatePipe, FormsModule, ButtonModule, InputTextModule],
  template: `
    <form class="action-row" (ngSubmit)="search()">
      <label class="visually-hidden" for="message-search">Find text in this conversation</label>
      <input pInputText id="message-search" type="search" name="query" [(ngModel)]="query"
        placeholder="Find text in this conversation" maxlength="100">
      <p-button type="submit" label="Search" icon="pi pi-search" [disabled]="!query.trim()" />
    </form>
    @if (error()) {
      <p class="feedback" role="alert">{{ error() }}</p>
    }
    @if (loading()) {
      <p class="muted" role="status">Searching messages...</p>
    } @else if (searched() && !results().length && !error()) {
      <p class="muted" role="status">No messages match your search.</p>
    }
    @if (results().length) {
      <ul aria-label="Matching messages">
        @for (message of results(); track message.id) {
          <li>
            <header><strong>{{ sender(message) }}</strong>
              <time [attr.datetime]="message.sentAt">{{ message.sentAt | date:'medium' }}</time>
            </header>
            <p>{{ message.text }}</p>
            @if (loadedIds().has(message.id)) {
              <p-button label="Show in chat" size="small" [text]="true" (onClick)="jump.emit(message.id)" />
            }
          </li>
        }
      </ul>
    }
    @if (nextBefore()) {
      <p-button label="More results" [text]="true" [loading]="loading()" (onClick)="search(true)" />
    }
  `,
  styles: [`
    :host { display: grid; gap: .75rem; }
    form input { flex: 1 1 12rem; min-width: 0; }
    ul { display: grid; gap: .55rem; padding: 0; margin: 0; list-style: none; }
    li { display: grid; gap: .35rem; padding: .75rem; background: var(--wash); border: 1px solid var(--line); border-radius: .75rem; }
    header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .35rem; font-size: .85rem; }
    time { color: var(--muted); }
    li p { white-space: pre-wrap; overflow-wrap: anywhere; }
  `],
})
export class MessageSearchComponent implements OnDestroy {
  private readonly api = inject(ChatApi);
  readonly conversation = input.required<ChatConversation>();
  readonly ownId = input.required<string>();
  readonly loadedIds = input.required<ReadonlyMap<string, ChatMessage>>();
  readonly jump = output<string>();
  protected query = '';
  protected readonly results = signal<ChatMessage[]>([]);
  protected readonly nextBefore = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly searched = signal(false);
  protected readonly error = signal('');
  private readonly cancel = new Subject<void>();
  private term = '';

  ngOnDestroy(): void {
    this.cancel.next();
    this.cancel.complete();
  }

  protected sender(message: ChatMessage): string {
    return message.senderId === this.ownId() ? 'You'
      : this.conversation().participants.find(user => user.id === message.senderId)?.displayName ?? 'Former member';
  }

  protected search(more = false): void {
    const term = more ? this.term : this.query.trim();
    const before = more ? this.nextBefore() : null;
    if (!term || (more && (!before || this.loading()))) return;
    this.cancel.next();
    this.term = term;
    this.loading.set(true);
    this.searched.set(true);
    this.error.set('');
    if (!more) {
      this.results.set([]);
      this.nextBefore.set(null);
    }
    this.api.history(this.conversation().id, before ?? undefined, 25, term).pipe(takeUntil(this.cancel)).subscribe({
      next: page => {
        this.results.update(results => [...results, ...page.messages]);
        this.nextBefore.set(page.nextBefore);
        this.loading.set(false);
      },
      error: error => {
        this.error.set(chatError(error, 'Could not search messages. Try again.'));
        this.loading.set(false);
      },
    });
  }
}
