import { DatePipe, NgFor, NgIf } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { DialogModule } from 'primeng/dialog';
import { FormsModule } from '@angular/forms';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { ConfirmationService, MenuItem } from 'primeng/api';
import { Menu, MenuModule } from 'primeng/menu';
import { TextareaModule } from 'primeng/textarea';
import { catchError, distinctUntilChanged, exhaustMap, firstValueFrom, of, timer } from 'rxjs';
import { AttachmentKind, ChatApi, ChatAttachments, ChatConversation, chatError, ChatMessage, conversationTitle, initials, newMessageId, publicVideo, trackById } from '@soci-all-ize/chat';
import { MessageSearchComponent } from './message-search.component';

@Component({
  selector: 'app-chat-thread',
  imports: [NgFor, NgIf, DatePipe, FormsModule, AvatarModule, ButtonModule, DialogModule, MenuModule, TextareaModule, MessageSearchComponent],
  templateUrl: './thread.component.html',
  styleUrl: './thread.component.css',
})
export class ThreadComponent {
  protected readonly trackById = trackById;
  private readonly api = inject(ChatApi);
  private readonly attachments = inject(ChatAttachments);
  private readonly destroy = inject(DestroyRef);
  protected readonly attachmentBusy = signal<string | null>(null);
  protected readonly attachmentUrls = signal<Record<string, string>>({});
  protected readonly media = signal<{ url: string; kind: AttachmentKind } | null>(null);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly publicVideo = publicVideo;
  protected readonly playing = signal<{ title: string; source: SafeResourceUrl; canonical: string } | null>(null);
  private readonly confirmation = inject(ConfirmationService);
  readonly conversation = input.required<ChatConversation>();
  readonly ownId = input.required<string>();
  readonly messages = input.required<ChatMessage[]>();
  readonly loading = input(false);
  readonly translationLocale = input('');
  readonly callsEnabled = input(false);
  readonly call = output<'audio' | 'video'>();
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
  private retry?: { text: string; draft: string; locale: string; replyTo?: string; id: string };
  private pinned = true;
  private oldFirstId?: string;
  private oldHeight = 0;

  constructor() {
    this.destroy.onDestroy(() => Object.values(this.attachmentUrls()).forEach(url => URL.revokeObjectURL(url)));
    effect(() => {
      const messages = new Set(this.messages().filter(message => !message.deletedAt).map(message => message.id));
      this.attachmentUrls.update(urls => {
        const entries = Object.entries(urls);
        const kept = entries.filter(([id, url]) => {
          if (messages.has(id)) return true;
          URL.revokeObjectURL(url);
          if (this.media()?.url === url) this.media.set(null);
          return false;
        });
        return kept.length === entries.length ? urls : Object.fromEntries(kept);
      });
    });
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
        ...(!message.attachmentKind ? [{ label: 'Edit', icon: 'pi pi-pencil', command: () => this.edit(message) }] : []),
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

  protected async attach(input: HTMLInputElement, kind: AttachmentKind): Promise<void> {
    const file = input.files?.item(0);
    input.value = '';
    if (!file || this.attachmentBusy()) return;
    this.attachmentBusy.set('sending');
    this.error.set('');
    try {
      const message = await this.attachments.send(this.conversationId(), kind, file);
      if (this.destroy.destroyed) return;
      this.pinned = true;
      this.changed.emit(message);
    } catch (error) {
      this.error.set(chatError(error, error instanceof Error ? error.message : 'Could not send this attachment.'));
    } finally {
      this.attachmentBusy.set(null);
    }
  }

  protected openAttachment(message: ChatMessage): void {
    const kind = message.attachmentKind;
    if (!kind || this.attachmentBusy()) return;
    const url = this.attachmentUrls()[message.id];
    if (url) {
      this.media.set({ url, kind });
    } else if (message.senderId === this.ownId()) {
      void this.fetchAttachment(message, true);
    } else {
      this.confirmation.confirm({
        header: 'Download attachment?',
        message: 'The sending device needs to be online for a new transfer.',
        accept: () => void this.fetchAttachment(message),
      });
    }
  }

  private async fetchAttachment(message: ChatMessage, open = false): Promise<void> {
    this.attachmentBusy.set(message.id);
    this.error.set('');
    try {
      const local = await this.attachments.local(message);
      if (!local && message.senderId === this.ownId()) throw new Error('This file is on the device that sent it.');
      const file = local ?? await this.attachments.download(message);
      if (this.destroy.destroyed || !this.messages().some(item => item.id === message.id && !item.deletedAt)) return;
      const url = URL.createObjectURL(file);
      this.attachmentUrls.update(urls => ({ ...urls, [message.id]: url }));
      if (open && message.attachmentKind) this.media.set({ url, kind: message.attachmentKind });
    } catch (error) {
      this.error.set(chatError(error, error instanceof Error ? error.message : 'Could not download this attachment.'));
    } finally {
      this.attachmentBusy.set(null);
    }
  }

  protected playVideo(text: string): void {
    const video = publicVideo(text);
    if (video) this.playing.set({
      title: video.title, canonical: video.canonical,
      source: this.sanitizer.bypassSecurityTrustResourceUrl(video.embed),
    });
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
      const link = publicVideo(text);
      const locale = link ? '' : this.translationLocale();
      const reusable = this.retry?.draft === text && this.retry.locale === locale && this.retry.replyTo === replyTo
        ? this.retry : undefined;
      const outgoing = reusable?.text ?? link?.canonical ?? (locale
        ? (await firstValueFrom(this.api.translate(text, locale))).text : text);
      if (context?.kind === 'edit') {
        result = await firstValueFrom(this.api.edit(conversation.id, context.message.id, outgoing));
      } else {
        this.retry = reusable ?? { draft: text, text: outgoing, locale, replyTo, id: newMessageId() };
        result = await firstValueFrom(this.api.send(conversation.id, outgoing, this.retry.id, replyTo));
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
