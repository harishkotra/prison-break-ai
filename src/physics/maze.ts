
import Matter from "matter-js";
import { COLORS } from "./world";

export interface Cell {
  x: number;
  y: number;
  visited: boolean;
  walls: { n: boolean; s: boolean; e: boolean; w: boolean };
}

export interface MazeResult {
  startPoints: { x: number; y: number }[];
  exitPos: { x: number; y: number };
  pendulumPositions: { x: number; y: number }[];
  walls: Matter.Body[];
  grid: Cell[][];
  cols: number;
  rows: number;
  margin: number;
  cellSize: number;
}

function mulberry32(a: number) {
  return function() {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(arr: T[], rng: () => number) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createMaze(world: Matter.World, engine: Matter.Engine, exitBody: Matter.Body, options?: { cellSize?: number; seed?: number | null }) : MazeResult {
  const cellSize = options?.cellSize || 40;
  const seed = options?.seed ?? null;
  const rng = seed != null ? mulberry32(Math.floor(seed)) : Math.random;

  const wallThickness = 6;
  // Match createWorld render size
  const width = 800;
  const height = 600;
  const margin = 20; // same inner margin as walls

  const innerWidth = width - margin * 2;
  const innerHeight = height - margin * 2;
  const cols = Math.max(3, Math.floor(innerWidth / cellSize));
  const rows = Math.max(3, Math.floor(innerHeight / cellSize));

  // Build grid
  const grid: Cell[][] = [];
  for (let y = 0; y < rows; y++) {
    const row: Cell[] = [];
    for (let x = 0; x < cols; x++) {
      row.push({ x, y, visited: false, walls: { n: true, s: true, e: true, w: true } });
    }
    grid.push(row);
  }

  // Recursive backtracker
  const stack: Cell[] = [];
  const start = grid[0][0];
  start.visited = true;
  stack.push(start);

  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const { x, y } = current;
    const neighbors: { cell: Cell; dir: string }[] = [];

    if (y > 0 && !grid[y - 1][x].visited) neighbors.push({ cell: grid[y - 1][x], dir: "n" });
    if (y < rows - 1 && !grid[y + 1][x].visited) neighbors.push({ cell: grid[y + 1][x], dir: "s" });
    if (x > 0 && !grid[y][x - 1].visited) neighbors.push({ cell: grid[y][x - 1], dir: "w" });
    if (x < cols - 1 && !grid[y][x + 1].visited) neighbors.push({ cell: grid[y][x + 1], dir: "e" });

    if (neighbors.length > 0) {
      const n = shuffleWithRng(neighbors, rng)[0];
      // remove walls between
      if (n.dir === "n") {
        current.walls.n = false;
        n.cell.walls.s = false;
      } else if (n.dir === "s") {
        current.walls.s = false;
        n.cell.walls.n = false;
      } else if (n.dir === "w") {
        current.walls.w = false;
        n.cell.walls.e = false;
      } else if (n.dir === "e") {
        current.walls.e = false;
        n.cell.walls.w = false;
      }
      n.cell.visited = true;
      stack.push(n.cell);
    } else {
      stack.pop();
    }
  }

  const walls: Matter.Body[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cell = grid[row][col];
      const cx = margin + col * cellSize + cellSize / 2;
      const cy = margin + row * cellSize + cellSize / 2;

      // North wall
      if (cell.walls.n && row !== 0) {
        const w = Matter.Bodies.rectangle(cx, cy - cellSize / 2, cellSize, wallThickness, {
          isStatic: true,
          label: "wall",
          render: { fillStyle: COLORS.wall }
        });
        walls.push(w);
      }

      // West wall
      if (cell.walls.w && col !== 0) {
        const w = Matter.Bodies.rectangle(cx - cellSize / 2, cy, wallThickness, cellSize, {
          isStatic: true,
          label: "wall",
          render: { fillStyle: COLORS.wall }
        });
        walls.push(w);
      }
    }
  }

  // Add walls to world
  Matter.World.add(world, walls);

  // Exit: keep the same exitBody but move it to the far-right bottom cell center
  const exitCol = cols - 1;
  const exitRow = rows - 1;
  const exitPos = {
    x: margin + exitCol * cellSize + cellSize / 2,
    y: margin + exitRow * cellSize + cellSize / 2
  };
  Matter.Body.setPosition(exitBody, exitPos);

  // Start points: three positions slightly inset from the left side (top, middle, bottom)
  // Move start column one cell right to avoid UI overlap and left wall clipping
  const startCol = Math.min(1, cols - 1);
  const startPoints = [0, Math.floor(rows / 2), rows - 1].map(r => ({
    x: margin + startCol * cellSize + cellSize / 2,
    y: margin + r * cellSize + cellSize / 2
  }));

  // Pick a few cells for pendulum hazards (avoid start and exit)
  const pendulumPositions: { x: number; y: number }[] = [];
  const candidates: { x: number; y: number }[] = [];
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      candidates.push({ x: margin + c * cellSize + cellSize / 2, y: margin + r * cellSize + cellSize / 2 });
    }
  }
  shuffleWithRng(candidates, rng);
  for (let i = 0; i < Math.min(4, candidates.length); i++) {
    pendulumPositions.push(candidates[i]);
  }

  return { startPoints, exitPos, pendulumPositions, walls, grid, cols, rows, margin, cellSize };
}
