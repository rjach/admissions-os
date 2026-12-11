/**
 * The request header that carries this request's Content-Security-Policy nonce from
 * src/proxy.ts to the layout, which needs it for the one script it writes itself.
 */
export const NONCE_HEADER = 'x-nonce';
