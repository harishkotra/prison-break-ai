import { Cell, MazeResult } from "./maze";

interface Node {
  r: number;
  c: number;
  f: number;
  g: number;
  h: number;
  parent?: Node | null;
}

function heuristic(a: { r: number; c: number }, b: { r: number; c: number }) {
  // Manhattan distance on grid
  return Math.abs(a.r - b.r) + Math.abs(a.c - b.c);
}

export function findPath(maze: MazeResult, startPos: { x: number; y: number }, goalPos: { x: number; y: number }) : { x:number; y:number }[] {
  const { grid, cols, rows, margin, cellSize } = maze;

  function posToCell(p: { x: number; y: number }) {
    const col = Math.max(0, Math.min(cols - 1, Math.floor((p.x - margin) / cellSize)));
    const row = Math.max(0, Math.min(rows - 1, Math.floor((p.y - margin) / cellSize)));
    return { r: row, c: col };
  }

  const start = posToCell(startPos);
  const goal = posToCell(goalPos);

  const open: Node[] = [];
  const nodes: (Node | null)[][] = Array.from({ length: rows }, () => Array(cols).fill(null));

  const startNode: Node = { r: start.r, c: start.c, f: 0, g: 0, h: heuristic(start, goal), parent: null };
  startNode.f = startNode.g + startNode.h;
  open.push(startNode);
  nodes[start.r][start.c] = startNode;

  function pushNode(r: number, c: number, parent: Node, cost = 1) {
    if (r < 0 || r >= rows || c < 0 || c >= cols) return;
    const existing = nodes[r][c];
    const g = parent.g + cost;
    if (existing && g >= existing.g) return;
    const h = heuristic({ r, c }, goal);
    const n: Node = { r, c, g, h, f: g + h, parent };
    nodes[r][c] = n;
    open.push(n);
  }

  while (open.length > 0) {
    // pop lowest f
    open.sort((a,b) => a.f - b.f);
    const current = open.shift()!;
    if (current.r === goal.r && current.c === goal.c) {
      // reconstruct
      const out: { x:number; y:number }[] = [];
      let cur: Node | undefined | null = current;
      while (cur) {
        const x = margin + cur.c * cellSize + cellSize / 2;
        const y = margin + cur.r * cellSize + cellSize / 2;
        out.push({ x, y });
        cur = cur.parent as Node | null;
      }
      return out.reverse();
    }

    const cell = grid[current.r][current.c];
    // neighbors: check walls; walls.n == true means there is a wall on the north edge
    // so we can move north only if walls.n == false
    if (!cell.walls.n) pushNode(current.r - 1, current.c, current);
    if (!cell.walls.s) pushNode(current.r + 1, current.c, current);
    if (!cell.walls.w) pushNode(current.r, current.c - 1, current);
    if (!cell.walls.e) pushNode(current.r, current.c + 1, current);
  }

  // no path found; return empty
  return [];
}
