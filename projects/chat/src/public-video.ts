export interface PublicVideo {
  title: string;
  canonical: string;
  embed: string;
}

export function publicVideo(text: string): PublicVideo | null {
  try {
    const url = new URL(text.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const host = url.hostname.replace(/^(www\.|m\.)/, '');
    if (host === 'youtube.com' || host === 'youtu.be') {
      const id = host === 'youtu.be' ? url.pathname.slice(1)
        : url.pathname === '/watch' ? url.searchParams.get('v') : /^\/shorts\/([\w-]+)\/?$/.exec(url.pathname)?.[1];
      if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
      return { title: 'YouTube video', canonical: 'https://www.youtube.com/watch?v=' + id,
        embed: 'https://www.youtube-nocookie.com/embed/' + id };
    }
    if (host === 'instagram.com') {
      const item = /^\/(reel|p)\/([A-Za-z0-9_-]{1,32})\/?$/.exec(url.pathname);
      if (!item) return null;
      const canonical = 'https://www.instagram.com/' + item[1] + '/' + item[2] + '/';
      return { title: 'Instagram post', canonical, embed: canonical + 'embed/' };
    }
  } catch {
    // Ordinary chat text does not parse as a URL.
  }
  return null;
}

export function sharedPublicVideo(text: string): PublicVideo | null {
  for (const link of text.match(/https:\/\/[^\s<>]+/g) ?? []) {
    const video = publicVideo(link);
    if (video) return video;
  }
  return null;
}
