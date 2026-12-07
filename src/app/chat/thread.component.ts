import { DatePipe, NgFor, NgIf } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { ConfirmationService } from 'primeng/api';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { ChatApi, ChatConversation, chatError, ChatMessage } from './chat-api.service';
import { conversationTitle, initials, newMessageId, trackById } from './chat-view';

@Component({
  selector: 'app-chat-thread',
  imports: [NgFor, NgIf, DatePipe, FormsModule, AvatarModule, ButtonModule, TextareaModule],
  templateUrl: './thread.component.html',
  styleUrl: './thread.component.css',
})
export class ThreadComponent {
  protected readonly trackById = trackById;
  private readonly api = inject(ChatApi);
  private readonly confirmation = inject(ConfirmationService);
  readonly conversation = input.required<ChatConversation>();
  readonly ownId = input.required<string>();
  readonly messages = input.required<ChatMessage[]>();
  readonly loading = input(false);
  readonly historyError = input('');
  readonly hasOlder = input(false);
  readonly olderBusy = input(false);
  readonly changed = output<ChatMessage>();
  readonly loadOlder = output<void>();
  readonly reload = output<void>();
  readonly back = output<void>();
  readonly showGroup = output<void>();
  protected readonly initials = initials;
  protected readonly title = computed(() => conversationTitle(this.conversation(), this.ownId()));
  protected readonly peer = computed(() => this.conversation().participants.find(user => user.id !== this.ownId()));
  protected readonly messageById = computed(() => new Map(this.messages().map(message => [message.id, message])));
  protected readonly draft = signal('');
  protected readonly context = signal<{ kind: 'reply' | 'edit'; message: ChatMessage } | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly transcript = viewChild<ElementRef<HTMLElement>>('transcript');
  private readonly composer = viewChild<ElementRef<HTMLTextAreaElement>>('composer');
  private retry?: { text: string; replyTo?: string; id: string };
  private pinned = true;
  private oldFirstId?: string;
  private oldHeight = 0;

  constructor() {
    effect(onCleanup => {
      const pane = this.transcript()?.nativeElement;
      const firstId = this.messages()[0]?.id;
      if (!pane) return;
      const before = this.oldHeight;
      const preserve = !!this.oldFirstId && firstId !== this.oldFirstId && !this.pinned;
      this.oldFirstId = firstId;
      const frame = requestAnimationFrame(() => {
        if (this.pinned) pane.scrollTop = pane.scrollHeight;
        else if (preserve) pane.scrollTop += pane.scrollHeight - before;
        this.oldHeight = pane.scrollHeight;
      });
      onCleanup(() => cancelAnimationFrame(frame));
    });
  }

  protected name(message: ChatMessage): string {
    return message.senderId === this.ownId() ? 'You'
      : this.conversation().participants.find(user => user.id === message.senderId)?.displayName ?? 'Former member';
  }

  protected updateScroll(event: Event): void {
    const pane = event.target as HTMLElement;
    this.pinned = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 95;
  }

  protected replyTo(message: ChatMessage): void {
    this.context.set({ kind: 'reply', message });
    this.composer()?.nativeElement.focus();
  }

  protected edit(message: ChatMessage): void {
    this.context.set({ kind: 'edit', message });
    this.draft.set(message.text ?? '');
    this.composer()?.nativeElement.focus();
  }

  protected cancelContext(): void {
    if (this.context()?.kind === 'edit') this.draft.set('');
    this.context.set(null);
    this.error.set('');
  }

  protected confirmDelete(message: ChatMessage): void {
    this.confirmation.confirm({
      header: 'Delete message?',
      message: 'Everyone in the conversation will see that this message was deleted.',
      acceptLabel: 'Delete',
      rejectLabel: 'Cancel',
      acceptButtonProps: { severity: 'danger' },
      accept: () => void this.remove(message),
    });
  }

  private async remove(message: ChatMessage): Promise<void> {
    this.error.set('');
    try {
      this.changed.emit(await firstValueFrom(this.api.delete(message.conversationId, message.id)));
      if (this.context()?.message.id === message.id) this.cancelContext();
    } catch (error) {
      this.error.set(chatError(error, 'Could not delete this message.'));
    }
  }

  protected keydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void this.submit();
    }
  }

  protected async submit(): Promise<void> {
    const text = this.draft().trim();
    if (!text || this.busy()) return;
    const conversation = this.conversation();
    const context = this.context();
    const replyTo = context?.kind === 'reply' ? context.message.id : undefined;
    this.busy.set(true);
    this.error.set('');
    try {
      let result: ChatMessage;
      if (context?.kind === 'edit') {
        result = await firstValueFrom(this.api.edit(conversation.id, context.message.id, text));
      } else {
        if (this.retry?.text !== text || this.retry.replyTo !== replyTo) {
          this.retry = { text, replyTo, id: newMessageId() };
        }
        result = await firstValueFrom(this.api.send(conversation.id, text, this.retry.id, replyTo));
        this.pinned = true;
        const pane = this.transcript()?.nativeElement;
        if (pane) pane.scrollTop = pane.scrollHeight;
      }
      this.retry = undefined;
      this.changed.emit(result);
      this.draft.set('');
      this.context.set(null);
    } catch (error) {
      this.error.set(chatError(error, 'Could not save the message. Your text is still here. Try again.'));
    } finally {
      this.busy.set(false);
      this.composer()?.nativeElement.focus();
    }
  }
}
