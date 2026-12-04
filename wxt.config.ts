import { defineConfig } from 'wxt';
import { banks } from './utils/banks';

export default defineConfig({
  modules: ['@wxt-dev/auto-icons'],
  // Let extension pages import shared modules directly. qikfox rejects their preload hints.
  vite: () => ({ build: { modulePreload: false } }),
  autoIcons: {
    // One base icon. The module generates every size from it.
    baseIconPath: 'assets/icon.svg',
  },
  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.mode === 'production') {
        // Packaged pages need local art and styles, but no network connections.
        manifest.content_security_policy = {
          extension_pages: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
        };
      }
      const bankExclusions = banks.map(({ host }) => `*://*.${host.replace(/^www\./, '')}/*`);
      for (const script of manifest.content_scripts ?? []) {
        script.exclude_matches = [...(script.exclude_matches ?? []), ...bankExclusions];
      }
      // Gecko-only settings stay out of Chrome and other builds.
      if (wxt.config.browser !== 'firefox' && wxt.config.browser !== 'firefox-android') {
        delete manifest.browser_specific_settings;
      }
    },
  },
  zip: {
    // Include only release sources in the archive for AMO reviewers.
    includeSources: [
      'assets/**', 'entrypoints/**', 'fixtures/**', 'utils/**',
      'LICENSE', 'README.md', 'PRIVACY.md', 'package.json', 'package-lock.json', 'tsconfig.json', 'wxt.config.ts',
    ],
  },
  manifest: {
    name: 'Do You Really?',
    homepage_url: 'https://github.com/Dauie/do-you-really',
    // Storage holds state. Alarms and notifications remind the user.
    permissions: ['storage', 'alarms', 'notifications'],
    description:
      'Wait before you buy. Earn trinkets for Bandit the raccoon when you decide you do not need a thing.',
    // Keep the Firefox ID after the first AMO submission.
    browser_specific_settings: {
      gecko: {
        id: 'do-you-really@dauie.github.io',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
      gecko_android: { strict_min_version: '142.0' },
    },
  },
});
