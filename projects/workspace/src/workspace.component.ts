import { DatePipe, NgFor, NgIf } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, HostListener, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { App } from '@capacitor/app';
import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { Router } from '@angular/router';
import { ConfirmationService } from 'primeng/api';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { CarouselModule } from 'primeng/carousel';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { firstValueFrom } from 'rxjs';

import { ChatApi, ChatAttachments, ChatConversation, ConnectionView, ChatUser, chatError, ChatMessage, Interest, InterestGroup, PlaceArea, PlaceCategory, Profile, compareMessages, conversationTitle, initials, mergeMessages, newMessageId, sharedPublicVideo, trackById } from '@soci-all-ize/chat';
import { DiscoverModule } from '@soci-all-ize/discover';
import { LiveAudioComponent } from '@soci-all-ize/live-audio';
import { ThreadModule } from '@soci-all-ize/thread';
import { AreaPickerComponent } from './area-picker.component';
import { TranslationPreferences } from './translation-preferences';
import { AREA_MAP_RENDERER } from './area-map';

const shareTarget = registerPlugin<{
  take(): Promise<{ text?: string }>;
  addListener(name: 'sharedText', callback: (value: { text?: string }) => void): Promise<PluginListenerHandle>;
}>('ShareTarget');

type Section = 'messages' | 'discover' | 'live-audio' | 'profile';
type ChatAlert = { callMode?: 'audio' | 'video'; id: number; title: string; detail: string; icon: string; conversationId?: string; requestId?: string };
const PAGE = 25;
const MESSAGE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

// Suggested browse order for the built-in catalog.
const INTEREST_ICONS = new Map([
  ['music', '🎧'],
  ['travel', '🧳'],
  ['film', '🍿'],
  ['gaming', '🎮'],
  ['cooking', '🍳'],
  ['fitness', '🏋️'],
  ['books', '📚'],
  ['photography', '📸'],
  ['football', '⚽'],
  ['nature', '🌿'],
  ['hiking', '🥾'],
  ['baking', '🧁'],
  ['board-games', '🎲'],
  ['languages', '💬'],
  ['design', '🎨'],
  ['digital-art', '🖌️'],
  ['software', '💻'],
  ['science', '🔬'],
  ['entrepreneurship', '🚀'],
]);
const INTEREST_ORDER = new Map([...INTEREST_ICONS.keys()].map((slug, index) => [slug, index]));

@Component({
  selector: 'app-chat-workspace',
  imports: [NgFor, NgIf, DatePipe, FormsModule, AvatarModule, ButtonModule, CarouselModule, ConfirmDialogModule, DialogModule, InputTextModule,
    DiscoverModule, LiveAudioComponent, ThreadModule, AreaPickerComponent],
  providers: [ConfirmationService, ChatAttachments],
  templateUrl: './workspace.component.html',
  styleUrl: './workspace.component.css',
})
export class WorkspaceComponent implements OnInit, OnDestroy {
  protected readonly trackById = trackById;
  private readonly api = inject(ChatApi);
  private readonly attachments = inject(ChatAttachments);
  private readonly areaMapRenderer = inject(AREA_MAP_RENDERER);
  private readonly router = inject(Router);
  private readonly confirmation = inject(ConfirmationService);
  protected readonly initials = initials;
  protected readonly section = signal<Section>('messages');
  protected readonly profile = signal<Profile | null>(null);
  protected readonly accountLoading = signal(false);
  protected readonly accountError = signal('');
  protected readonly pendingPrivacy = signal<number | null>(null);
  protected readonly privacyChecked = signal(false);
  protected readonly callsEnabled = signal(false);
  protected readonly notice = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly connection = signal<'Connecting' | 'Live' | 'Reconnecting'>('Connecting');
  protected readonly inbox = signal<ChatConversation[]>([]);
  protected readonly inboxLoading = signal(false);
  protected readonly inboxMore = signal(false);
  protected readonly inboxQuery = signal('');
  protected readonly callConversationId = signal('');
  protected readonly threadCall = signal<{ conversation: ChatConversation; mode: 'audio' | 'video' } | null>(null);
  protected readonly translation = new TranslationPreferences();
  protected readonly savedTranslation = signal('');
  protected readonly sharedLink = signal('');
  protected shareConversationId = '';
  private shareListener?: Promise<PluginListenerHandle>;

  protected readonly selectedId = signal<string | null>(null);
  protected readonly active = computed(() => this.inbox().find(conversation => conversation.id === this.selectedId()));
  protected readonly filteredInbox = computed(() => {
    const text = this.inboxQuery().trim().toLocaleLowerCase();
    return this.inbox().filter(conversation => this.title(conversation).toLocaleLowerCase().includes(text));
  });
  protected readonly threadOpen = signal(false);
  protected readonly messages = signal<ChatMessage[]>([]);
  protected readonly historyLoading = signal(false);
  protected readonly historyError = signal('');
  protected readonly nextBefore = signal<string | null>(null);
  protected readonly olderBusy = signal(false);
  protected readonly interests = signal<Interest[]>([]);
  protected readonly chosenInterests = signal<string[]>([]);
  protected readonly interestLimit = 15;
  protected readonly interestSlides = computed(() => this.interests()
    .slice()
    .sort((first, second) => (INTEREST_ORDER.get(first.slug) ?? Infinity) - (INTEREST_ORDER.get(second.slug) ?? Infinity)
      || first.name.localeCompare(second.name))
    .map((interest, index) => ({ ...interest, index, icon: INTEREST_ICONS.get(interest.slug) ?? '✨' })));
  protected readonly selectedInterestDetails = computed(() => this.interests()
    .filter(interest => this.chosenInterests().includes(interest.id)));
  protected readonly interestCarouselBreakpoints = [{ breakpoint: '560px', numVisible: 1, numScroll: 1 }];
  protected readonly discoverTab = signal<'people' | 'groups'>('people');
  protected readonly discoveredGroups = signal<InterestGroup[]>([]);
  protected readonly moreGroups = signal(false);
  protected readonly groupsLoading = signal(false);
  protected readonly groupsError = signal('');
  protected groupQuery = '';
  private groupPage = 0;
  private groupSearch = '';
  private groupRevision = 0;
  protected readonly groupFormOpen = signal(false);
  protected readonly groupFormError = signal('');
  protected readonly groupFormSource = signal<string | null>(null);
  protected readonly groupFormInterests = signal<string[]>([]);
  protected groupFormName = '';
  protected candidateQuery = '';
  protected readonly groupCandidates = signal<ChatUser[]>([]);
  protected readonly candidatesLoading = signal(false);
  private candidateRevision = 0;
  protected readonly groupVisible = signal(false);
  protected readonly inviteVisible = signal(false);
  protected readonly groupError = signal('');
  protected readonly canManage = computed(() => this.active()?.myRole === 'OWNER' || this.active()?.myRole === 'ADMIN');
  protected readonly memberIds = computed(() => this.active()?.participants.map(user => user.id) ?? []);
  protected displayName = '';
  protected places = { current: '', past: '', upcoming: '', wishlist: '', share: false };
  protected readonly placeFields = [
    { key: 'current', label: 'Current city' },
    { key: 'past', label: 'Past city' },
    { key: 'upcoming', label: 'Upcoming city' },
    { key: 'wishlist', label: 'Wishlist city' },
  ] as const;
  protected readonly mapField = signal<(typeof this.placeFields)[number] | null>(null);
  protected readonly placeAreas = signal<Partial<Record<PlaceCategory, PlaceArea>>>({});
  protected placePrompt = '';
  protected readonly placeBusy = signal(false);
  protected readonly placeFeedback = signal('');
  protected groupTitle = '';
  private socket?: WebSocket;
  private reconnect?: ReturnType<typeof setTimeout>;
  protected readonly connections = signal<ConnectionView[]>([]);
  protected readonly pendingRequests = computed(() => this.connections().filter(item => item.status === 'PENDING'));
  protected readonly activeConnection = computed(() =>
    this.connections().find(item => item.conversationId && item.conversationId === this.selectedId()));
  private connectionPoll?: ReturnType<typeof setInterval>;
  private connectionRevision = 0;

  private syncingHistory = false;
  protected readonly alerts = signal<ChatAlert[]>([]);
  protected readonly presenceAlertError = signal('');
  protected readonly nearbyAlertError = signal('');
  protected nearbyRadiusKm: number | null = 100;
  private alertId = 0;
  private readonly alertTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private presencePoll?: ReturnType<typeof setInterval>;
  private nearbyPoll?: ReturnType<typeof setInterval>;
  private checkingPresence = false;
  private checkingNearby = false;
  private readonly contactPresence = new Map<string, boolean>();
  private nearbyIds = new Set<string>();
  private readonly notifiedMessages = new Set<string>();

  private poll?: ReturnType<typeof setInterval>;
  private reconnectAttempts = 0;
  private stopped = false;
  private generation = 0;
  private historyLoaded = false;
  private inboxRevision = 0;
  private pageOffset = 0;
  private readonly readWatermarks = new Map<string, string>();

  constructor() {
    effect(onCleanup => {
      if (!this.threadCall() || Capacitor.getPlatform() !== 'android') return;
      const listener = App.addListener('backButton', () => this.threadCall.set(null));
      onCleanup(() => void listener.then(handle => handle.remove()).catch(() => undefined));
    });
  }

  ngOnInit(): void {
    const url = new URL(location.href);
    const text = [url.searchParams.get('url'), url.searchParams.get('text')].filter(Boolean).join(' ');
    if (text && sharedPublicVideo(text)) {
      this.onSharedText(text);
      url.searchParams.delete('url');
      url.searchParams.delete('text');
      history.replaceState(history.state, '', url);
    } else {
      try { this.onSharedText(sessionStorage.getItem('pending-socialize-share') ?? ''); }
      catch { /* The tab may restrict storage. */ }
    }
    if (Capacitor.getPlatform() === 'android') {
      this.shareListener = shareTarget.addListener('sharedText', value => this.onSharedText(value.text ?? ''));
      void this.shareListener.catch(() => undefined);
      void shareTarget.take().then(value => this.onSharedText(value.text ?? '')).catch(() => undefined);
    }
    void this.initialize();
  }

  ngOnDestroy(): void {
    this.stopped = true;
    void this.shareListener?.then(listener => listener.remove()).catch(() => undefined);
    this.generation++;
    clearTimeout(this.reconnect);
    clearInterval(this.poll);
    clearInterval(this.connectionPoll);
    this.connectionRevision++;
    clearInterval(this.presencePoll);
    clearInterval(this.nearbyPoll);
    this.alertTimers.forEach(timer => clearTimeout(timer));
    this.socket?.close();
  }

  @HostListener('document:visibilitychange')
  protected visibleAgain(): void {
    this.pruneExpiredMessages();
    this.markRead();
    if (!document.hidden && this.profile()) {
      void this.checkPresence();
      void this.checkNearby();
    }
  }

  protected async initialize(): Promise<void> {
    this.accountLoading.set(true);
    this.accountError.set('');
    try {
      const privacy = await firstValueFrom(this.api.privacy());
      if (this.stopped) return;
      this.callsEnabled.set(privacy.callsEnabled);
      this.pendingPrivacy.set(privacy.accepted ? null : privacy.version);
      if (!privacy.accepted) return;
      const profile = await firstValueFrom(this.api.profile());
      if (this.stopped) return;
      this.profile.set(profile);
      this.displayName = profile.user.displayName;
      this.translation.load(profile.user.id);
      this.attachments.start(profile.user.id);
      this.savedTranslation.set(this.translation.locale());
      this.nearbyRadiusKm = profile.nearbyRadiusKm ?? 100;
      const places = profile.places;
      this.placeAreas.set(places?.areas ?? {});
      if (places) this.places = {
        current: places.current ?? '', past: places.past ?? '', upcoming: places.upcoming ?? '',
        wishlist: places.wishlist ?? '', share: places.share,
      };
      this.chosenInterests.set(profile.interests.map(interest => interest.id));
      if (!profile.interests.length) this.navigate('profile');
      this.openSocket();
      this.poll = setInterval(() => {
        this.pruneExpiredMessages();
        if (!document.hidden) void this.refreshInbox();
      }, 20_000);
      await this.refreshInbox();
      void this.refreshConnections();
      this.connectionPoll ??= setInterval(() => void this.refreshConnections(), 5000);
      if (this.stopped) return;
      void this.checkPresence();
      void this.checkNearby();
      this.presencePoll ??= setInterval(() => void this.checkPresence(), 5000);
      this.nearbyPoll ??= setInterval(() => void this.checkNearby(), 60_000);
    } catch (error) {
      if (!this.unauthorized(error)) this.accountError.set(chatError(error, 'Could not load your account. Is the chat server running?'));
    } finally {
      this.accountLoading.set(false);
    }
  }

  protected async acceptPrivacy(): Promise<void> {
    const version = this.pendingPrivacy();
    if (version === null || !this.privacyChecked() || this.busy()) return;
    this.busy.set(true);
    this.accountError.set('');
    try {
      await firstValueFrom(this.api.acceptPrivacy(version));
      if (!this.stopped) await this.initialize();
    } catch (error) {
      if (!this.unauthorized(error)) this.accountError.set(chatError(error, 'Could not save your acceptance. Try again.'));
    } finally {
      this.busy.set(false);
    }
  }

  private pruneExpiredMessages(): void {
    const cutoff = Date.now() - MESSAGE_LIFETIME_MS;
    this.messages.update(messages => messages.some(message => Date.parse(message.sentAt) <= cutoff)
      ? messages.filter(message => Date.parse(message.sentAt) > cutoff) : messages);
  }

  private onSharedText(text: string): void {
    const video = sharedPublicVideo(text);
    if (!video || this.stopped) return;
    this.shareConversationId = this.selectedId() ?? '';
    this.sharedLink.set(video.canonical);
    try { sessionStorage.setItem('pending-socialize-share', video.canonical); }
    catch { /* Sharing still works while the workspace stays open. */ }
  }

  protected closeSharedLink(): void {
    this.sharedLink.set('');
    this.shareConversationId = '';
    try { sessionStorage.removeItem('pending-socialize-share'); }
    catch { /* The tab may restrict storage. */ }
  }

  protected async sendSharedLink(): Promise<void> {
    const link = this.sharedLink();
    const conversation = this.inbox().find(item => item.id === this.shareConversationId);
    if (!link || !conversation || this.busy()) return;
    this.busy.set(true);
    try {
      const message = await firstValueFrom(this.api.send(conversation.id, link, newMessageId()));
      this.navigate('messages');
      this.select(conversation);
      this.acceptMessage(message);
      this.closeSharedLink();
    } catch (error) {
      this.error.set(chatError(error, 'Could not share this video.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected navigate(section: Section): void {
    if (section !== 'live-audio') this.callConversationId.set('');
    this.section.set(section);
    this.error.set('');
    this.notice.set('');
    if (section === 'profile') {
      void this.areaMapRenderer.prepare?.().catch(() => {});
      if (this.interests().length === 0) void this.loadInterests();
    }
    if (section === 'messages') this.markRead();
    if (section === 'discover') {
      void this.refreshConnections();
      if (this.discoverTab() === 'groups') void this.loadGroups();
    }
  }

  protected title(conversation: ChatConversation): string {
    return conversationTitle(conversation, this.profile()?.user.id ?? '');
  }

  protected async refreshInbox(more = false): Promise<void> {
    if (this.stopped || (more && this.inboxLoading())) return;
    const revision = ++this.inboxRevision;
    const offset = more ? this.pageOffset : 0;
    const limit = more ? PAGE : Math.min(100, Math.max(PAGE, offset || this.pageOffset));
    this.inboxLoading.set(true);
    try {
      const conversations = await firstValueFrom(this.api.conversations(offset, limit));
      if (this.stopped || revision !== this.inboxRevision) return;
      this.pageOffset = offset + conversations.length;
      this.inboxMore.set(conversations.length === limit);
      if (more) {
        conversations.forEach(conversation => this.saveSummary(conversation));
      } else {
        const known = this.active();
        this.inbox.set(conversations);
        if (known && !this.active()) {
          try {
            this.saveSummary(await firstValueFrom(this.api.conversation(known.id)));
          } catch (error) {
            if (this.selectedId() === known.id && error instanceof HttpErrorResponse && error.status === 404) {
              this.closeThread();
              this.error.set('You no longer have access to this conversation.');
            } else {
              this.unauthorized(error);
            }
          }
        }
      }
    } catch (error) {
      if (revision === this.inboxRevision && !this.unauthorized(error)) {
        this.error.set(chatError(error, 'Could not refresh your conversations.'));
      }
    } finally {
      if (revision === this.inboxRevision) this.inboxLoading.set(false);
    }
  }

  protected select(conversation: ChatConversation): void {
    this.section.set('messages');
    this.threadOpen.set(true);
    this.error.set('');
    this.notice.set('');
    this.groupVisible.set(false);
    if (this.selectedId() !== conversation.id) {
      this.generation++;
      this.historyLoaded = false;
      this.messages.set([]);
      this.nextBefore.set(null);
      this.selectedId.set(conversation.id);
      this.olderBusy.set(false);
    }
    void this.loadHistory();
  }

  protected async loadHistory(older = false): Promise<void> {
    const id = this.selectedId();
    const before = older ? this.nextBefore() : null;
    if (!id || (older && (!before || this.olderBusy()))) return;
    const generation = this.generation;
    const current = () => !this.stopped && generation === this.generation;
    if (older) this.olderBusy.set(true);
    else this.historyLoading.set(true);
    this.historyError.set('');
    try {
      const page = await firstValueFrom(this.api.history(id, before ?? undefined));
      if (!current()) return;
      this.messages.update(messages => mergeMessages(messages, page.messages));
      if (older || !this.historyLoaded) this.nextBefore.set(page.nextBefore);
      this.historyLoaded = true;
      this.markRead();
    } catch (error) {
      if (current() && !this.unauthorized(error)) {
        this.historyError.set(chatError(error, 'Could not load conversation history.'));
      }
    } finally {
      if (current()) {
        if (older) this.olderBusy.set(false);
        else this.historyLoading.set(false);
      }
    }
  }

  protected onScopeRemoved(conversationId: string, reason: string): void {
    if (this.selectedId() === conversationId) this.closeThread();
    this.inbox.update(items => items.filter(item => item.id !== conversationId));
    this.error.set(reason);
    void this.refreshConnections();
    void this.refreshInbox();
  }

  protected backToInbox(): void {
    this.threadOpen.set(false);
  }

  protected goHome(): void {
    this.closeThread();
    this.navigate('messages');
  }

  private async refreshConnections(): Promise<void> {
    if (this.stopped) return;
    const revision = ++this.connectionRevision;
    try {
      const items = await firstValueFrom(this.api.connections());
      if (this.stopped || revision !== this.connectionRevision) return;
      const open = this.activeConnection();
      const previous = new Map(this.connections().map(item => [item.id, item]));
      this.connections.set(items);
      const incoming = new Set(items.filter(item => item.incoming && item.status === 'PENDING').map(item => item.id));
      for (const alert of this.alerts()) {
        if (alert.requestId && !incoming.has(alert.requestId)) this.dismissAlert(alert.id);
      }
      for (const item of items) {
        const before = previous.get(item.id);
        if (incoming.has(item.id) && (!before?.incoming || before.status !== 'PENDING')) {
          this.showAlert({ title: 'New chat request', detail: item.peer.displayName + ' wants to start a text chat.',
            icon: 'pi-user-plus', requestId: item.id });
        } else if (!item.incoming && before?.status === 'PENDING' && item.status === 'ACCEPTED') {
          this.showAlert({ title: 'Chat request accepted', detail: item.peer.displayName + ' accepted your request.',
            icon: 'pi-comment', conversationId: item.conversationId ?? undefined });
        }
      }
      if (open && !items.some(item => item.conversationId === open.conversationId && item.status === 'ACCEPTED')) {
        this.closeThread();
        this.error.set('This connection has ended.');
        void this.refreshInbox();
      }
    } catch (error) {
      if (revision === this.connectionRevision && !this.unauthorized(error) && this.section() === 'discover') {
        this.error.set(chatError(error, 'Could not load chat requests.'));
      }
    }
  }

  protected confirmEndConnection(conversationId: string, block: boolean): void {
    this.confirmation.confirm({
      header: block ? 'Block connection?' : 'Remove connection?',
      message: block
        ? 'This closes the chat and prevents either person from sending a new request.'
        : 'This closes the chat. Either person can send a new request later.',
      acceptLabel: block ? 'Block' : 'Remove',
      rejectLabel: 'Cancel',
      acceptButtonProps: { severity: 'danger' },
      accept: () => void this.endConnection(conversationId, block),
    });
  }

  private async endConnection(conversationId: string, block: boolean): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await firstValueFrom(block ? this.api.blockConnection(conversationId) : this.api.removeConnection(conversationId));
      if (this.selectedId() === conversationId) this.closeThread();
      this.inbox.update(items => items.filter(item => item.id !== conversationId));
      await Promise.all([this.refreshConnections(), this.refreshInbox()]);
    } catch (error) {
      if (!this.unauthorized(error)) this.error.set(chatError(error, 'Could not update the connection.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async startChat(request: { ids: string[] }): Promise<void> {
    if (this.busy() || request.ids.length !== 1) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const connection = await firstValueFrom(this.api.requestConnection(request.ids[0]));
      if (connection.status === 'PENDING' && !connection.incoming
          && !this.connections().some(item => item.id === connection.id && item.status === 'PENDING')) {
        this.showAlert({ title: 'Chat request sent', detail: 'Waiting for ' + connection.peer.displayName + ' to accept.',
          icon: 'pi-send' });
      }
      if (connection.conversationId) {
        const conversation = await firstValueFrom(this.api.conversation(connection.conversationId));
        this.saveSummary(conversation);
        this.select(conversation);
      }
      await this.refreshConnections();
    } catch (error) {
      if (!this.unauthorized(error)) this.error.set(chatError(error, 'Could not request this chat.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async respondToRequest(id: string, accept: boolean): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const connection = await firstValueFrom(this.api.decideConnection(id, accept));
      await this.refreshConnections();
      if (connection.conversationId) {
        const conversation = await firstValueFrom(this.api.conversation(connection.conversationId));
        this.saveSummary(conversation);
        this.select(conversation);
      }
    } catch (error) {
      if (!this.unauthorized(error)) this.error.set(chatError(error, 'Could not update the request.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async loadInterests(): Promise<void> {
    try {
      this.interests.set(await firstValueFrom(this.api.interests()));
    } catch (error) {
      if (!this.unauthorized(error)) this.error.set(chatError(error, 'Could not load interests.'));
    }
  }

  protected toggleInterest(id: string): void {
    this.chosenInterests.update(ids => {
      if (ids.includes(id)) return ids.filter(item => item !== id);
      return ids.length < this.interestLimit ? [...ids, id] : ids;
    });
  }

  protected async suggestPlaces(): Promise<void> {
    if (!this.placePrompt.trim() || this.placeBusy() || this.busy()) return;
    this.placeBusy.set(true);
    this.placeFeedback.set('');
    try {
      const suggestions = await firstValueFrom(this.api.suggestPlaces(this.placePrompt.trim()));
      let added = false;
      for (const category of ['past', 'upcoming', 'wishlist'] as const) {
        const city = suggestions[category];
        if (city && !this.places[category].trim()) {
          this.places[category] = city;
          added = true;
        }
      }
      this.placeFeedback.set(added ? 'Review the suggested cities before saving.' : 'No suggestions for the empty city fields.');
    } catch (error) {
      if (!this.unauthorized(error)) this.placeFeedback.set(chatError(error, 'City suggestions are unavailable. You can enter them manually.'));
    } finally {
      this.placeBusy.set(false);
    }
  }

  protected async useLocation(): Promise<void> {
    if (this.placeBusy() || this.busy()) return;
    if (!navigator.geolocation) {
      this.placeFeedback.set('Location is unavailable. Enter your city manually.');
      return;
    }
    const original = this.places.current;
    this.placeBusy.set(true);
    this.placeFeedback.set('');
    try {
      const { coords } = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000 });
      });
      if (this.stopped || this.section() !== 'profile') return;
      const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client');
      url.searchParams.set('latitude', coords.latitude.toFixed(2));
      url.searchParams.set('longitude', coords.longitude.toFixed(2));
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('City lookup failed');
      const { city, locality } = await response.json();
      const suggested = city || locality;
      if (typeof suggested !== 'string' || !suggested.trim() || suggested.length > 100) throw new Error('No city found');
      if (!this.stopped && this.section() === 'profile' && this.places.current === original) {
        this.updatePlaceName('current', suggested.trim());
        this.placeAreas.update(areas => ({ ...areas, current: {
          lat: Math.round(coords.latitude * 10) / 10,
          lng: Math.round(coords.longitude * 10) / 10,
          radiusKm: 20,
        } }));
        this.placeFeedback.set('Review the suggested city and approximate area before saving.');
      }
    } catch {
      this.placeFeedback.set('Could not find your city. You can enter it manually.');
    } finally {
      this.placeBusy.set(false);
    }
  }

  protected updatePlaceName(key: PlaceCategory, name: string): void {
    if (this.places[key].trim() !== name.trim() && this.placeAreas()[key]) {
      this.placeAreas.update(areas => {
        const next = { ...areas };
        delete next[key];
        return next;
      });
    }
    this.places[key] = name;
  }

  protected applyMapArea(selection: { name: string; area: PlaceArea }): void {
    const field = this.mapField();
    if (!field) return;
    this.places[field.key] = selection.name;
    this.placeAreas.update(areas => ({ ...areas, [field.key]: selection.area }));
    this.placeFeedback.set('Area selected. Save your profile to keep it.');
    this.mapField.set(null);
  }

  protected async saveProfile(): Promise<void> {
    const name = this.displayName.trim();
    const radius = this.nearbyRadiusKm;
    if (radius === null || !Number.isInteger(radius) || radius < 1 || radius > 500) return;
    if (!name || this.busy() || this.placeBusy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      this.profile.set(await firstValueFrom(this.api.saveProfile(name, this.chosenInterests(), { ...this.places, areas: this.placeAreas() }, radius)));
      void this.checkNearby();
      const userId = this.profile()?.user.id;
      if (userId) this.translation.save(userId);
      this.savedTranslation.set(this.translation.locale());
      this.notice.set('Profile saved.');
    } catch (error) {
      if (!this.unauthorized(error)) this.error.set(chatError(error, 'Could not save your profile.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected showDiscoverTab(tab: 'people' | 'groups'): void {
    this.discoverTab.set(tab);
    if (tab === 'groups') void this.loadGroups();
  }

  protected async loadGroups(more = false): Promise<void> {
    if (more && this.groupsLoading()) return;
    const revision = ++this.groupRevision;
    const page = more ? this.groupPage + 1 : 0;
    const search = more ? this.groupSearch : this.groupQuery.trim();
    this.groupsLoading.set(true);
    this.groupsError.set('');
    try {
      const result = await firstValueFrom(this.api.groups(search, page));
      if (revision !== this.groupRevision || this.stopped) return;
      this.discoveredGroups.set(more ? [...this.discoveredGroups(), ...result.groups] : result.groups);
      this.groupPage = page;
      this.groupSearch = search;
      this.moreGroups.set(result.more);
    } catch (error) {
      if (revision === this.groupRevision && !this.unauthorized(error)) {
        this.groupsError.set(chatError(error, 'Could not load groups.'));
      }
    } finally {
      if (revision === this.groupRevision) this.groupsLoading.set(false);
    }
  }

  protected startGroup(source: string | null = null): void {
    this.groupFormSource.set(source);
    this.groupFormName = '';
    this.groupFormInterests.set([]);
    this.groupFormError.set('');
    this.groupFormOpen.set(true);
  }

  protected toggleGroupInterest(id: string, checked: boolean): void {
    this.groupFormInterests.update(ids => checked ? [...ids, id].slice(0, 3) : ids.filter(item => item !== id));
  }

  protected async createInterestGroup(): Promise<void> {
    const title = this.groupFormName.trim();
    const interests = this.groupFormInterests();
    if (!title || !interests.length || this.busy()) return;
    this.busy.set(true);
    this.groupFormError.set('');
    try {
      const group = await firstValueFrom(this.api.createGroup(title, interests, this.groupFormSource()));
      this.groupFormOpen.set(false);
      this.saveSummary(group);
      this.select(group);
    } catch (error) {
      if (!this.unauthorized(error)) this.groupFormError.set(chatError(error, 'Could not create the group.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async openDiscoveredGroup(group: InterestGroup): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.groupsError.set('');
    try {
      const conversation = await firstValueFrom(group.member ? this.api.conversation(group.id) : this.api.joinGroup(group.id));
      this.saveSummary(conversation);
      this.select(conversation);
    } catch (error) {
      if (!this.unauthorized(error)) this.groupsError.set(chatError(error, 'Could not open the group.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async loadGroupCandidates(): Promise<void> {
    const id = this.selectedId();
    if (!id) return;
    const revision = ++this.candidateRevision;
    this.candidatesLoading.set(true);
    this.groupError.set('');
    this.groupCandidates.set([]);
    try {
      const candidates = await firstValueFrom(this.api.groupCandidates(id, this.candidateQuery.trim()));
      if (revision === this.candidateRevision && id === this.selectedId()) this.groupCandidates.set(candidates);
    } catch (error) {
      if (revision === this.candidateRevision && !this.unauthorized(error)) {
        this.groupError.set(chatError(error, 'Could not find eligible members.'));
      }
    } finally {
      if (revision === this.candidateRevision) this.candidatesLoading.set(false);
    }
  }

  protected openGroup(): void {
    this.groupTitle = this.active()?.title ?? '';
    this.groupError.set('');
    this.inviteVisible.set(false);
    this.candidateQuery = '';
    this.groupCandidates.set([]);
    this.groupVisible.set(true);
  }

  protected renameGroup(): void {
    const name = this.groupTitle.trim();
    if (name) void this.updateGroup(id => firstValueFrom(this.api.renameGroup(id, name)));
  }

  protected invite(id: string): void {
    void this.updateGroup(conversationId => firstValueFrom(this.api.invite(conversationId, id)));
  }

  protected confirmRemove(id: string, name: string): void {
    this.confirmation.confirm({
      header: 'Remove member?',
      message: name + ' will lose access to this group.',
      acceptLabel: 'Remove', rejectLabel: 'Cancel', acceptButtonProps: { severity: 'danger' },
      accept: () => void this.updateGroup(conversationId => firstValueFrom(this.api.remove(conversationId, id))),
    });
  }

  protected confirmLeave(): void {
    this.confirmation.confirm({
      header: 'Leave group?',
      message: 'You’ll lose access to this conversation.',
      acceptLabel: 'Leave', rejectLabel: 'Cancel', acceptButtonProps: { severity: 'danger' },
      accept: () => void this.updateGroup(async id => {
        await firstValueFrom(this.api.leave(id));
        this.inbox.update(list => list.filter(conversation => conversation.id !== id));
        this.closeThread();
      }),
    });
  }

  protected async logout(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await firstValueFrom(this.api.logout());
      await this.router.navigateByUrl('/sign-in', { replaceUrl: true });
    } catch (error) {
      if (!this.unauthorized(error)) this.error.set(chatError(error, 'Could not sign out. Try again.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected testAlert(): void {
    this.showAlert({ title: 'Test notification', detail: 'In-app notifications are visible.', icon: 'pi-bell' });
  }

  protected dismissAlert(id: number): void {
    clearTimeout(this.alertTimers.get(id));
    this.alertTimers.delete(id);
    this.alerts.update(alerts => alerts.filter(alert => alert.id !== id));
  }

  protected async openAlert(alert: ChatAlert): Promise<void> {
    this.dismissAlert(alert.id);
    if (!alert.conversationId) {
      if (alert.requestId) this.discoverTab.set('people');
      this.navigate('discover');
      return;
    }
    try {
      const conversation = this.inbox().find(item => item.id === alert.conversationId)
        ?? await firstValueFrom(this.api.conversation(alert.conversationId));
      if (this.stopped) return;
      this.saveSummary(conversation);
      this.navigate('messages');
      this.select(conversation);
      if (alert.callMode && this.callsEnabled()) this.threadCall.set({ conversation, mode: alert.callMode });
    } catch (error) {
      if (!this.unauthorized(error)) this.error.set(chatError(error, 'Could not open this conversation.'));
    }
  }

  private showAlert(alert: Omit<ChatAlert, 'id'>): void {
    if (this.stopped) return;
    const id = ++this.alertId;
    const oldest = this.alerts()[0];
    if (this.alerts().length >= 3) this.dismissAlert(oldest.id);
    this.alerts.update(alerts => [...alerts, { ...alert, id }]);
    this.alertTimers.set(id, setTimeout(() => this.dismissAlert(id), 9000));
  }

  private notifyMessage(message: ChatMessage): void {
    if (message.senderId === this.profile()?.user.id || message.editedAt || message.deletedAt
        || this.notifiedMessages.has(message.id)) return;
    this.notifiedMessages.add(message.id);
    if (this.notifiedMessages.size > 250) this.notifiedMessages.delete(this.notifiedMessages.values().next().value!);
    if (this.section() === 'messages' && this.threadOpen() && this.selectedId() === message.conversationId) return;
    const conversation = this.inbox().find(item => item.id === message.conversationId);
    const sender = conversation?.participants.find(user => user.id === message.senderId);
    const text = message.text ?? (message.attachmentKind === 'IMAGE' ? 'Shared a photo'
      : message.attachmentKind === 'VIDEO' ? 'Shared a video' : 'Open conversation');
    const group = conversation?.type === 'GROUP';
    this.showAlert({
      title: group ? conversation.title ?? 'Group message' : sender?.displayName ?? 'New message',
      detail: group && sender ? sender.displayName + ': ' + text : text,
      icon: group ? 'pi-users' : 'pi-comment', conversationId: message.conversationId,
    });
  }

  private async checkPresence(): Promise<void> {
    if (this.stopped || document.hidden || this.checkingPresence || this.connection() !== 'Live') return;
    this.checkingPresence = true;
    try {
      const statuses = await firstValueFrom(this.api.contactPresence());
      if (this.stopped || this.connection() !== 'Live') return;
      this.presenceAlertError.set('');
      const current = new Set<string>();
      for (const { user, conversationId, online } of statuses) {
        if (current.has(user.id)) continue;
        current.add(user.id);
        const previous = this.contactPresence.get(user.id);
        this.contactPresence.set(user.id, online);
        if (previous !== undefined && previous !== online) {
          this.showAlert({ title: user.displayName, detail: online ? 'Is online' : 'Went offline',
            icon: online ? 'pi-circle-fill' : 'pi-circle', conversationId });
        }
      }
      for (const id of this.contactPresence.keys()) {
        if (!current.has(id)) this.contactPresence.delete(id);
      }
    } catch {
      if (!this.stopped) this.presenceAlertError.set('Contact alerts are unavailable. Check the connection to the chat server.');
    } finally {
      this.checkingPresence = false;
    }
  }

  private async checkNearby(): Promise<void> {
    if (this.stopped || document.hidden || this.checkingNearby) return;
    const places = this.profile()?.places;
    if (!places?.share || !places.areas?.current) {
      this.nearbyIds.clear();
      this.nearbyAlertError.set('');
      return;
    }
    this.checkingNearby = true;
    try {
      const matches = await firstValueFrom(this.api.nearby());
      if (this.stopped || this.profile()?.places !== places) return;
      this.nearbyAlertError.set('');
      const newMatches = matches.filter(user => !this.nearbyIds.has(user.id));
      this.nearbyIds = new Set(matches.map(user => user.id));
      const first = newMatches[0];
      if (first) {
        this.showAlert({ title: newMatches.length === 1 ? first.displayName + ' is nearby' : newMatches.length + ' nearby matches',
          detail: 'Shared interests within ' + (this.profile()?.nearbyRadiusKm ?? 100) + ' km', icon: 'pi-map-marker' });
      }
    } catch {
      if (!this.stopped) this.nearbyAlertError.set('Nearby alerts are unavailable. Check the connection to the chat server.');
    } finally {
      this.checkingNearby = false;
    }
  }

  protected acceptMessage(message: ChatMessage): void {
    if (this.stopped) return;
    if (this.selectedId() === message.conversationId) {
      this.messages.update(previous => mergeMessages(previous, [message]));
    }
    const summary = this.inbox().find(conversation => conversation.id === message.conversationId);
    if (!summary) {
      void firstValueFrom(this.api.conversation(message.conversationId)).then(conversation => {
        if (!this.stopped) this.saveSummary(conversation);
      }).catch(error => this.unauthorized(error));
    } else if (!summary.lastMessage || compareMessages(message, summary.lastMessage) >= 0) {
      const latest = mergeMessages(summary.lastMessage ? [summary.lastMessage] : [], [message]).at(-1) ?? message;
      const isNew = latest.id !== summary.lastMessage?.id && latest.senderId !== this.profile()?.user.id && !latest.deletedAt;
      this.saveSummary({ ...summary, lastMessage: latest, unread: summary.unread || isNew });
    }
    this.markRead();
  }

  private saveSummary(summary: ChatConversation): void {
    this.inbox.update(list => {
      const next = [summary, ...list.filter(conversation => conversation.id !== summary.id)];
      return next.sort((a, b) => {
        if (!a.lastMessage || !b.lastMessage) return a.lastMessage ? -1 : b.lastMessage ? 1 : 0;
        return compareMessages(b.lastMessage, a.lastMessage);
      });
    });
  }

  private async updateGroup(action: (id: string) => Promise<ChatConversation | void>): Promise<void> {
    const id = this.selectedId();
    if (!id || this.busy()) return;
    this.busy.set(true);
    this.groupError.set('');
    try {
      const conversation = await action(id);
      if (conversation) this.saveSummary(conversation);
    } catch (error) {
      if (!this.unauthorized(error)) this.groupError.set(chatError(error, 'Could not update this group.'));
    } finally {
      this.busy.set(false);
    }
  }

  private closeThread(): void {
    this.generation++;
    this.selectedId.set(null);
    this.threadOpen.set(false);
    this.groupVisible.set(false);
    this.messages.set([]);
    this.nextBefore.set(null);
    this.historyLoading.set(false);
    this.olderBusy.set(false);
  }

  private async notifyGroupAdded(id: string): Promise<void> {
    try {
      const conversation = await firstValueFrom(this.api.conversation(id));
      if (this.stopped || conversation.type !== 'GROUP') return;
      this.saveSummary(conversation);
      if (this.section() === 'messages' && this.threadOpen() && this.selectedId() === id) return;
      if (this.alerts().some(alert => alert.conversationId === id && alert.detail === 'You were added to this group.')) return;
      this.showAlert({ title: conversation.title ?? 'New group', detail: 'You were added to this group.',
        icon: 'pi-users', conversationId: id });
    } catch (error) {
      if (!this.stopped) this.unauthorized(error);
    }
  }

  private openSocket(): void {
    if (this.stopped) return;
    const socket = this.api.live(message => {
      this.notifyMessage(message);
      this.acceptMessage(message);
    }, id => void this.notifyGroupAdded(id), event => {
      void this.attachments.receive(event).catch(() => undefined);
    }, invite => {
      if (!this.callsEnabled() || invite.initiator === this.profile()?.user.username || this.threadCall()) return;
      this.showAlert({ title: invite.mode === 'video' ? 'Incoming video call' : 'Incoming voice call',
        detail: invite.initiator + ' is in the call. Select this alert to join.',
        icon: invite.mode === 'video' ? 'pi-video' : 'pi-phone',
        conversationId: invite.conversationId, callMode: invite.mode });
    });
    this.socket = socket;
    socket.addEventListener('open', () => {
      if (this.stopped || this.socket !== socket) return;
      const reconnecting = this.reconnectAttempts > 0;
      this.reconnectAttempts = 0;
      this.connection.set('Live');
      void this.checkPresence();
      if (reconnecting) {
        void this.refreshInbox();
        void this.recoverHistory();
      }
    });
    socket.addEventListener('close', () => {
      if (this.stopped || this.socket !== socket) return;
      this.connection.set('Reconnecting');
      const delay = Math.min(20_000, 1000 * 2 ** Math.min(5, this.reconnectAttempts++));
      this.reconnect = setTimeout(() => {
        if (!this.stopped) {
          void this.refreshInbox();
          void this.recoverHistory();
          this.openSocket();
        }
      }, delay + Math.random() * 250);
    });
  }

  private async recoverHistory(): Promise<void> {
    const id = this.selectedId();
    const generation = this.generation;
    if (!id || this.syncingHistory) return;
    this.syncingHistory = true;
    // Re-read the loaded portion as well as new messages to recover edits and deletions made offline.
    const oldest = this.messages()[0];
    let before: string | undefined;
    let next: string | null;
    try {
      do {
        const page = await firstValueFrom(this.api.history(id, before));
        if (this.stopped || generation !== this.generation) return;
        this.messages.update(messages => mergeMessages(messages, page.messages));
        next = page.nextBefore;
        before = next ?? undefined;
        if (!oldest || page.messages.some(message => compareMessages(message, oldest) <= 0)) break;
      } while (before);
      if (this.nextBefore() === null && this.messages().length <= 50) this.nextBefore.set(next);
      this.markRead();
    } catch (error) {
      if (generation === this.generation && !this.unauthorized(error)) {
        this.historyError.set(chatError(error, 'Could not sync missed messages.'));
      }
    } finally {
      this.syncingHistory = false;
    }
  }

  private markRead(): void {
    const conversation = this.active();
    const latest = this.messages().at(-1);
    if (!conversation || !latest || !conversation.unread || this.section() !== 'messages'
        || !this.threadOpen() || document.hidden || this.readWatermarks.get(conversation.id) === latest.id) return;
    this.readWatermarks.set(conversation.id, latest.id);
    void firstValueFrom(this.api.read(conversation.id, latest.id)).then(() => {
      this.inbox.update(list => list.map(item => item.id === conversation.id && (!item.lastMessage
        || compareMessages(item.lastMessage, latest) <= 0) ? { ...item, unread: false } : item));
    }).catch(error => {
      if (this.readWatermarks.get(conversation.id) === latest.id) this.readWatermarks.delete(conversation.id);
      this.unauthorized(error);
    });
  }

  private unauthorized(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse) || error.status !== 401) return false;
    if (!this.stopped) void this.router.navigateByUrl('/sign-in', { replaceUrl: true });
    return true;
  }
}
