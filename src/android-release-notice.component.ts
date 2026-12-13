import { NgIf } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';

const repository = 'sezginbozu/angular-client';
const apkName = 'Soci-all-ize.apk';

interface GitHubRelease {
  tag_name: string;
  assets: Array<{ name: string; state: string; size: number }>;
}

@Component({
  selector: 'app-android-release-notice',
  imports: [NgIf],
  template: `
    <aside *ngIf="downloadUrl() as url" class="release-notice" aria-label="Android app update">
      <p role="status">Do u want to download new version of sociallize app on your phone?</p>
      <div class="actions">
        <a [href]="url" target="_blank" rel="noopener" (click)="openDownload($event, url)">Download APK</a>
        <button type="button" (click)="downloadUrl.set(null)">Later</button>
      </div>
    </aside>
  `,
  styles: [`
    .release-notice {
      position: fixed;
      z-index: 900;
      right: 1rem;
      bottom: max(1rem, env(safe-area-inset-bottom));
      width: min(26rem, calc(100% - 2rem));
      padding: 1rem;
      border: 1px solid #c7d2fe;
      border-radius: 0.8rem;
      background: #fff;
      color: #1e1b4b;
      box-shadow: 0 0.5rem 1.5rem #1e1b4b29;
    }
    p { margin: 0 0 0.75rem; }
    .actions { display: flex; gap: 0.75rem; align-items: center; }
    a, button { padding: 0.5rem 0.75rem; font: inherit; border-radius: 0.45rem; }
    a { background: #4338ca; color: #fff; text-decoration: none; }
    button { background: #fff; color: #312e81; border: 1px solid #a5b4fc; cursor: pointer; }
  `],
})
export class AndroidReleaseNoticeComponent implements OnInit {
  protected readonly downloadUrl = signal<string | null>(null);
  private readonly nativeAndroid = Capacitor.getPlatform() === 'android';

  async ngOnInit(): Promise<void> {
    if (Capacitor.getPlatform() === 'ios' || /iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      return;
    }
    try {
      const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return;
      const latest: GitHubRelease = await response.json();
      if (!latest.tag_name || !latest.assets.some(asset =>
        asset.name === apkName && asset.state === 'uploaded' && asset.size > 0,
      )) return;
      if (this.nativeAndroid) {
        const { App } = await import('@capacitor/app');
        const installed = await App.getInfo();
        if (installed.version === latest.tag_name) return;
      }
      this.downloadUrl.set(`https://github.com/${repository}/releases/download/${encodeURIComponent(latest.tag_name)}/${apkName}`);
    } catch {
      // Release lookup is optional. Keep chat available if GitHub can't be reached.
    }
  }

  protected async openDownload(event: MouseEvent, url: string): Promise<void> {
    if (!this.nativeAndroid) return;
    event.preventDefault();
    const { Browser } = await import('@capacitor/browser');
    await Browser.open({ url });
  }
}
