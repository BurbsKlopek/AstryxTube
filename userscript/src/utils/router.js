// Lightweight command router handle (avoids circular imports between UI builders and action handlers).

let cachedHost = null;

export function findRouterHost() {
  if (cachedHost?.instance?.resolveCommand) return cachedHost;
  if (!window._yttv) return null;
  for (const key in window._yttv) {
    if (window._yttv[key]?.instance?.resolveCommand) {
      cachedHost = window._yttv[key];
      return cachedHost;
    }
  }
  return null;
}

export default function resolveCommand(cmd, ctx) {
  const host = findRouterHost();
  if (host) {
    return host.instance.resolveCommand(cmd, ctx);
  }
}
