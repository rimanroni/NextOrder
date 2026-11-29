import { ORDER_POLL_INTERVAL_MS } from './foregroundOrders';

export function getSyncCapabilities() {
  return {
    foreground: true as const, background: false as const,
    detail: `Checks for new orders about ${ORDER_POLL_INTERVAL_MS / 1000} seconds after each completed check while visible and connected. Failed checks retry less often. Closed-app push requires separate setup.`,
  };
}
