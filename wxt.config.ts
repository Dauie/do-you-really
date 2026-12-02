import { defineConfig } from 'wxt';

// M0 scaffold. The manifest grows with each milestone. See PLAN.md.
export default defineConfig({
  modules: ['@wxt-dev/auto-icons'],
  autoIcons: {
    // One base icon. The module generates every size from it.
    baseIconPath: 'assets/icon.svg',
  },
  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      // Gecko-only settings stay out of Chrome and other builds.
      if (wxt.config.browser !== 'firefox' && wxt.config.browser !== 'firefox-android') {
        delete manifest.browser_specific_settings;
      }
    },
  },
  manifest: {
    name: 'Do You Really?',
    // M1: storage holds state, alarms end waits, notifications re-ask.
    permissions: ['storage', 'alarms', 'notifications'],
    description:
      'Wait before you buy. Earn trinkets for Bandit the raccoon when you decide you do not need a thing.',
    // Firefox rule (2025-11-03): new extensions must declare data collection.
    // This extension collects nothing.
    // TODO: replace the placeholder add-on ID before the first AMO submission.
    browser_specific_settings: {
      gecko: {
        id: 'do-you-really@example.com',
        data_collection_permissions: {
          required: ['none'],
        },
      },
    },
  },
});
