import { DatePipe, NgIf } from '@angular/common';
import { Component, effect, inject, input, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { takeUntil, Subject } from 'rxjs';
import { ChatApi, ChatConversation, ChatMessage, chatError } from '@soci-all-ize/chat';

@Component({
  selector: 'app-message-search',
  imports: [DatePipe, NgIf, FormsModule, ButtonModule, InputTextModule],
  template: `
    <form class="action-row" (ngSubmit)="search()" (keydown.escape)="close()">
      <label class="visually-hidden" for="message-search">Find text in this conversation</label>
      <input pInputText id="message-search" type="search" name="query" [(ngModel)]="query"
        placeholder="Find messages" maxlength="100" (search)="!query.trim() && close()">
      <p-button type="submit" ariaLabel="Find messages" icon="pi pi-search" [text]="true" [disabled]="!query.trim()" />
    </form>
    <section class="results" *ngIf="searched()" aria-label="Message search results" (keydown.escape)="close()">
    <p-button ariaLabel="Close search results" icon="pi pi-times" [text]="true" (onClick)="close()" />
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
              <p-button label="Show in chat" size="small" [text]="true" (onClick)="select(message.id)" />
            }
          </li>
        }
      </ul>
    }
    @if (nextBefore()) {
      <p-button label="More results" [text]="true" [loading]="loading()" (onClick)="search(true)" />
    }
    </section>
  `,
  styles: [`
    :host { display: block; flex: 0 1 14rem; min-width: 0; }
    .results { position: absolute; z-index: 2; inset-inline-end: .75rem; inset-block-start: calc(100% - 1px);
      width: min(28rem, calc(100% - 1.5rem)); max-height: min(22rem, 55dvh); overflow: auto;
      padding: .75rem; border: 1px solid var(--line); border-radius: .75rem; background: var(--surface);
      box-shadow: 0 .5rem 1.5rem #24194a1a; }
    form { display: flex; flex-wrap: nowrap; gap: .15rem; }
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

  constructor() {
    effect(() => {
      this.conversation().id;
      this.query = '';
      this.close();
    });
  }

  protected close(): void {
    this.cancel.next();
    this.searched.set(false);
    this.loading.set(false);
    this.results.set([]);
    this.nextBefore.set(null);
  }

  protected select(id: string): void {
    this.close();
    this.jump.emit(id);
  }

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
