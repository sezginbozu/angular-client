import { getAlpha2Codes } from 'i18n-iso-countries';

const languageCodes = 'af am ar az be bg bn bs ca cs cy da de el en es et eu fa fi fil fr ga gl gu he hi hr hu hy id is it ja ka kk km kn ko ky lo lt lv mk ml mn mr ms mt my ne nl no pa pl ps pt ro ru si sk sl sq sr sv sw ta te th tr uk ur uz vi zh zu'.split(' ');

function options(codes: string[], type: 'language' | 'region') {
  const names = new Intl.DisplayNames(navigator.languages, { type });
  return codes.map(code => ({ code, name: names.of(code) ?? code }))
    .sort((first, second) => first.name.localeCompare(second.name));
}

export class TranslationPreferences {
  readonly countries = options(Object.keys(getAlpha2Codes()), 'region');
  readonly languages = options(languageCodes, 'language');
  language = navigator.language.split('-')[0];
  country = new Intl.Locale(navigator.language).maximize().region ?? '';
  enabled = false;

  locale(): string {
    return this.enabled ? [this.language, this.country].filter(Boolean).join('-') : '';
  }

  load(userId: string): void {
    try {
      const saved = JSON.parse(localStorage.getItem('socialize-translation:' + userId) ?? 'null');
      if (!saved) return;
      if (this.languages.some(option => option.code === saved.language)) this.language = saved.language;
      if (this.countries.some(option => option.code === saved.country)) this.country = saved.country;
      this.enabled = saved.enabled === true;
    } catch {
      // Local storage may be unavailable in private sessions.
    }
  }

  save(userId: string): void {
    try {
      localStorage.setItem('socialize-translation:' + userId, JSON.stringify({
        language: this.language, country: this.country, enabled: this.enabled,
      }));
    } catch {
      // The preference still applies for this session.
    }
  }
}
