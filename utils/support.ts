import bandit from '../assets/icon.svg?url';
import { node } from './dom';

export function showSupport(mount: HTMLElement, compact = false): void {
  const cup = node('span', { class: 'donate-cup', 'aria-hidden': 'true' });
  const art = compact ? cup : node('span', { class: 'donate-art', 'aria-hidden': 'true' },
    node('img', { src: bandit + '#portrait', alt: '' }), cup);
  const link = node('a', {
    class: compact ? 'btn donate-link donate-compact' : 'btn donate-link',
    href: 'https://ko-fi.com/marchingbear',
    target: '_blank',
    rel: 'noopener noreferrer',
  }, art, compact ? 'Donate' : 'Donate with Ko-fi');
  if (compact) {
    link.setAttribute('aria-label', 'Donate with Ko-fi');
    link.title = 'Donate with Ko-fi';
  }
  mount.append(link);
  if (!compact) {
    const note = node('p', { id: 'donation-note' }, 'Optional. Donations do not change features or credits.');
    link.setAttribute('aria-describedby', note.id);
    mount.append(note);
  }
}
