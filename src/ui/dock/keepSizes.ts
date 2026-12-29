import type { DockviewApi } from 'dockview';

/**
 * Dimensioni dei pannelli quando se ne apre o chiude uno (richiesta del 2026-12-29). Dockview
 * ridistribuisce lo spazio in parti uguali, buttando via le misure scelte a mano; qui invece
 * lo spazio di un pannello nuovo lo cede l'Output, e quando si chiude torna all'Output. Gli
 * altri pannelli restano come sono.
 */

/** Nodo della griglia come lo salva `DockviewApi.toJSON()`. */
export interface GridNode {
  type: 'leaf' | 'branch';
  size?: number;
  data: GridNode[] | { id: string; views: string[] };
}

export interface Grid {
  root: GridNode;
  width: number;
  height: number;
  orientation: string;
}

export interface Size {
  width: number;
  height: number;
}

type Axis = 'width' | 'height';
const other = (a: Axis): Axis => (a === 'width' ? 'height' : 'width');
const rootAxis = (g: Grid): Axis => (g.orientation === 'HORIZONTAL' ? 'width' : 'height');

const leaf = (n: GridNode) =>
  Array.isArray(n.data) ? undefined : (n.data as { id: string; views: string[] });
const children = (n: GridNode) => (Array.isArray(n.data) ? n.data : []);

/** Dimensioni di ogni gruppo (id → larghezza e altezza). */
export function groupSizes(grid: Grid): Map<string, Size> {
  const out = new Map<string, Size>();
  const walk = (n: GridNode, axis: Axis, box: Size): void => {
    const l = leaf(n);
    if (l) out.set(l.id, box);
    for (const c of children(n)) walk(c, other(axis), { ...box, [axis]: c.size ?? 0 });
  };
  walk(grid.root, rootAxis(grid), { width: grid.width, height: grid.height });
  return out;
}

/**
 * Dimensioni da dare ai gruppi di `after`: quelle che avevano in `before`; la differenza la
 * prende (o la cede) il gruppo con `mainPanel`. Dove quel gruppo non c'è, si divide in
 * proporzione. Un gruppo nuovo riceve `wanted`, ma mai più di metà del posto del principale.
 */
export function keepSizes(
  before: Map<string, Size>,
  after: Grid,
  mainPanel: string,
  wanted: Size,
): Map<string, Size> {
  const out = new Map<string, Size>();
  const hasMain = (n: GridNode): boolean =>
    leaf(n)?.views.includes(mainPanel) ?? children(n).some(hasMain);
  /** Misura che il nodo aveva lungo `along`; undefined se è tutto nuovo. */
  const old = (n: GridNode, axis: Axis, along: Axis): number | undefined => {
    const l = leaf(n);
    if (l) return before.get(l.id)?.[along];
    const known = children(n)
      .map((c) => old(c, other(axis), along))
      .filter((v) => v !== undefined);
    if (!known.length) return undefined;
    return axis === along ? known.reduce((a, b) => a + b, 0) : Math.max(...known);
  };
  const walk = (n: GridNode, axis: Axis, box: Size): void => {
    const l = leaf(n);
    if (l) {
      out.set(l.id, box);
      return;
    }
    const kids = children(n);
    const main = kids.findIndex(hasMain);
    const olds = kids.map((c) => old(c, other(axis), axis));
    const room = (main >= 0 ? olds[main] : undefined) ?? box[axis];
    const sizes = olds.map((v) => v ?? Math.min(wanted[axis], room / 2));
    const total = sizes.reduce((a, b) => a + b, 0);
    if (main >= 0) sizes[main] = (sizes[main] ?? 0) + box[axis] - total;
    kids.forEach((c, i) => {
      const s = sizes[i] ?? 0;
      const size = main >= 0 || total <= 0 ? s : (s * box[axis]) / total;
      walk(c, other(axis), { ...box, [axis]: size });
    });
  };
  walk(after.root, rootAxis(after), { width: after.width, height: after.height });
  return out;
}

const gridOf = (api: DockviewApi) => api.toJSON().grid as unknown as Grid;

/** Misure attuali, da ridare con `restoreSizes` dopo l'apertura o la chiusura di un pannello. */
export function currentSizes(api: DockviewApi): Map<string, Size> | undefined {
  // con un gruppo ingrandito a tutta area le misure degli altri non sono quelle vere
  return api.hasMaximizedGroup() ? undefined : groupSizes(gridOf(api));
}

export function restoreSizes(
  api: DockviewApi,
  before: Map<string, Size> | undefined,
  wanted: Size = { width: 420, height: 170 },
): void {
  if (!before) return;
  const target = keepSizes(before, gridOf(api), 'output', wanted);
  // Ogni setSize sposta anche i vicini: in ordine l'ultimo assorbe la differenza. Il secondo
  // giro serve quando nel primo un vicino è arrivato alla misura minima.
  for (let pass = 0; pass < 2; pass++)
    for (const [id, size] of target) api.getGroup(id)?.api.setSize(size);
}
