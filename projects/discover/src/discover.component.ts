import { NgFor, NgIf } from '@angular/common';
import { Component, computed, inject, input, OnDestroy, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { firstValueFrom } from 'rxjs';
import { ChatApi, chatError, Match, initials, trackById } from '@soci-all-ize/chat';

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
  readonly startCall = output<string>();
  readonly callsEnabled = input(true);
  readonly openProfile = output<void>();
  protected readonly initials = initials;
  protected readonly query = signal('');
  protected readonly matches = signal<Match[]>([]);
  protected readonly visible = computed(() => this.matches().filter(match => !this.excludedIds().includes(match.user.id)));
  protected readonly grouping = signal(false);
  protected readonly selected = signal<Match[]>([]);
  protected readonly pending = signal(false);
  protected readonly nextOffset = signal<number | null>(null);
  protected readonly error = signal('');
  protected groupTitle = '';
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

  protected isSelected(id: string): boolean {
    return this.selected().some(match => match.user.id === id);
  }

  protected pick(match: Match): void {
    if (!this.grouping()) {
      this.startChat.emit({ ids: [match.user.id] });
      return;
    }
    const id = match.user.id;
    this.selected.update(current => this.isSelected(id)
      ? current.filter(person => person.user.id !== id)
      : current.length < 49 ? [...current, match] : current);
  }

  protected group(): void {
    const title = this.groupTitle.trim();
    if (title && this.selected().length) this.startChat.emit({ title, ids: this.selected().map(match => match.user.id) });
  }

  protected toggleGrouping(): void {
    this.grouping.update(value => !value);
    this.selected.set([]);
    this.groupTitle = '';
  }
}
