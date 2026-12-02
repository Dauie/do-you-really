// Messages from content scripts to the background.
// The background owns alarms, the badge, and notifications.
export type BackgroundMessage =
  | { type: 'gate:waitStarted'; host: string; endsAt: number }
  | { type: 'gate:waitCleared'; host: string };
