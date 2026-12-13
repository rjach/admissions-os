import { describe, expect, it, vi } from 'vitest';
import { captureLogs } from '../test/log-capture';
import {
  createPostHogProductAnalytics,
  productEventFor,
  productJobEventFor,
} from './product-analytics';

describe('product analytics', () => {
  it('allows only selected audited workflows', () => {
    expect(productEventFor('student.create', 'org', 'request')?.action).toBe('student.create');
    expect(productEventFor('consent.give', 'org', 'request')?.action).toBe('consent.give');
    expect(productEventFor('student.search', 'org', 'request')).toBeNull();
    expect(productEventFor('student.reveal_passport', 'org', 'request')).toBeNull();
    expect(productJobEventFor('document.check', 'org', 'job')?.action).toBe('document.check');
    expect(productJobEventFor('compliance.daily', 'org', 'job')).toBeNull();
  });

  it('sends an allowlisted payload with a stable event ID and no source identifiers', async () => {
    const sent: string[] = [];
    const fetchImpl: typeof fetch = vi.fn(
      (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
        if (typeof init?.body !== 'string') throw new Error('Expected a JSON body');
        sent.push(init.body);
        return Promise.resolve(new Response('{}', { status: 200 }));
      },
    );
    const capture = createPostHogProductAnalytics({
      apiKey: 'phc_synthetic',
      host: 'https://eu.i.posthog.com',
      fetch: fetchImpl,
      logger: captureLogs('trace').logger,
    });
    const event = productEventFor('student.create', 'org-secret-id', 'request-id');
    if (!event) throw new Error('Expected a selected event');
    capture(event);
    capture(event);
    await Promise.resolve();
    expect(sent).toHaveLength(2);
    const first = sent.at(0);
    const second = sent.at(1);
    if (!first || !second) throw new Error('Expected two captured events');
    expect((JSON.parse(first) as { uuid: string }).uuid).toBe(
      (JSON.parse(second) as { uuid: string }).uuid,
    );
    expect(first).toContain('student_created');
    expect(first).not.toContain('org-secret-id');
    expect(first).not.toContain('request-id');
    expect(Object.keys(JSON.parse(first) as object).sort()).toEqual([
      'api_key',
      'distinct_id',
      'event',
      'properties',
      'timestamp',
      'uuid',
    ]);
  });
});
