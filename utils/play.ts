// Play uses the den's SVG coordinates. It never reads or changes the ledger.
import type { SceneBox } from './shop';

export const HOME = 380;
export const FLOOR = 277;
export const RADIUS = 14;
export const LOFT_RAMP = { foot: 450, start: 495, top: 583, rise: 48, height: 69 };
// Tracker carries the ball under his muzzle. Use clearing coordinates, not drawing coordinates.
export const MOUTH_REACH = 92;
export const MOUTH_HEIGHT = 28;
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export interface Sample { x: number; y: number; at: number }
export interface Ball { x: number; y: number; vx: number; vy: number; spin: number }
export type Phase = 'rest' | 'held' | 'chase' | 'pounce' | 'carry' | 'drop';
type Quiet = 'resting' | 'sleeping';
type IdleMove = 'sniff' | 'listen' | 'paw' | 'tail' | 'settle';
export type Investigation = 'sniff' | 'listen' | 'swat' | 'taste' | 'inspect' | Quiet;
type Point = { x: number; y: number };
interface Visit {
  action: Investigation;
  stage: 'approach' | Investigation | 'follow' | 'return';
  target: Point; goal: number; facing: 1 | -1; age: number; returnTo?: number;
}
export interface Play {
  visit: Visit | null;
  phase: Phase; age: number; x: number; speed: number; facing: 1 | -1;
  stride: number; ball: Ball; bouncy: boolean; obstacles: readonly SceneBox[];
}

export function clearing(bouncy = false, obstacles: readonly SceneBox[] = []): Play {
  return { visit: null, phase: 'rest', age: 0, x: HOME, speed: 0, facing: 1, stride: 0, bouncy, obstacles,
    ball: { x: 228, y: FLOOR - RADIUS, vx: 0, vy: 0, spin: 0 } };
}

// Use recent travel, not the distance from the original grab.
export function flick(samples: readonly Sample[], releasedAt: number): [number, number] {
  const last = samples.at(-1);
  if (!last || releasedAt - last.at > 100) return [0, 0];
  const first = samples.find(s => s.at >= releasedAt - 110);
  if (!first || first === last) return [0, 0];
  const seconds = Math.max(0.016, (releasedAt - first.at) / 1000);
  return [clamp((last.x-first.x)/seconds,-690,690), clamp((last.y-first.y)/seconds,-600,380)];
}

// Test the ball against each room during a drag and during physics.
export function placeBall(ball: Ball, x: number, y: number, obstacles: readonly SceneBox[] = []) {
  x = clamp(x,RADIUS,720-RADIUS);
  y = clamp(y,RADIUS,FLOOR-RADIUS);
  // An item can arrive while the ball is high. Put it back on the open path.
  if (obstacles.some(([a,b,w,h]) => ball.x > a-RADIUS && ball.x < a+w+RADIUS
      && ball.y > b-RADIUS && ball.y < b+h+RADIUS)) ball.y = FLOOR-RADIUS;
  for (const [a,b,w,h] of obstacles) {
    if (ball.y <= b-RADIUS || ball.y >= b+h+RADIUS) continue;
    if (ball.x <= a-RADIUS && x > a-RADIUS) x = a-RADIUS;
    if (ball.x >= a+w+RADIUS && x < a+w+RADIUS) x = a+w+RADIUS;
  }
  ball.x = x;
  let ledge: SceneBox | undefined;
  for (const box of obstacles) {
    const [a,b,w,h] = box;
    if (ball.x <= a-RADIUS || ball.x >= a+w+RADIUS) continue;
    if (ball.y <= b-RADIUS && y > b-RADIUS) { y = b-RADIUS; ledge = box; }
    if (ball.y >= b+h+RADIUS && y < b+h+RADIUS) y = b+h+RADIUS;
  }
  ball.y = y;
  return ledge;
}

export function roll(ball: Ball, dt: number, bouncy: boolean, obstacles: readonly SceneBox[] = []): void {
  ball.vy += 920 * dt;
  const x = ball.x + ball.vx * dt, y = ball.y + ball.vy * dt;
  const ledge = placeBall(ball,x,y,obstacles);
  if (ball.x !== x) ball.vx *= -.65;
  if (ledge && ball.vy >= 0) {
    if (ball.vy > 42) ball.vy *= bouncy ? -.61 : -.44;
    else {
      ball.vy = 0;
      const [left,,width] = ledge;
      const towardLeft = left+width > 720-2*RADIUS ||
        (left >= 2*RADIUS && ball.x < left+width*.5);
      // Let a slow bounce roll off the shelf instead of stranding the ball.
      if (Math.abs(ball.vx) < 75) ball.vx = towardLeft ? -96 : 96;
    }
  } else if (ball.y >= FLOOR - RADIUS) {
    if (ball.vy > 42) {
      ball.vy *= bouncy ? -.73 : -.52;
      ball.vx *= .83;
    } else {
      ball.vy = 0;
      ball.vx *= Math.exp(-4.3 * dt);
      if (Math.abs(ball.vx) < 4) ball.vx = 0;
    }
  } else if (ball.y !== y) ball.vy *= -.5;
  ball.spin = (ball.spin + ball.vx * dt * 3.6) % 360;
}

export function release(play: Play, vx: number, vy: number): void {
  stopVisit(play);
  placeBall(play.ball, play.ball.x, play.ball.y, play.obstacles);
  Object.assign(play.ball, { vx, vy });
  play.phase = 'chase';
  play.age = 0;
}

// Positive facing points left in the drawing. Keep the nose inside the clearing.
function walk(p: Play, goal: number, pace: number, dt: number): void {
  const dx = goal - p.x;
  const target = clamp(dx * 7, -pace, pace);
  p.speed += clamp(target-p.speed, -1400*dt, 1400*dt);
  const distance = p.speed * dt;
  p.x += distance;
  p.stride += Math.abs(distance) * .084;
}

// The near forepaw reaches the ball before the nose passes over it.
const SWAT_REACH = 83;
export function startVisit(p: Play, action: Investigation, spot: Point, travel = false): boolean {
  if (p.phase !== 'rest' || p.visit || ballMoving(p.ball)) return false;
  if (!travel && (action === 'resting' || action === 'sleeping')) {
    // Even a long nap starts with a few moments awake on the ground.
    p.visit = { action, stage: 'resting', target: spot, goal: p.x, facing: p.facing, age: 0 };
    return true;
  }
  const target = action === 'swat' ? p.ball : spot;
  let facing: 1 | -1 = target.x < p.x ? 1 : -1;
  const reach = travel && (action === 'resting' || action === 'sleeping') || action === 'listen' ? 0
    : action === 'swat' || action === 'inspect' ? SWAT_REACH : MOUTH_REACH;
  if (target.x + facing*reach < 96 || target.x + facing*reach > 624) facing = facing === 1 ? -1 : 1;
  const goal = clamp(target.x + facing*reach, 96, 624);
  p.visit = { action, stage: 'approach', target, goal, facing, age: 0 };
  return true;
}

// During stance the paw moves backward at body speed. During swing it lifts and reaches forward.
export function walkingPaw(stride: number, offset: number): { x: number; lift: number } {
  const phase = ((stride / (Math.PI*2) + offset) % 1 + 1) % 1;
  const stance = .66;
  const reach = Math.PI*2 / .084 * stance / 2;
  if (phase <= stance) return { x: reach * (phase / stance * 2 - 1), lift: 0 };
  const swing = (phase-stance)/(1-stance);
  return { x: reach*Math.cos(swing*Math.PI), lift: Math.sin(swing*Math.PI)**1.25*12 };
}

export function stopVisit(p: Play): void {
  if (!p.visit) return;
  p.visit = null;
  p.speed = 0;
}

export function ballMoving(b: Ball): boolean {
  return b.vx !== 0 || b.vy !== 0 || b.y < FLOOR-RADIUS;
}

export function quietSecondsLeft(v: Visit | null): number | null {
  if (v?.stage === 'resting') return Math.max(0, 10-v.age);
  if (v?.stage === 'sleeping') return Math.max(0, 20-v.age);
  return null;
}

function finishVisit(p: Play, v: Visit): void {
  if (v.returnTo === undefined) return stopVisit(p);
  v.stage = 'return'; v.goal = v.returnTo; v.age = 0;
  v.facing = v.goal < p.x ? 1 : -1;
}

function visitStep(p: Play, v: Visit, dt: number): void {
  const before = v.age;
  v.age += dt;
  if (v.stage === 'resting' || v.stage === 'sleeping') {
    if (quietSecondsLeft(v) !== 0) return;
    if (v.stage === 'resting' && v.action === 'sleeping') {
      v.stage = 'sleeping'; v.age = 0;
    } else finishVisit(p, v);
  } else if (v.stage === 'approach' || v.stage === 'follow' || v.stage === 'return') {
    // Look first. Take short steps on approach and follow a swat at a quicker trot.
    if (v.age < .24) return;
    const follow = v.stage === 'follow';
    const goal = follow ? clamp(p.ball.x + v.facing*(MOUTH_REACH+8), 96, 624) : v.goal;
    if (Math.abs(goal-p.x) > 2) p.facing = goal < p.x ? 1 : -1;
    const pace = follow ? 96 : v.action === 'swat' ? 84 : v.action === 'sniff' ? 62 : 72;
    walk(p, goal, pace, dt);
    if (Math.abs(goal-p.x) > 1 || (follow && ballMoving(p.ball))) return;
    p.speed = 0; p.facing = v.facing;
    if (follow || v.stage === 'return') { stopVisit(p); return; }
    v.stage = v.action === 'sleeping' ? 'resting' : v.action; v.age = 0;
  } else if (v.stage === 'swat') {
    if (before < .48 && v.age >= .48 && Math.abs(p.ball.x-(p.x-v.facing*SWAT_REACH)) <= RADIUS) {
      p.ball.vx = -v.facing*188;
      p.ball.vy = -128;
    }
    if (v.age >= .92) { v.stage = 'follow'; v.age = 0; }
  } else if (v.age >= (v.stage === 'inspect' ? 3.3 : 2.5)) {
    finishVisit(p, v);
  }
}

export function fetchStep(p: Play, dt: number, pauseVisit = false): void {
  p.age += dt;
  const b = p.ball;
  if (p.phase === 'rest') {
    if (ballMoving(b)) roll(b, dt, p.bouncy, p.obstacles);
    if (p.visit && !pauseVisit) visitStep(p, p.visit, dt);
    return;
  }
  if (p.phase === 'chase' || p.phase === 'pounce' || p.phase === 'drop') roll(b, dt, p.bouncy, p.obstacles);
  if (p.phase === 'chase' || p.phase === 'pounce') {
    if (p.age < .16 && p.phase === 'chase') return;
    if (Math.abs(b.x-p.x) > 35) p.facing = b.x < p.x ? 1 : -1;
    const goal = clamp(b.x + p.facing*MOUTH_REACH, MOUTH_REACH, 720-MOUTH_REACH);
    walk(p, goal, p.phase === 'chase' ? 330 : 370, dt);
    if (p.phase === 'chase' && Math.abs(goal-p.x) < 55 && b.y > 155 && Math.abs(b.vx) < 455) {
      p.phase = 'pounce'; p.age = 0;
    } else if (p.phase === 'pounce' && p.age >= .32) {
      if (Math.abs(goal-p.x) < 22 && Math.abs(b.y-(FLOOR-MOUTH_HEIGHT)) < RADIUS+9) {
        p.phase = 'carry'; p.age = 0; p.speed = 0;
      } else { p.phase = 'chase'; p.age = .16; }
    }
  } else if (p.phase === 'carry') {
    if (p.age < .18) return;
    if (Math.abs(HOME-p.x) > 2) p.facing = HOME < p.x ? 1 : -1;
    walk(p, HOME, 210, dt);
    if (Math.abs(p.x-HOME) <= 2) {
      p.x = HOME; p.speed = 0;
      placeBall(b, HOME-p.facing*MOUTH_REACH, FLOOR-MOUTH_HEIGHT, p.obstacles);
      Object.assign(b, { vx: -105*p.facing, vy: 45 });
      p.phase = 'drop'; p.age = 0;
    }
  } else if (p.phase === 'drop' && b.vx === 0 && b.vy === 0) {
    p.phase = 'rest'; p.age = 0; p.facing = 1;
  }
}

// Use one timer between gestures. The SVG runs each gesture once.
export function idleBandit(data: DOMStringMap, takeWalk?: (move: IdleMove) => boolean): (enabled: boolean) => void {
  const moves = ['sniff', 'listen', 'paw', 'tail'] as const;
  let next = Math.floor(Math.random()*moves.length);
  let remaining: IdleMove[] = [];
  let previous: IdleMove | undefined;
  function choose(): IdleMove {
    if (!takeWalk) {
      const move = moves[next]!;
      next = (next + 1) % moves.length;
      return move;
    }
    // Mix the visits, but do not neglect the ball or repeat the last activity.
    if (!remaining.length) remaining = [...moves, 'settle'];
    const options = remaining.filter(move => previous ? move !== previous : move === 'sniff' || move === 'paw');
    const move = options[Math.floor(Math.random()*options.length)]!;
    remaining.splice(remaining.indexOf(move),1);
    previous = move;
    return move;
  }
  let rest = 1400;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function perform(): void {
    const move = choose();
    delete data.idle;
    if (takeWalk?.(move)) {
      // The play loop owns the drawing until this visit ends.
      timer = undefined;
      rest = 2500 + Math.random()*1800;
      return;
    }
    data.idle = move;
    timer = setTimeout(perform, 5300 + Math.random() * 3000);
  }
  return enabled => {
    if (enabled) {
      if (timer === undefined) timer = setTimeout(perform, rest + Math.random() * 1000);
    } else {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      delete data.idle;
    }
  };
}

export interface TouchResponse { level: number; travel: number; last: number }
export function stroke(response: TouchResponse, distance: number, at: number): void {
  if (at-response.last > 420) response.travel = 0;
  // Ignore teleports into the figure and tiny stationary pointer jitter.
  if (distance < .7 || distance > 65) return;
  response.travel = Math.min(480, response.travel + distance);
  response.level = Math.min(1, response.level + distance / 125);
  response.last = at;
}
