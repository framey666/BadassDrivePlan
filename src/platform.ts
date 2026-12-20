export type Platform = 'ios' | 'android' | 'other';

export function detectPlatform(ua: string, maxTouchPoints = 0): Platform {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  // iPadOS 13+ reports as Macintosh; touch points distinguish it from a Mac.
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

/**
 * Install guidance. On iOS this is a data-safety issue, not a nicety:
 * Safari may evict storage for non-installed sites after ~7 days unused.
 */
export function installHint(platform: Platform, standalone: boolean): string | null {
  if (standalone) return null;
  switch (platform) {
    case 'ios':
      return 'Install required: tap Share, then "Add to Home Screen". Without this, iPhone may delete your data after a week unused.';
    case 'android':
      return 'Install recommended: open the browser menu and tap "Install app" or "Add to Home screen".';
    default:
      return null;
  }
}
