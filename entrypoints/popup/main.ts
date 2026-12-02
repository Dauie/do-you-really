import { browser } from 'wxt/browser';
import './style.css';

// M2 wires the stat tiles to the ledger. M3 opens the den.
document.getElementById('open-settings')?.addEventListener('click', () => {
  void browser.runtime.openOptionsPage().catch(() => {});
  window.close();
});
