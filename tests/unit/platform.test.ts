import { describe, expect, it } from 'vitest';
import { detectPlatform, installHint } from '../../src/platform';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15';
const IPAD_DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131 Mobile';

describe('detectPlatform', () => {
  it('detects iPhone', () => expect(detectPlatform(IPHONE)).toBe('ios'));
  it('detects iPadOS posing as Mac', () => expect(detectPlatform(IPAD_DESKTOP_UA, 5)).toBe('ios'));
  it('treats a real Mac as other', () => expect(detectPlatform(IPAD_DESKTOP_UA, 0)).toBe('other'));
  it('detects Android', () => expect(detectPlatform(ANDROID)).toBe('android'));
});

describe('installHint', () => {
  it('is silent when installed', () => expect(installHint('ios', true)).toBeNull());
  it('warns iOS about data loss', () => expect(installHint('ios', false)).toMatch(/delete your data/));
  it('recommends install on Android', () => expect(installHint('android', false)).toMatch(/Install/));
  it('is silent on desktop', () => expect(installHint('other', false)).toBeNull());
});
