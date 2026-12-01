import { countViewsByClass } from '../overview';

function view(id: string, entityNames: string[]) {
  return {
    id,
    name: id,
    code: id,
    entityNames,
    createdAt: '',
    updatedAt: '',
  };
}

describe('countViewsByClass', () => {
  it('counts how many views include each entity', () => {
    const counts = countViewsByClass([
      view('p1', ['N1', 'N2', 'N3']),
      view('p2', ['N2', 'N4']),
    ]);

    expect(counts.get('N1')).toBe(1);
    expect(counts.get('N2')).toBe(2);
    expect(counts.get('N4')).toBe(1);
    expect(counts.get('N5')).toBeUndefined();
  });

  it('ignores duplicate names inside a single view', () => {
    const counts = countViewsByClass([view('p1', ['N1', 'N1'])]);

    expect(counts.get('N1')).toBe(1);
  });
});
