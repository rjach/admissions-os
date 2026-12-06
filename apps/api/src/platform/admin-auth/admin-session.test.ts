import { describe, expect, it } from 'vitest';
import { adminCookieName, usesSecureAdminCookies } from './admin-session';

describe('the admin cookie name', () => {
  it('is __Host- prefixed in production, even over http', () => {
    const secure = usesSecureAdminCookies({
      NODE_ENV: 'production',
      ADMIN_ORIGIN: 'http://localhost:8081',
    });
    expect(adminCookieName(secure)).toBe('__Host-aos_admin_session');
  });

  it('is __Host- prefixed wherever the admin portal is served over https', () => {
    const secure = usesSecureAdminCookies({
      NODE_ENV: 'development',
      ADMIN_ORIGIN: 'https://admin.synthetic.invalid',
    });
    expect(adminCookieName(secure)).toBe('__Host-aos_admin_session');
  });

  it('is plain over local http, where browsers refuse the prefix', () => {
    const secure = usesSecureAdminCookies({
      NODE_ENV: 'development',
      ADMIN_ORIGIN: 'http://localhost:8081',
    });
    expect(adminCookieName(secure)).toBe('aos_admin_session');
  });
});
