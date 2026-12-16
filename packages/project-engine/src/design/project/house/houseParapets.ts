import type { HouseLayout, HouseWall } from './houseLayout.js';

type Box = { x0: number; y0: number; x1: number; y1: number };
/** Along a wall, a sample every so far (m); a run shorter than the shortest left out. */
const STEP = 0.25, SHORTEST = 0.5, OUTSIDE = 0.1;
const within = (box: Box, x: number, y: number, reach = 1e-6) => x > box.x0 - reach && x < box.x1 + reach && y > box.y0 - reach && y < box.y1 + reach;

/**
 * The roof's parapets of a house, as rectangles: over each stretch of the last storey's walls with the roof on one side
 * only (its edges, and those of its light wells), as thick as the wall; none where the stair box stands, whose walls
 * rise there. Each corner once, on the wall along X.
 */
export function perimeterParapets(layout: HouseLayout): Box[] {
  const top = layout.input.floors - 1;
  const house = layout.walls.filter((wall) => !wall.only || wall.only.includes(top));
  // The roof: the last storey's rooms but its wells, and its walls.
  const covered: Box[] = [...layout.rooms.filter((room) => room.floor === top && room.kind !== 'well'), ...house];
  const roofed = (x: number, y: number) => covered.some((box) => within(box, x, y));
  // The box and its walls.
  const box = layout.rooms.filter((room) => room.floor === top + 1).map((room) => ({ x0: room.x0 - 0.3, x1: room.x1 + 0.3, y0: room.y0 - 0.3, y1: room.y1 + 0.3 }));
  const alongX = house.filter((wall) => wall.direction === 'x');
  const edge = (wall: HouseWall, t: number) => {
    const x = wall.direction === 'x' ? t : (wall.x0 + wall.x1) / 2, y = wall.direction === 'x' ? (wall.y0 + wall.y1) / 2 : t;
    if (box.some((item) => within(item, x, y))) return false;
    if (wall.direction === 'y' && alongX.some((other) => within(other, x, y, -1e-6))) return false;
    const half = (wall.direction === 'x' ? wall.y1 - wall.y0 : wall.x1 - wall.x0) / 2 + OUTSIDE;
    const sides = wall.direction === 'x' ? [[x, y - half], [x, y + half]] : [[x - half, y], [x + half, y]];
    return sides.some(([sx, sy]) => !roofed(sx!, sy!));
  };
  return house.flatMap((wall) => {
    const [from, to] = wall.direction === 'x' ? [wall.x0, wall.x1] : [wall.y0, wall.y1], count = Math.max(1, Math.round((to - from) / STEP)), step = (to - from) / count;
    const runs: [number, number][] = [];
    for (let n = 0; n < count; n += 1) {
      if (!edge(wall, from + (n + 0.5) * step)) continue;
      const last = runs.at(-1), start = from + n * step, end = start + step;
      if (last && Math.abs(last[1] - start) < 1e-9) last[1] = end; else runs.push([start, end]);
    }
    return runs.filter(([a, b]) => b - a >= SHORTEST - 1e-9).map(([a, b]) => wall.direction === 'x' ? { x0: a, x1: b, y0: wall.y0, y1: wall.y1 } : { x0: wall.x0, x1: wall.x1, y0: a, y1: b });
  });
}
