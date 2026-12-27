import { DatePipe, NgFor, NgIf } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { ConfirmationService, MenuItem } from 'primeng/api';
import { Menu, MenuModule } from 'primeng/menu';
import { TextareaModule } from 'primeng/textarea';
import { catchError, distinctUntilChanged, exhaustMap, firstValueFrom, of, timer } from 'rxjs';
import { ChatApi, ChatConversation, chatError, ChatMessage, conversationTitle, initials, newMessageId, trackById } from '@soci-all-ize/chat';
import { MessageSearchComponent } from './message-search.component';

@Component({
  selector: 'app-chat-thread',
  imports: [NgFor, NgIf, DatePipe, FormsModule, AvatarModule, ButtonModule, MenuModule, TextareaModule, MessageSearchComponent],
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
  readonly scopeRemoved = output<string>();
  protected readonly initials = initials;
  protected readonly title = computed(() => conversationTitle(this.conversation(), this.ownId()));
  protected readonly peer = computed(() => this.conversation().participants.find(user => user.id !== this.ownId()));
  private readonly conversationId = computed(() => this.conversation().id);
  private readonly directPeerId = computed(() => this.conversation().type === 'DIRECT' ? this.peer()?.id : undefined);
  protected readonly peerOnline = signal<boolean | null>(null);
  protected readonly messageById = computed(() => new Map(this.messages().map(message => [message.id, message])));
  protected readonly draft = signal('');
  protected readonly context = signal<{ kind: 'reply' | 'edit'; message: ChatMessage } | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly messageActions = signal<MenuItem[]>([]);
  private readonly transcript = viewChild<ElementRef<HTMLElement>>('transcript');
  private readonly composer = viewChild<ElementRef<HTMLTextAreaElement>>('composer');
  private readonly emojiDialog = viewChild.required<ElementRef<HTMLDialogElement>>('emojiDialog');
  private emojiPicker?: Promise<void>;
  private retry?: { text: string; replyTo?: string; id: string };
  private pinned = true;
  private oldFirstId?: string;
  private oldHeight = 0;

  constructor() {
    effect(onCleanup => {
      const conversationId = this.conversationId();
      const peerId = this.directPeerId();
      this.peerOnline.set(null);
      if (!peerId) return;

      const subscription = timer(0, 5000).pipe(
        exhaustMap(() => this.api.presence(conversationId, peerId).pipe(catchError(() => of(null)))),
        distinctUntilChanged(),
      ).subscribe(online => this.peerOnline.set(online));
      onCleanup(() => subscription.unsubscribe());
    });

    effect(onCleanup => {
      const pane = this.transcript()?.nativeElement;
      if (!pane) return;
      const resize = new ResizeObserver(() => {
        if (this.pinned) pane.scrollTop = pane.scrollHeight;
      });
      resize.observe(pane);
      onCleanup(() => resize.disconnect());
    });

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

  protected showMessage(id: string): void {
    requestAnimationFrame(() => {
      const message = this.transcript()?.nativeElement.querySelector<HTMLElement>('#message-' + CSS.escape(id));
      message?.scrollIntoView({ block: 'center' });
      message?.focus({ preventScroll: true });
    });
  }

  protected replyTo(message: ChatMessage): void {
    this.context.set({ kind: 'reply', message });
    this.composer()?.nativeElement.focus();
  }

  protected openMessageActions(event: MouseEvent, message: ChatMessage, menu: Menu): void {
    const actions: MenuItem[] = [
      { label: 'Reply', icon: 'pi pi-reply', command: () => this.replyTo(message) },
    ];
    const text = message.text;
    if (text && navigator.clipboard) {
      actions.push({ label: 'Copy text', icon: 'pi pi-copy', command: () => {
        void navigator.clipboard.writeText(text).catch(() => this.error.set('Could not copy this message.'));
      } });
    }
    if (message.senderId === this.ownId()) {
      actions.push(
        { label: 'Edit', icon: 'pi pi-pencil', command: () => this.edit(message) },
        { label: 'Delete', icon: 'pi pi-trash', command: () => this.confirmDelete(message) },
      );
    }
    this.messageActions.set(actions);
    menu.toggle(event);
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

  protected async openEmojiPicker(): Promise<void> {
    const dialog = this.emojiDialog().nativeElement;
    if (dialog.open) return;
    dialog.showModal();

    try {
      this.emojiPicker ??= import('emoji-picker-element').then(({ Picker }) => {
        const dataSource = new URL('assets/emoji/data.json', document.baseURI).href;
        const picker = new Picker({ dataSource });
        picker.addEventListener('emoji-click', event => {
          const emoji = event.detail.unicode;
          if (emoji) this.insertEmoji(emoji);
        });
        dialog.append(picker);
      });
      await this.emojiPicker;
    } catch {
      this.emojiPicker = undefined;
      dialog.close();
      this.error.set('Could not open the emoji picker. Try again.');
    }
  }

  private insertEmoji(emoji: string): void {
    const textarea = this.composer()?.nativeElement;
    if (!textarea || this.busy()) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const draft = this.draft();
    if (draft.length - (end - start) + emoji.length > textarea.maxLength) return;

    this.draft.set(draft.slice(0, start) + emoji + draft.slice(end));
    this.emojiDialog().nativeElement.close();
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  protected keydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !matchMedia('(pointer: coarse)').matches) {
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
      if (error instanceof HttpErrorResponse && error.error?.removedFromChat === true) {
        this.scopeRemoved.emit(chatError(error, 'You were removed from this chat.'));
        return;
      }
      if (error instanceof HttpErrorResponse && error.status === 422) this.retry = undefined;
      this.error.set(chatError(error, 'Could not save the message. Your text is still here. Try again.'));
    } finally {
      this.busy.set(false);
      this.composer()?.nativeElement.focus();
    }
  }
}
