import { fakeApi, ok } from './fake-api';
import { syntheticMe } from './synthetic/portal';

type Routes = Parameters<typeof fakeApi>[0];

/** A fake API with a signed-in student who has given consent, plus the given answers. */
export function signedIn(routes: Routes = {}) {
  return fakeApi({ 'GET /portal/me': ok(syntheticMe), ...routes });
}
