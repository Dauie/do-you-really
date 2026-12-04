import bandit from '../assets/icon.svg?url';
import { node } from './dom';
import { msg } from './i18n';

export function showSupport(mount: HTMLElement, compact = false): void {
  const compactLabel = msg('ui.support.donateKofi');
  const label = compact ? msg('ui.support.donate') : compactLabel;
  const cup = node('span', { class: 'donate-cup', 'aria-hidden': 'true' });
  const art = compact ? cup : node('span', { class: 'donate-art', 'aria-hidden': 'true' },
    node('img', { src: bandit + '#portrait', alt: '' }), cup);
  const link = node('a', {
    class: compact ? 'btn donate-link donate-compact' : 'btn donate-link',
    href: 'https://ko-fi.com/marchingbear',
    target: '_blank',
    rel: 'noopener noreferrer',
  }, art, label);
  if (compact) {
    link.setAttribute('aria-label', compactLabel);
    link.title = compactLabel;
  }
  mount.append(link);
  if (!compact) {
    const note = node('p', { id: 'donation-note' }, msg('ui.support.donationNote'));
    link.setAttribute('aria-describedby', note.id);
    mount.append(note);
  }
}
