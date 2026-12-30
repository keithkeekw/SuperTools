import type { ShortcutBinding } from '@supertools/shared';

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const uaData = (
    navigator as Navigator & {
      userAgentData?: { platform?: string };
    }
  ).userAgentData;
  const platform = `${uaData?.platform ?? navigator.platform ?? ''} ${navigator.userAgent ?? ''}`;
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function matchesShortcutBinding(
  event: KeyboardEvent,
  binding: ShortcutBinding,
): boolean {
  const mac = isMacPlatform();
  const primaryPressed = mac ? event.metaKey : event.ctrlKey;
  const otherPrimaryPressed = mac ? event.ctrlKey : event.metaKey;
  return (
    primaryPressed === binding.primary &&
    !otherPrimaryPressed &&
    event.shiftKey === binding.shift &&
    event.altKey === binding.alt &&
    event.key.toLowerCase() === binding.key
  );
}

export function normalizeShortcutKey(raw: string): string | null {
  const key = raw.trim().toLowerCase();
  if (/^f([1-9]|1[0-2])$/.test(key)) {
    return key;
  }
  if (Array.from(key).length === 1 && !/\s/.test(key)) {
    return key;
  }
  return null;
}

export function bindingParts(binding: ShortcutBinding): string[] {
  const mac = isMacPlatform();
  const parts: string[] = [];
  if (binding.primary) {
    parts.push(mac ? '⌘' : 'Ctrl');
  }
  if (binding.shift) {
    parts.push(mac ? '⇧' : 'Shift');
  }
  if (binding.alt) {
    parts.push(mac ? '⌥' : 'Alt');
  }
  if (/^f\d+$/.test(binding.key)) {
    parts.push(binding.key.toUpperCase());
  } else {
    const upper = binding.key.toUpperCase();
    parts.push(Array.from(upper).length === 1 ? upper : binding.key);
  }
  return parts;
}

export function bindingLabel(binding: ShortcutBinding): string {
  return bindingParts(binding).join(isMacPlatform() ? '' : '+');
}

export function bindingsEqual(
  left: ShortcutBinding,
  right: ShortcutBinding,
): boolean {
  return (
    left.primary === right.primary &&
    left.shift === right.shift &&
    left.alt === right.alt &&
    left.key === right.key
  );
}
