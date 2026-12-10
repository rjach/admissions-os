import { NextResponse, type NextRequest } from 'next/server';
import { websiteEnv } from '@/config/env';
import { NONCE_HEADER } from '@/lib/nonce-header';

const NONCE_BYTES = 16;

/**
 * The Content-Security-Policy for a page. Scripts and styles run only with this request's
 * nonce; there is no 'unsafe-inline'. Next.js reads the nonce from the request header and puts
 * it on its own scripts. Development needs 'unsafe-eval' for React's error overlay only.
 *
 * @param nonce - fresh for every request
 * @returns the header value
 */
export function contentSecurityPolicy(
  nonce: string,
  options: { isDevelopment: boolean; isHttps: boolean },
): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${options.isDevelopment ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    ...(options.isHttps ? ['upgrade-insecure-requests'] : []),
  ];
  return directives.join('; ');
}

function freshNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  return btoa(String.fromCharCode(...bytes));
}

export function proxy(request: NextRequest) {
  const env = websiteEnv();
  const nonce = freshNonce();
  const policy = contentSecurityPolicy(nonce, {
    isDevelopment: env.isDevelopment,
    isHttps: env.siteUrl.startsWith('https://'),
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Content-Security-Policy', policy);
  // The layout writes one script of its own (the saved theme) and needs the nonce to mark it.
  requestHeaders.set(NONCE_HEADER, nonce);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only. API routes, Open Graph images and static files set their own headers.
      source: '/((?!api/|og/|_next/static|_next/image|icon.svg|robots.txt|sitemap.xml).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
