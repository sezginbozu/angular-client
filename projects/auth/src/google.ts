import { Capacitor, registerPlugin } from '@capacitor/core';

export const android = Capacitor.getPlatform() === 'android';
export const nativeGoogle = registerPlugin<{
  signIn(options: {clientId: string; nonce: string}): Promise<{credential: string}>;
}>('GoogleLogin');

interface GoogleIdentity {
  initialize(config: {
    client_id: string;
    nonce: string;
    callback: (result: {credential: string}) => void;
  }): void;
  renderButton(element: HTMLElement, options: Record<string, string>): void;
}

let loading: Promise<GoogleIdentity> | undefined;

export function loadGoogle(): Promise<GoogleIdentity> {
  return loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      const google = (window as Window & {google?: {accounts: {id: GoogleIdentity}}}).google;
      if (google?.accounts?.id) resolve(google.accounts.id);
      else reject();
    };
    script.onerror = reject;
    document.head.appendChild(script);
  });
}
