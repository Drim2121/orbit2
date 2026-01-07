import { backend as mockBackend, startMockBackend, MOCK_TRACKS, ACHIEVEMENTS } from './mockBackend';
import type { OfferHistoryEntry, ShopOffer } from './mockBackend';
import { realtimeBackend } from './realtimeBackend';

const isMock = import.meta.env.VITE_BACKEND_MODE === 'mock';

if (isMock) {
  startMockBackend();
}

export const backend = isMock ? mockBackend : realtimeBackend;

// значения (runtime)
export { MOCK_TRACKS, ACHIEVEMENTS };

// типы (только type export)
export type { ShopOffer, OfferHistoryEntry };
