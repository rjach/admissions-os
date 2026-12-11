import type { SignInNotice } from '@/screens/sign-in';

/** The sign-in pages take only two flags in their address, never anything personal. */
export function validateSignInSearch(search: Record<string, unknown>): SignInNotice {
  return {
    ...(search.ended === true ? { ended: true } : {}),
    ...(search.signedOut === true ? { signedOut: true } : {}),
  };
}
