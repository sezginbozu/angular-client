import { NgFor, NgIf } from '@angular/common';
import { Component, computed, inject, input, OnDestroy, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { firstValueFrom } from 'rxjs';
import { ChatApi, chatError, ConnectionView, Match, initials, trackById } from '@soci-all-ize/chat';

@Component({
  selector: 'app-discover',
  imports: [NgFor, NgIf, FormsModule, AvatarModule, ButtonModule, InputTextModule],
  templateUrl: './discover.component.html',
  styleUrl: './discover.component.css',
})
export class DiscoverComponent implements OnInit, OnDestroy {
  protected readonly trackById = trackById;

  protected trackByUserId(_index: number, match: { user: { id: string } }): string {
    return match.user.id;
  }
  private readonly api = inject(ChatApi);
  readonly hasInterests = input.required<boolean>();
  readonly inviting = input(false);
  readonly excludedIds = input<readonly string[]>([]);
  readonly busy = input(false);
  readonly startChat = output<{ ids: string[]; title?: string }>();
  readonly connections = input<readonly ConnectionView[]>([]);
  readonly openProfile = output<void>();
  protected readonly initials = initials;
  protected readonly query = signal('');
  protected readonly matches = signal<Match[]>([]);
  protected readonly visible = computed(() => this.matches().filter(match => !this.excludedIds().includes(match.user.id)));
  protected readonly pending = signal(false);
  protected readonly nextOffset = signal<number | null>(null);
  protected readonly error = signal('');
  private timer?: ReturnType<typeof setTimeout>;
  private revision = 0;

  ngOnInit(): void {
    if (this.hasInterests()) void this.load(0);
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
    this.revision++;
  }

  protected search(text: string): void {
    this.query.set(text);
    this.matches.set([]);
    this.nextOffset.set(null);
    this.error.set('');
    this.revision++;
    clearTimeout(this.timer);
    this.pending.set(true);
    this.timer = setTimeout(() => void this.load(0), 250);
  }

  protected async load(offset: number): Promise<void> {
    const revision = ++this.revision;
    this.pending.set(true);
    this.error.set('');
    try {
      const page = await firstValueFrom(this.api.discover(this.query().trim(), offset));
      if (revision !== this.revision) return;
      this.matches.update(current => offset === 0 ? page.matches : [...current, ...page.matches]);
      this.nextOffset.set(page.nextOffset);
    } catch (error) {
      if (revision === this.revision) this.error.set(chatError(error, 'Could not load people. Try again.'));
    } finally {
      if (revision === this.revision) this.pending.set(false);
    }
  }

  protected connection(id: string): ConnectionView | undefined {
    return this.connections().find(connection => connection.peer.id === id);
  }

  protected pick(match: Match): void {
    this.startChat.emit({ ids: [match.user.id] });
  }
}
