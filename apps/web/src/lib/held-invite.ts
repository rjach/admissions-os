/*
  An invite token waiting while its owner signs in. A person who already has
  an account must sign in, with two-factor, before accepting, and the token
  must survive those screens without being written to the address bar or to
  browser storage. A module variable lives exactly as long as this tab's
  JavaScript does, which is what that needs: a reload forgets it, and the
  person opens their invite link again.
*/

let heldInviteToken: string | null = null;

/** Keeps the token in memory until the person has signed in. */
export function holdInviteToken(token: string): void {
  heldInviteToken = token;
}

export function hasHeldInviteToken(): boolean {
  return heldInviteToken !== null;
}

/** @returns the held token, without forgetting it */
export function peekHeldInviteToken(): string | null {
  return heldInviteToken;
}

/** Forgets the token once it has been used or refused. */
export function forgetHeldInviteToken(): void {
  heldInviteToken = null;
}

/** Where a person goes once fully signed in: back to their invite if one is waiting. */
export function pathAfterSignIn(): '/' | '/accept-invite' {
  return hasHeldInviteToken() ? '/accept-invite' : '/';
}
