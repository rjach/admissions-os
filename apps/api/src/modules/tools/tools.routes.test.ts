import type { ToolReference } from '@aos/shared';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import { actorAs, call, describeRouteContracts, fakeWithMember } from '../../test/route-contract';
import { toolRoutes } from './tools.routes';

const packs = await loadPackLibrary(
  fileURLToPath(new URL('../../../../../packs', import.meta.url)),
);
const routesOn = (day: string) =>
  toolRoutes({ packs, clock: () => new Date(`${day}T10:00:00.000Z`) });
const routes = routesOn('2026-12-07');

describeRouteContracts(routes, [
  { name: 'GET /tools/reference', method: 'GET', url: '/tools/reference', action: 'tool.read' },
]);

async function read(day = '2026-12-07') {
  const response = await call(routesOn(day), fakeWithMember(), actorAs('front_desk'), {
    method: 'GET',
    url: '/tools/reference',
  });
  return response.json<ToolReference>();
}

describe('GET /tools/reference', () => {
  it('lists the documents to bring for an NOC, not the NOC itself', async () => {
    const { noc } = await read();
    const types = noc.documents.map((item) => item.documentType);
    expect(types).toEqual([
      'np.citizenship',
      'np.see',
      'np.plus2',
      'np.bachelor',
      'np.equivalence',
    ]);
    expect(noc.documents[0]?.onlyWhen).toBeNull();
    expect(noc.documents[3]?.onlyWhen).toEqual(expect.any(String));
  });

  it('gives each fee the sources it came from', async () => {
    const { noc, visaCharge } = await read();
    expect(noc.fee).toMatchObject({ currency: 'NPR' });
    expect(visaCharge.fee).toMatchObject({ currency: 'AUD' });
    expect(noc.sources.length).toBeGreaterThan(0);
    expect(visaCharge.sources.length).toBeGreaterThan(0);
  });

  it('keeps maintainers’ notes, with their unconfirmed amounts, off the screen', async () => {
    const { noc, visaCharge } = await read();
    expect(noc.fee).not.toHaveProperty('note');
    expect(visaCharge.fee).not.toHaveProperty('note');
    expect(JSON.stringify(visaCharge)).not.toContain('[L]');
  });

  it('says when a pack is past its review date', async () => {
    expect((await read('2026-12-07')).visaCharge.pack.reviewOverdue).toBe(false);
    expect((await read('2028-01-01')).visaCharge.pack.reviewOverdue).toBe(true);
  });
});
