import { ChatConversation, ChatMessage } from './chat-api.service';

export function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0] ?? '').join('').toUpperCase();
}

export function conversationTitle(conversation: ChatConversation, ownId: string): string {
  return conversation.title || conversation.participants.find(user => user.id !== ownId)?.displayName || 'Direct conversation';
}

export function compareMessages(first: ChatMessage, second: ChatMessage): number {
  const dateOrder = compareInstant(first.sentAt, second.sentAt);
  return dateOrder || (first.id < second.id ? -1 : first.id > second.id ? 1 : 0);
}

export function compareInstant(first: string, second: string): number {
  const milliseconds = Date.parse(first) - Date.parse(second);
  if (milliseconds !== 0) return milliseconds;
  const fraction = (time: string) => /\.(\d+)Z$/.exec(time)?.[1].padEnd(9, '0') ?? '000000000';
  const a = fraction(first), b = fraction(second);
  return a < b ? -1 : a > b ? 1 : 0;
}

export function mergeMessages(previous: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const known = new Map(previous.map(message => [message.id, message]));
  for (const message of incoming) {
    const old = known.get(message.id);
    const revision = message.deletedAt ?? message.editedAt ?? message.sentAt;
    if (!old || (!old.deletedAt || message.deletedAt)
      && compareInstant(revision, old.deletedAt ?? old.editedAt ?? old.sentAt) >= 0) {
      known.set(message.id, message);
    }
  }
  return [...known.values()].sort(compareMessages);
}

export function newMessageId(): string {
  // getRandomValues is also available when testing over a local network address.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function trackById(_index: number, item: { id: string }): string {
  return item.id;
}
