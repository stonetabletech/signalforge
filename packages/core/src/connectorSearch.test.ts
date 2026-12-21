import { describe, expect, it } from 'vitest';
import { CONNECTOR_FAMILIES, canonicalConnectorText, familyConnector, familyOfConnector, getConnector, searchConnectorFamilies, shortConnectorName } from './index';

const top = (q: string, category?: Parameters<typeof searchConnectorFamilies>[1] extends infer O ? O extends { category?: infer C } ? C : never : never) =>
  searchConnectorFamilies(q, { category }).slice(0, 3).map((r) => r.family.id);

describe('connector families', () => {
  it('every family variant points at a real catalogue connector', () => {
    for (const f of CONNECTOR_FAMILIES) for (const v of f.variants) expect(getConnector(v.connector), `${f.id} -> ${v.connector}`).toBeTruthy();
  });
  it('family ids are unique', () => {
    expect(new Set(CONNECTOR_FAMILIES.map((f) => f.id)).size).toBe(CONNECTOR_FAMILIES.length);
  });
  it('maps connectors back to their family and gender', () => {
    expect(familyOfConnector('xlr3-f')?.family.id).toBe('xlr3');
    expect(familyOfConnector('xlr3-f')?.variant.gender).toBe('female');
    expect(familyConnector('xlr3', 'male')).toBe('xlr3-m');
    expect(familyConnector('iec-c13-c14', 'female')).toBe('iec-c13');
    expect(shortConnectorName('xlr3-m')).toBe('XLR male');
    expect(shortConnectorName('iec-c13')).toBe('IEC C13');
  });
});

describe('connector search', () => {
  it('lists everything in a category for an empty query, most common first', () => {
    const audio = searchConnectorFamilies('', { category: 'audio' });
    expect(audio.length).toBeGreaterThan(15);
    expect(audio.every((r) => r.family.category === 'audio')).toBe(true);
    expect(audio[0].family.commonness).toBe(1);
  });
  it('live-filters on partial words', () => {
    expect(top('XL', 'audio')[0]).toBe('xlr3');
    expect(top('hd')).toContain('hdmi-a');
    expect(top('spea')[0]).toBe('speakon');
  });
  it('understands every way of writing a quarter-inch jack', () => {
    for (const q of ['quarter inch', 'quarter-inch', '1/4-inch', '1/4 inch', '1/4"', '1/4”', 'quarter"', '1/4inch', '6.35mm', '6.35-mm', '6.5mm', '6.4mm', '6.3mm', '6,35 mm', '6.35']) {
      const ids = top(q);
      expect(ids[0], q).toMatch(/^jack-6\.35-/);
    }
  });
  it('understands mini-jack sizes', () => {
    for (const q of ['1/8"', 'eighth inch', '3.5mm', '3.5 mm', '3.6mm', 'aux']) expect(top(q)[0], q).toMatch(/^jack-3\.5-/);
    expect(top('3.5 x 1.35')[0]).toBe('dc-3.5x1.35');
  });
  it('forgives small typos', () => {
    expect(top('hdim')).toContain('hdmi-a');
    expect(top('xrl')).toContain('xlr3');
    expect(top('speakon')[0]).toBe('speakon');
    expect(top('etheret')).toContain('rj45');
  });
  it('ignores gender and filler words', () => {
    expect(top('female xlr cable')[0]).toBe('xlr3');
    expect(top('kettle plug')[0]).toBe('iec-c13-c14');
  });
  it('normalises text', () => {
    expect(canonicalConnectorText('Quarter-inch TRS')).toContain('6.35mm');
    expect(canonicalConnectorText('DC 5.5 x 2.1 mm')).toContain('5.5 x 2.1mm');
  });
});
