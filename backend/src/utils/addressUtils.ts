// Base58 alphabet (no 0, O, I, l), 32 to 44 chars. Checked at the boundary before any API call.
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const isSolanaAddress = (s: unknown): s is string => typeof s === 'string' && BASE58.test(s);
