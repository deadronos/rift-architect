import type { DungeonFloor, Vec2 } from './types';

export interface Circle extends Vec2 {
  radius: number;
}

export const HERO_RADIUS = 0.55;
// Matches the widest section of the diorama's pillar mesh.
const PILLAR_RADIUS = 0.52;
const SKIN = 0.001;
const WAYPOINTS_PER_PILLAR = 8;
const NO_HIT = Infinity;

function roomBounds(floor: DungeonFloor, radius: number) {
  // Retain the existing 1.5-unit character setback from the floor edge.
  const inset = Math.max(1.5, radius);
  return { x: floor.width / 2 - inset, z: floor.height / 2 - inset };
}

export function circleHitTime(start: Vec2, end: Vec2, circle: Vec2, radius: number): number {
  const x = start.x - circle.x;
  const z = start.z - circle.z;
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const startDistanceSquared = x * x + z * z;
  const radiusSquared = radius * radius;
  const along = x * dx + z * dz;
  if (startDistanceSquared < radiusSquared) return 0;
  if (along >= 0) return NO_HIT;

  const lengthSquared = dx * dx + dz * dz;
  const discriminant = along * along - lengthSquared * (startDistanceSquared - radiusSquared);
  if (discriminant < 0) return NO_HIT;
  const entry = (-along - Math.sqrt(discriminant)) / lengthSquared;
  return entry <= 1 ? entry : NO_HIT;
}

export function pillarHitTime(floor: DungeonFloor, start: Vec2, end: Vec2, radius: number): number {
  let first = NO_HIT;
  for (const prop of floor.props) {
    if (prop.kind !== 'pillar') continue;
    first = Math.min(first, circleHitTime(start, end, prop, PILLAR_RADIUS + radius));
  }
  return first;
}

export function wallHitTime(start: Vec2, end: Vec2, bounds: Vec2): number {
  let first = NO_HIT;
  if (Math.abs(end.x) > bounds.x) {
    first = (Math.sign(end.x) * bounds.x - start.x) / (end.x - start.x);
  }
  if (Math.abs(end.z) > bounds.z) {
    first = Math.min(first, (Math.sign(end.z) * bounds.z - start.z) / (end.z - start.z));
  }
  return Math.max(0, first);
}

export function sweepMove(
  floor: DungeonFloor,
  start: Vec2,
  end: Vec2,
  radius: number,
  bodies: Circle[],
): Vec2 {
  let first = Math.min(
    wallHitTime(start, end, roomBounds(floor, radius)),
    pillarHitTime(floor, start, end, radius),
  );
  for (const body of bodies) {
    first = Math.min(first, circleHitTime(start, end, body, radius + body.radius));
  }
  if (first === NO_HIT) return end;
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const distance = Math.hypot(dx, dz);
  if (distance === 0) return start;
  const t = Math.max(0, first - SKIN / distance);
  return { x: start.x + dx * t, z: start.z + dz * t };
}

export function findSpawn(
  floor: DungeonFloor,
  preferred: Vec2,
  radius: number,
  bodies: Circle[],
): Vec2 | undefined {
  const bounds = roomBounds(floor, radius);
  const x = Math.max(-bounds.x, Math.min(bounds.x, preferred.x));
  const z = Math.max(-bounds.z, Math.min(bounds.z, preferred.z));
  const fits = (point: Vec2) =>
    Math.abs(point.x) <= bounds.x &&
    Math.abs(point.z) <= bounds.z &&
    pillarHitTime(floor, point, point, radius + SKIN) === NO_HIT &&
    bodies.every(
      (body) => Math.hypot(point.x - body.x, point.z - body.z) >= radius + body.radius + SKIN,
    );

  if (fits({ x, z })) return { x, z };
  const maxDistance = Math.hypot(bounds.x + Math.abs(x), bounds.z + Math.abs(z));
  for (let distance = 0.5; distance <= maxDistance; distance += 0.5) {
    const samples = Math.ceil((2 * Math.PI * distance) / 0.5);
    for (let i = 0; i < samples; i++) {
      const angle = (2 * Math.PI * i) / samples;
      const point = { x: x + Math.cos(angle) * distance, z: z + Math.sin(angle) * distance };
      if (fits(point)) return point;
    }
  }
  return undefined;
}

interface WaypointGraph {
  nodes: Vec2[];
  edges: { to: number; length: number }[][];
}

// Layout and body radii are fixed during a floor. Cache their graph outside SimWorld.
const graphs = new WeakMap<DungeonFloor, Map<number, WaypointGraph>>();

function waypointGraph(floor: DungeonFloor, radius: number): WaypointGraph {
  let byRadius = graphs.get(floor);
  if (!byRadius) {
    byRadius = new Map();
    graphs.set(floor, byRadius);
  }
  const cached = byRadius.get(radius);
  if (cached) return cached;

  const bounds = roomBounds(floor, radius);
  const nodes: Vec2[] = [];
  // The straight edges of this circumscribed ring clear the expanded collision circle.
  const ringRadius = (PILLAR_RADIUS + radius) / Math.cos(Math.PI / WAYPOINTS_PER_PILLAR) + 0.04;
  for (const prop of floor.props) {
    if (prop.kind !== 'pillar') continue;
    for (let i = 0; i < WAYPOINTS_PER_PILLAR; i++) {
      const angle = (2 * Math.PI * i) / WAYPOINTS_PER_PILLAR;
      const point = {
        x: prop.x + Math.cos(angle) * ringRadius,
        z: prop.z + Math.sin(angle) * ringRadius,
      };
      if (
        Math.abs(point.x) <= bounds.x &&
        Math.abs(point.z) <= bounds.z &&
        pillarHitTime(floor, point, point, radius) === NO_HIT
      ) {
        nodes.push(point);
      }
    }
  }
  const edges: WaypointGraph['edges'] = nodes.map(() => []);
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (pillarHitTime(floor, nodes[i], nodes[j], radius) !== NO_HIT) continue;
      const length = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].z - nodes[j].z);
      edges[i].push({ to: j, length });
      edges[j].push({ to: i, length });
    }
  }
  const graph = { nodes, edges };
  byRadius.set(radius, graph);
  return graph;
}

function nextWaypoint(floor: DungeonFloor, start: Vec2, target: Vec2, radius: number): Vec2 {
  if (pillarHitTime(floor, start, target, radius) === NO_HIT) return target;

  const { nodes, edges } = waypointGraph(floor, radius);
  const distances = nodes.map((node) =>
    pillarHitTime(floor, node, target, radius) === NO_HIT
      ? Math.hypot(node.x - target.x, node.z - target.z)
      : NO_HIT,
  );
  const visited = nodes.map(() => false);
  let optimalDistance = NO_HIT;
  let waypoint = target;

  // Dijkstra from the target across the cached graph. Test links to the moving start lazily.
  for (let i = 0; i < nodes.length; i++) {
    let next = -1;
    let shortest = optimalDistance;
    for (let j = 0; j < nodes.length; j++) {
      if (!visited[j] && distances[j] < shortest) {
        next = j;
        shortest = distances[j];
      }
    }
    if (next === -1) break;
    visited[next] = true;
    const node = nodes[next];
    const fromStart = Math.hypot(node.x - start.x, node.z - start.z);
    // When already at a waypoint, take its outgoing edge instead of selecting it again.
    if (
      fromStart > SKIN &&
      fromStart + shortest < optimalDistance &&
      pillarHitTime(floor, start, node, radius) === NO_HIT
    ) {
      optimalDistance = fromStart + shortest;
      waypoint = node;
    }
    for (const edge of edges[next]) {
      distances[edge.to] = Math.min(distances[edge.to], shortest + edge.length);
    }
  }
  return waypoint;
}

export function walkToward(
  floor: DungeonFloor,
  start: Vec2,
  target: Vec2,
  radius: number,
  distance: number,
  bodies: Circle[],
): Vec2 {
  const bounds = roomBounds(floor, radius);
  const reachableTarget = {
    x: Math.max(-bounds.x, Math.min(bounds.x, target.x)),
    z: Math.max(-bounds.z, Math.min(bounds.z, target.z)),
  };
  const waypoint = nextWaypoint(floor, start, reachableTarget, radius);
  const dx = waypoint.x - start.x;
  const dz = waypoint.z - start.z;
  const step = Math.min(distance, Math.hypot(dx, dz));
  if (step <= SKIN) return start;

  const heading = Math.atan2(dz, dx);
  const move = (offset: number) =>
    sweepMove(
      floor,
      start,
      {
        x: start.x + Math.cos(heading + offset) * step,
        z: start.z + Math.sin(heading + offset) * step,
      },
      radius,
      bodies,
    );
  let best = move(0);
  let progress = Math.hypot(best.x - start.x, best.z - start.z);
  if (progress >= step - SKIN) return best;

  // Nearby units move independently. Try short detours without replanning the static route.
  for (const offset of [
    Math.PI / 6,
    -Math.PI / 6,
    Math.PI / 3,
    -Math.PI / 3,
    Math.PI / 2,
    -Math.PI / 2,
  ]) {
    const point = move(offset);
    const traveled = Math.hypot(point.x - start.x, point.z - start.z);
    const score = traveled * (1 - 0.25 * Math.abs(offset));
    if (score > progress) {
      best = point;
      progress = score;
    }
  }
  return best;
}
