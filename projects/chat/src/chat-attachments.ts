import { inject, Injectable, OnDestroy } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AttachmentKind, AttachmentSignal, ChatApi, ChatMessage } from './chat-api.service';
import { newMessageId } from './chat-view';

const LIFETIME = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 50 * 1024 * 1024;
const MIME: Record<AttachmentKind, string[]> = {
  IMAGE: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'],
  VIDEO: ['video/mp4', 'video/webm', 'video/quicktime'],
};
type Cached = { key: string; file: Blob; expiresAt: number };
type Download = { peer: RTCPeerConnection; message: ChatMessage; fail(error: Error): void };

@Injectable()
export class ChatAttachments implements OnDestroy {
  private readonly api = inject(ChatApi);
  private database?: Promise<IDBDatabase>;
  private readonly downloads = new Map<string, Download>();
  private readonly uploads = new Map<string, () => void>();
  private ice?: Promise<RTCIceServer[]>;
  private userId = '';
  private sweep?: ReturnType<typeof setInterval>;

  start(userId: string): void {
    this.userId = userId;
    clearInterval(this.sweep);
    this.sweep = setInterval(() => this.prune(), 3600_000);
    this.prune();
  }

  private prune(): void {
    void this.access('readwrite', store => {
      const request = store.index('expiry').openCursor(IDBKeyRange.upperBound(Date.now()));
      request.onsuccess = () => {
        request.result?.delete();
        request.result?.continue();
      };
      return request;
    }).catch(() => undefined);
  }

  ngOnDestroy(): void {
    this.userId = '';
    clearInterval(this.sweep);
    for (const transfer of this.downloads.values()) transfer.fail(new Error('Download cancelled.'));
    for (const close of this.uploads.values()) close();
    void this.database?.then(db => db.close()).catch(() => undefined);
  }

  async send(conversationId: string, kind: AttachmentKind, file: File): Promise<ChatMessage> {
    if (!this.userId || !MIME[kind].includes(file.type) || !file.size || file.size > MAX_BYTES) {
      throw new Error('Choose a supported image or video up to 50 MB.');
    }
    const clientId = newMessageId();
    await this.save(this.key(this.userId, clientId), file, Date.now() + LIFETIME);
    return firstValueFrom(this.api.attach(conversationId, clientId, kind));
  }

  async local(message: ChatMessage): Promise<Blob | null> {
    return this.load(this.key(message.senderId, message.clientMessageId));
  }

  async download(message: ChatMessage): Promise<Blob> {
    const kind = message.attachmentKind;
    const userId = this.userId;
    if (!kind || !userId || this.downloads.size >= 2) throw new Error('Wait for the current download to finish.');
    const id = newMessageId();
    const peer = await this.createPeer();
    if (this.userId !== userId || this.downloads.size >= 2) {
      peer.close();
      throw new Error('Download cancelled.');
    }
    return new Promise((resolve, reject) => {
      const channel = peer.createDataChannel('attachment', { ordered: true });
      channel.binaryType = 'arraybuffer';
      const chunks: ArrayBuffer[] = [];
      let bytes = 0;
      let expected = 0;
      let mime = '';
      let complete = false;
      const timeout = setTimeout(() => fail(new Error('The download timed out. Try again when the sender is online.')), 120_000);
      const cleanup = () => {
        clearTimeout(timeout);
        this.downloads.delete(id);
        peer.close();
      };
      const fail = (error: Error) => {
        if (complete) return;
        complete = true;
        cleanup();
        reject(error);
      };
      this.downloads.set(id, { peer, message, fail });
      channel.onmessage = ({ data }) => {
        if (complete) return;
        if (typeof data === 'string' && !expected) {
          try {
            const metadata = JSON.parse(data);
            if (!Number.isSafeInteger(metadata.bytes) || metadata.bytes <= 0 || metadata.bytes > MAX_BYTES
                || !MIME[kind].includes(metadata.mime)) throw new Error();
            expected = metadata.bytes;
            mime = metadata.mime;
          } catch {
            fail(new Error('The sender provided an unsupported attachment.'));
          }
          return;
        }
        if (!(data instanceof ArrayBuffer) || !expected || bytes + data.byteLength > expected) {
          fail(new Error('The attachment transfer was invalid.'));
          return;
        }
        chunks.push(data);
        bytes += data.byteLength;
        if (bytes !== expected) return;
        complete = true;
        const file = new Blob(chunks, { type: mime });
        try { channel.send('received'); } catch { /* The complete file is already local. */ }
        clearTimeout(timeout);
        setTimeout(cleanup, 400);
        void this.save(this.key(message.senderId, message.clientMessageId), file,
          Date.parse(message.sentAt) + LIFETIME).then(() => resolve(file), reject);
      };
      channel.onclose = () => fail(new Error('The sending device disconnected.'));
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === 'failed') fail(new Error('Could not connect to the sender’s device.'));
      };
      void peer.createOffer()
        .then(offer => this.signal(peer, offer, message.conversationId, message.id, id, message.senderId))
        .catch(fail);
    });
  }

  async receive(event: AttachmentSignal): Promise<void> {
    if (event.description.type === 'answer') {
      const item = this.downloads.get(event.transferId);
      if (item?.message.id === event.messageId && item.message.senderId === event.senderId
          && item.peer.signalingState === 'have-local-offer') {
        await item.peer.setRemoteDescription(event.description);
      }
      return;
    }
    const owner = this.userId;
    if (!owner || this.uploads.has(event.transferId) || this.uploads.size >= 2) return;
    const file = await this.load(this.key(owner, event.clientMessageId));
    if (!file || this.userId !== owner) return;
    const peer = await this.createPeer();
    if (this.userId !== owner || this.uploads.has(event.transferId) || this.uploads.size >= 2) {
      peer.close();
      return;
    }
    const timeout = setTimeout(() => cleanup(), 120_000);
    const cleanup = () => {
      clearTimeout(timeout);
      this.uploads.delete(event.transferId);
      peer.close();
    };
    this.uploads.set(event.transferId, cleanup);
    peer.ondatachannel = ({ channel }) => {
      if (channel.label !== 'attachment') {
        channel.close();
        return;
      }
      peer.ondatachannel = null;
      channel.onclose = cleanup;
      channel.onmessage = ({ data }) => {
        if (data === 'received') cleanup();
      };
      channel.onopen = () => void this.upload(channel, file).catch(cleanup);
    };
    try {
      await peer.setRemoteDescription(event.description);
      await this.signal(peer, await peer.createAnswer(), event.conversationId, event.messageId, event.transferId, event.senderId);
    } catch {
      cleanup();
    }
  }

  private async upload(channel: RTCDataChannel, file: Blob): Promise<void> {
    channel.send(JSON.stringify({ mime: file.type, bytes: file.size }));
    for (let offset = 0; offset < file.size; offset += 16_384) {
      while (channel.readyState === 'open' && channel.bufferedAmount > 262_144) {
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      if (channel.readyState !== 'open') return;
      channel.send(await file.slice(offset, offset + 16_384).arrayBuffer());
    }
  }

  private async createPeer(): Promise<RTCPeerConnection> {
    this.ice ??= firstValueFrom(this.api.attachmentIce()).catch(error => {
      this.ice = undefined;
      throw error;
    });
    return new RTCPeerConnection({ iceServers: await this.ice });
  }

  private async signal(peer: RTCPeerConnection, description: RTCSessionDescriptionInit, conversationId: string,
    messageId: string, transferId: string, recipientId: string): Promise<void> {
    await peer.setLocalDescription(description);
    if (peer.iceGatheringState !== 'complete') {
      await new Promise<void>(resolve => {
        const finish = () => {
          clearTimeout(timeout);
          peer.removeEventListener('icegatheringstatechange', check);
          resolve();
        };
        const check = () => {
          if (peer.iceGatheringState === 'complete') finish();
        };
        const timeout = setTimeout(finish, 8000);
        peer.addEventListener('icegatheringstatechange', check);
        check();
      });
    }
    if (peer.localDescription && peer.signalingState !== 'closed') {
      await firstValueFrom(this.api.attachmentSignal(conversationId, messageId, transferId, recipientId, peer.localDescription));
    }
  }

  private key(sender: string, clientId: string): string {
    return [this.userId, sender, clientId].join(':');
  }

  private async load(key: string): Promise<Blob | null> {
    const cached = await this.access<Cached | undefined>('readonly', store => store.get(key));
    return cached && cached.expiresAt > Date.now() ? cached.file : null;
  }

  private save(key: string, file: Blob, expiresAt: number): Promise<IDBValidKey> {
    return this.access('readwrite', store => store.put({ key, file, expiresAt }));
  }

  private async access<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    this.database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('socialize-attachments', 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('files', { keyPath: 'key' });
        store.createIndex('expiry', 'expiresAt');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('Attachment storage is unavailable on this device.'));
    });
    const db = await this.database;
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('files', mode);
      const request = operation(transaction.objectStore('files'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(new Error('Could not save or read this attachment on your device.'));
    });
  }
}
