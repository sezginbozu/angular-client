import { Component, computed, input, linkedSignal, OnInit, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { ChatConversation, conversationTitle, initials } from '@soci-all-ize/chat';
import { LiveAudioRoom } from './live-audio-room';

@Component({
  selector: 'app-live-audio',
  imports: [FormsModule, ButtonModule, SelectModule],
  providers: [LiveAudioRoom],
  templateUrl: './live-audio.component.html',
  styleUrl: './live-audio.component.css',
  host: {
    '(document:fullscreenchange)': 'syncFullscreen()',
    '(document:keydown.escape)': 'exitExpandedCall($event)',
  },
})
export class LiveAudioComponent implements OnInit {
  readonly conversations = input.required<ChatConversation[]>();
  readonly ownId = input.required<string>();
  readonly loading = input.required<boolean>();
  readonly initialConversationId = input('');
  readonly mode = input<'audio' | 'video' | null>(null);
  readonly dismissed = output<void>();

  protected endCall(): void {
    this.room.leave();
    if (this.mode()) this.dismissed.emit();
  }
  protected selectedId = '';
  protected readonly initials = initials;
  protected readonly fullscreenGrid = computed(() => {
    const count = Math.min(this.room.members().length + 1, 32);
    const columns = Math.min(count, Math.ceil(Math.sqrt(count * 1.6)));
    return { columns, rows: Math.ceil(count / columns) };
  });
  protected readonly fullscreen = linkedSignal({ source: () => this.room.joined(), computation: (): 'native' | 'expanded' | null => null });
  protected readonly callOptions = computed(() => this.conversations()
    .filter(conversation => conversation.participants.some(user => user.id !== this.ownId()))
    .map(conversation => ({
      id: conversation.id,
      label: this.title(conversation) + (conversation.type === 'GROUP' ? ' (group)' : ''),
      icon: conversation.type === 'GROUP' ? 'pi-users' : 'pi-user',
    })));

  constructor(protected readonly room: LiveAudioRoom) {}

  ngOnInit(): void {
    this.selectedId = this.initialConversationId();
  }

  protected async toggleFullscreen(stage: HTMLElement): Promise<void> {
    if (this.fullscreen() === 'expanded') {
      this.fullscreen.set(null);
      return;
    }
    const document = stage.ownerDocument;
    if (document.fullscreenElement === stage) {
      await document.exitFullscreen();
      return;
    }
    if (document.fullscreenEnabled && stage.requestFullscreen) {
      try {
        await stage.requestFullscreen();
        return;
      } catch {
        // Some mobile and embedded browsers deny fullscreen for containers.
      }
    }
    if (stage.isConnected) this.fullscreen.set('expanded');
  }

  protected syncFullscreen(): void {
    if (document.fullscreenElement?.classList.contains('call-stage')) {
      this.fullscreen.set('native');
    } else if (this.fullscreen() === 'native') {
      this.fullscreen.set(null);
    }
  }

  protected exitExpandedCall(event: Event): void {
    if (this.fullscreen() !== 'expanded') return;
    event.preventDefault();
    this.fullscreen.set(null);
  }

  protected title(conversation: ChatConversation): string {
    return conversationTitle(conversation, this.ownId());
  }

  protected callTitle(): string {
    const conversation = this.conversations().find(item => item.id === this.selectedId);
    return conversation ? this.title(conversation) : 'Conversation call';
  }

  protected name(username: string): string {
    return this.conversations().find(item => item.id === this.selectedId)?.participants
      .find(user => user.username === username)?.displayName ?? username;
  }

  protected connectionLabel(id: string): string {
    switch (this.room.states()[id]) {
      case 'connected': return 'Connected';
      case 'disconnected': return 'Connection interrupted';
      case 'failed': return 'Connection failed';
      default: return 'Connecting…';
    }
  }
}
