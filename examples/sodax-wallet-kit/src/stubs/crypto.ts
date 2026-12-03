// A browser stand-in for the parts of Node's `crypto` some of Sodax's chain libraries import.
export const webcrypto = globalThis.crypto;
export const randomBytes = (n: number): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(n));
export default { webcrypto, randomBytes };
