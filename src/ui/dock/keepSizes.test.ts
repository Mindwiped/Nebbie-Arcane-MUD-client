import { describe, expect, it } from 'vitest';
import { groupSizes, keepSizes, type Grid, type GridNode } from './keepSizes';

const leaf = (id: string, size: number): GridNode => ({
  type: 'leaf',
  size,
  data: { id: `g-${id}`, views: [id] },
});
const branch = (size: number, ...data: GridNode[]): GridNode => ({ type: 'branch', size, data });
const grid = (...data: GridNode[]): Grid => ({
  root: branch(800, ...data),
  width: 1500,
  height: 800,
  orientation: 'HORIZONTAL',
});
const wanted = { width: 420, height: 170 };
const column = (size: number) => branch(size, leaf('effetti', 390), leaf('messaggi', 410));

describe('dimensioni dei pannelli', () => {
  const start = grid(leaf('output', 1200), column(300));

  it('legge larghezza e altezza di ogni gruppo', () => {
    const s = groupSizes(start);
    expect(s.get('g-output')).toEqual({ width: 1200, height: 800 });
    expect(s.get('g-messaggi')).toEqual({ width: 300, height: 410 });
  });

  it("aprire toglie spazio solo all'Output, chiudere glielo ridà", () => {
    // dockview ha diviso in tre parti uguali
    const opened = grid(leaf('output', 500), leaf('mappa', 500), column(500));
    const a = keepSizes(groupSizes(start), opened, 'output', wanted);
    expect(a.get('g-output')?.width).toBe(780);
    expect(a.get('g-mappa')?.width).toBe(420);
    expect(a.get('g-effetti')).toEqual({ width: 300, height: 390 });

    const closed = grid(leaf('output', 750), column(750));
    expect(keepSizes(a, closed, 'output', wanted)).toEqual(groupSizes(start));
  });

  it('tiene le misure cambiate a mano mentre il pannello era aperto', () => {
    const open = grid(leaf('output', 700), leaf('mappa', 400), column(400));
    const closed = grid(leaf('output', 750), column(750));
    const r = keepSizes(groupSizes(open), closed, 'output', wanted);
    expect(r.get('g-output')?.width).toBe(1100);
    expect(r.get('g-effetti')?.width).toBe(400);
  });

  it("un pannello nuovo non prende più di metà dell'Output", () => {
    const before = grid(leaf('output', 400), column(1100));
    const after = grid(leaf('output', 500), leaf('mappa', 500), column(500));
    const r = keepSizes(groupSizes(before), after, 'output', wanted);
    expect(r.get('g-output')?.width).toBe(200);
    expect(r.get('g-mappa')?.width).toBe(200);
  });

  it('in una colonna senza Output lo spazio si divide in proporzione', () => {
    const before = grid(
      leaf('output', 1200),
      branch(300, leaf('mappa', 400), leaf('effetti', 100), leaf('stanza', 300)),
    );
    const after = grid(leaf('output', 1200), branch(300, leaf('mappa', 400), leaf('effetti', 400)));
    const r = keepSizes(groupSizes(before), after, 'output', wanted);
    expect(r.get('g-output')?.width).toBe(1200);
    expect(r.get('g-mappa')?.height).toBe(640);
    expect(r.get('g-effetti')?.height).toBe(160);
  });
});
