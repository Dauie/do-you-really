const SPLASH_MS = 450;

export async function revealPage(ready: Promise<unknown>, appearanceReady: Promise<void>): Promise<void> {
  const splash = document.getElementById('page-splash')!;
  const content = document.querySelector<HTMLElement>('body > .wrap')!;
  const url = new URL(location.href);
  const switching = url.searchParams.has('switch');
  if (switching) {
    url.searchParams.delete('switch');
    history.replaceState(history.state, '', url);
  }
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const themed = appearanceReady.catch(() => {});
  const hold = switching || navigation?.type === 'back_forward' ? themed : themed.then(() => showSplash(splash));
  await Promise.allSettled([hold, ready]);
  if (!splash.hidden) {
    splash.setAttribute('data-fading', '');
    await Promise.allSettled(splash.getAnimations().map(animation => animation.finished));
    splash.hidden = true;
    splash.removeAttribute('data-fading');
  }
  content.inert = false;
}

async function showSplash(splash: HTMLElement): Promise<void> {
  splash.hidden = false;
  await splash.querySelector('img')!.decode().catch(() => {});
  await new Promise<void>(resolve => {
    let visibleSince: number | undefined;
    const reset = () => { visibleSince = undefined; };
    const frame = (time: number) => {
      if (!document.hidden) {
        visibleSince ??= time;
        if (time - visibleSince >= SPLASH_MS) {
          document.removeEventListener('visibilitychange', reset);
          resolve();
          return;
        }
      }
      requestAnimationFrame(frame);
    };
    document.addEventListener('visibilitychange', reset);
    requestAnimationFrame(frame);
  });
}
