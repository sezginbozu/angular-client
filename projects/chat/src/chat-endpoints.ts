import { Capacitor } from '@capacitor/core';

const renderOrigin = 'https://soci-all-ize-web-7c15.onrender.com';

export function nativeChatOrigin(): string {
  return Capacitor.isNativePlatform() ? renderOrigin : '';
}

export function chatSocketUrl(path: string): URL {
  const url = new URL(path, nativeChatOrigin() || location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url;
}
