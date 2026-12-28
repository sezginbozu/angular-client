import { chatSocketUrl } from './chat-endpoints';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { switchMap } from 'rxjs';

export interface ChatUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}
export interface Interest {
  id: string;
  slug: string;
  name: string;
}
export type PlaceCategory = 'current' | 'past' | 'upcoming' | 'wishlist';

export interface PlaceArea {
  lat: number;
  lng: number;
  radiusKm: number;
}

export interface ConnectionView {
  id: string;
  peer: ChatUser;
  incoming: boolean;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'BLOCKED';
  conversationId: string | null;
  topics: string | null;
}
export interface ProfilePlaces {
  areas?: Partial<Record<PlaceCategory, PlaceArea>>;
  current: string | null;
  past: string | null;
  upcoming: string | null;
  wishlist: string | null;
  share: boolean;
}

export interface Profile {
  user: ChatUser;
  interests: Interest[];
  places?: ProfilePlaces;
  nearbyRadiusKm?: number;
}
export interface PrivacyStatus {
  version: number;
  accepted: boolean;
  callsEnabled: boolean;
}
export interface Match {
  user: ChatUser;
  sharedInterests: Interest[];
  sharedPlaces?: ProfilePlaces | null;
}
export interface MatchPage {
  matches: Match[];
  nextOffset: number | null;
}
export interface InterestGroup {
  id: string;
  title: string;
  interests: Interest[];
  member: boolean;
}
export interface GroupPage {
  groups: InterestGroup[];
  more: boolean;
}
export interface ChatConversation {
  id: string;
  type: 'DIRECT' | 'GROUP';
  title: string | null;
  participants: ChatUser[];
  myRole: 'OWNER' | 'ADMIN' | 'MEMBER';
  managerIds: string[];
  interests?: Interest[];
  lastMessage: ChatMessage | null;
  unread: boolean;
}
export interface CallInvite {
  type: 'call-invite';
  conversationId: string;
  initiator: string;
  mode: 'audio' | 'video';
}

export type AttachmentKind = 'IMAGE' | 'VIDEO';
export interface AttachmentSignal {
  conversationId: string;
  messageId: string;
  clientMessageId: string;
  transferId: string;
  senderId: string;
  description: { type: 'offer' | 'answer'; sdp: string };
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  clientMessageId: string;
  text: string | null;
  replyToId: string | null;
  sentAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  attachmentKind?: AttachmentKind | null;
}
export interface ChatHistory {
  messages: ChatMessage[];
  nextBefore: string | null;
}
export interface Registration {
  username: string;
  email: string;
  displayName: string;
  password: string;
}

@Injectable({ providedIn: 'root' })
export class ChatApi {
  private readonly http = inject(HttpClient);
  private readonly root = '/api/chat';
  googleOptions() {
    return this.http.get<{clientId: string; nonce: string}>(this.root + '/auth/google');
  }

  googleLogin(credential: string) {
    return this.write<void>('POST', '/auth/google', { credential });
  }


  register(account: Registration) {
    return this.write<ChatUser>('POST', '/auth/register', account);
  }

  login(username: string, password: string) {
    return this.write<void>('POST', '/auth/session', new HttpParams().set('username', username).set('password', password));
  }

  logout() {
    return this.write<void>('POST', '/auth/logout');
  }

  me() {
    return this.http.get<ChatUser>(this.root + '/me');
  }

  connections() {
    return this.http.get<ConnectionView[]>(this.root + '/connections');
  }

  requestConnection(userId: string) {
    return this.write<ConnectionView>('POST', '/connections', { userId });
  }

  decideConnection(id: string, accept: boolean) {
    return this.write<ConnectionView>('PUT', '/connections/' + encodeURIComponent(id), { accept });
  }

  removeConnection(conversationId: string) {
    return this.write<void>('DELETE', '/connections/' + encodeURIComponent(conversationId));
  }

  blockConnection(conversationId: string) {
    return this.write<void>('PUT', '/connections/' + encodeURIComponent(conversationId) + '/block');
  }

  translate(text: string, locale: string) {
    return this.write<{ text: string }>('POST', '/translation', { text, locale });
  }

  profile() {
    return this.http.get<Profile>(this.root + '/profile');
  }

  privacy() {
    return this.http.get<PrivacyStatus>(this.root + '/privacy');
  }

  acceptPrivacy(version: number) {
    return this.write<void>('PUT', '/privacy', { version });
  }

  saveProfile(displayName: string, interestIds: string[], places: ProfilePlaces, nearbyRadiusKm?: number) {
    return this.write<Profile>('PUT', '/profile', { displayName, interestIds, places, nearbyRadiusKm });
  }

  nearby() {
    return this.http.get<ChatUser[]>(this.root + '/profile/nearby');
  }

  suggestPlaces(text: string) {
    return this.write<Pick<ProfilePlaces, 'past' | 'upcoming' | 'wishlist'>>('POST', '/profile/place-suggestions', { text });
  }

  interests() {
    return this.http.get<Interest[]>(this.root + '/interests');
  }

  discover(search: string, offset = 0) {
    return this.http.get<MatchPage>(this.root + '/discover', { params: { search, offset } });
  }

  users(search: string) {
    return this.http.get<ChatUser[]>(this.root + '/users', { params: { search } });
  }

  conversations(offset = 0, limit = 25) {
    return this.http.get<ChatConversation[]>(this.root + '/conversations', { params: { offset, limit } });
  }

  conversation(id: string) {
    return this.http.get<ChatConversation>(this.root + this.thread(id));
  }

  contactPresence() {
    return this.http.get<{ conversationId: string; user: ChatUser; online: boolean }[]>(this.root + '/presence');
  }

  presence(conversationId: string, userId: string) {
    return this.http.get<boolean>(this.root + this.thread(conversationId) + '/presence/' + encodeURIComponent(userId), {
      timeout: 5000,
    });
  }

  create(type: ChatConversation['type'], participantIds: string[], title?: string) {
    return this.write<ChatConversation>('POST', '/conversations', { type, participantIds, title });
  }

  groups(search: string, page: number) {
    return this.http.get<GroupPage>(this.root + '/groups', { params: { search, page } });
  }

  createGroup(title: string, interestIds: string[], sourceConversationId: string | null) {
    return this.write<ChatConversation>('POST', '/groups', { title, interestIds, sourceConversationId });
  }

  joinGroup(id: string) {
    return this.write<ChatConversation>('POST', '/groups/' + encodeURIComponent(id) + '/join');
  }

  groupCandidates(id: string, search: string) {
    return this.http.get<ChatUser[]>(this.root + '/groups/' + encodeURIComponent(id) + '/candidates', { params: { search } });
  }

  history(conversationId: string, before?: string, limit = 50, search?: string) {
    return this.http.get<ChatHistory>(this.root + this.thread(conversationId) + '/messages', {
      params: { limit, ...(before ? { before } : {}), ...(search ? { search } : {}) },
    });
  }

  send(conversationId: string, text: string, clientMessageId: string, replyToId?: string) {
    return this.write<ChatMessage>('POST', this.thread(conversationId) + '/messages', {
      text, clientMessageId, replyToId,
    });
  }

  attach(conversationId: string, clientMessageId: string, kind: AttachmentKind) {
    return this.write<ChatMessage>('POST', this.thread(conversationId) + '/attachments', { clientMessageId, kind });
  }

  attachmentIce() {
    return this.http.get<RTCIceServer[]>(this.root + '/attachments/ice');
  }

  attachmentSignal(conversationId: string, messageId: string, transferId: string, recipientId: string,
    description: RTCSessionDescription) {
    return this.write<void>('POST', this.thread(conversationId) + '/attachments/' + encodeURIComponent(messageId) + '/signal', {
      transferId, recipientId, type: description.type, sdp: description.sdp,
    });
  }

  edit(conversationId: string, messageId: string, text: string) {
    return this.write<ChatMessage>('PATCH', this.thread(conversationId) + '/messages/' + messageId, { text });
  }

  delete(conversationId: string, messageId: string) {
    return this.write<ChatMessage>('DELETE', this.thread(conversationId) + '/messages/' + messageId);
  }

  read(conversationId: string, messageId: string) {
    return this.write<void>('PUT', this.thread(conversationId) + '/read', { messageId });
  }

  renameGroup(conversationId: string, title: string) {
    return this.write<ChatConversation>('PATCH', this.thread(conversationId), { title });
  }

  invite(conversationId: string, userId: string) {
    return this.write<ChatConversation>('POST', this.thread(conversationId) + '/members', { userId });
  }

  remove(conversationId: string, userId: string) {
    return this.write<ChatConversation>('DELETE', this.thread(conversationId) + '/members/' + userId);
  }

  leave(conversationId: string) {
    return this.write<void>('POST', this.thread(conversationId) + '/leave');
  }

  live(onMessage: (message: ChatMessage) => void, onGroupAdded?: (conversationId: string) => void,
    onAttachmentSignal?: (signal: AttachmentSignal) => void, onCallInvite?: (invite: CallInvite) => void): WebSocket {
    const url = chatSocketUrl('/ws/chat');
    const socket = new WebSocket(url);
    socket.addEventListener('message', event => {
      let message: AttachmentSignal | CallInvite | (ChatMessage & { type?: string });
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (typeof message?.conversationId !== 'string') return;
      if ('description' in message) {
        onAttachmentSignal?.(message);
      } else if (message.type === 'group-added') {
        onGroupAdded?.(message.conversationId);
      } else if (message.type === 'call-invite' && 'mode' in message) {
        onCallInvite?.(message);
      } else if ('id' in message && typeof message.id === 'string') {
        onMessage(message);
      }
    });
    return socket;
  }

  private thread(id: string) {
    return '/conversations/' + encodeURIComponent(id);
  }

  private write<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) {
    return this.http.get<{ headerName: string; token: string }>(this.root + '/csrf').pipe(
      switchMap(({ headerName, token }) => this.http.request<T>(method, this.root + path, {
        body, headers: { [headerName]: token },
      })),
    );
  }
}

export function chatError(error: unknown, fallback: string): string {
  return error instanceof HttpErrorResponse && typeof error.error?.detail === 'string'
    ? error.error.detail : fallback;
}
