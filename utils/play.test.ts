import { describe, expect, it, vi } from 'vitest';
import { ballMoving, clearing, fetchStep, flick, FLOOR, HOME, idleBandit, placeBall, quietSecondsLeft, MOUTH_HEIGHT, MOUTH_REACH, RADIUS, release, roll, startVisit, stopVisit, stroke, walkingPaw, type Play } from './play';
import { CATALOG, sceneObstacles } from './shop';

const displays = sceneObstacles(Object.fromEntries(CATALOG.map(({ id }) => [id, true])), true);

describe('the walk', () => {
  it('keeps a planted paw still as the body advances', () => {
    const a = walkingPaw(.8, 0), b = walkingPaw(.8+4*.084, 0);
    expect(a.lift).toBe(0);
    expect(b.x-a.x).toBeCloseTo(4);
  });
  it('lifts each paw in a four-beat sequence', () => {
    const offsets = [0,.25,.5,.75];
    expect(offsets.map(offset => walkingPaw(.8, offset).lift > 0)).toEqual([false,false,false,true]);
    expect(walkingPaw(2, .5).lift).toBeGreaterThan(4);
  });
  it('walks to a resting spot before a nap', () => {
    const p = clearing();
    expect(startVisit(p, 'sleeping', { x: 200, y: FLOOR }, true)).toBe(true);
    expect(p.visit?.stage).toBe('approach');
    for (let i=0;i<600;i++) fetchStep(p,1/120);
    expect(p.visit?.stage).toBe('resting');
    expect(p.x).toBeCloseTo(200,-1);
  });
});

describe('throwing by hand', () => {
  it('uses the recent direction and speed rather than a fixed throw', () => {
    const hand = [{ x: 90, y: 220, at: 10 }, { x: 180, y: 185, at: 220 }, { x: 154, y: 176, at: 270 }];
    expect(flick(hand,270)).toEqual([-520,-180]);
    expect(flick(hand,470)).toEqual([0,0]);
  });
  it('keeps throws in the picture and gives the shop ball more bounce', () => {
    const hit = { x: RADIUS+1, y: FLOOR-RADIUS-1, vx: -400, vy: 400, spin: 0 };
    const yarn = {...hit}, rubber = {...hit};
    roll(yarn,1/60,false); roll(rubber,1/60,true);
    expect(yarn.x).toBe(RADIUS); expect(yarn.y).toBe(FLOOR-RADIUS);
    expect(yarn.vx).toBeGreaterThan(0); expect(yarn.vy).toBeLessThan(0);
    expect(rubber.vy).toBeLessThan(yarn.vy);
  });
  it('waits for a high bounce to come within reach', () => {
    const play = clearing();
    Object.assign(play, { phase: 'pounce', age: .32 });
    Object.assign(play.ball, { x: HOME-MOUTH_REACH, y: FLOOR-82 });
    fetchStep(play,1/120);
    expect(play.phase).toBe('chase');
  });
  it.each([1,-1] as const)('rolls the ball from the muzzle when facing %s', facing => {
    const play = clearing();
    Object.assign(play, { x: HOME+facing, facing, phase: 'carry', age: 1 });
    fetchStep(play,1/120);
    expect(play.phase).toBe('drop');
    expect(play.ball.x).toBe(HOME-facing*MOUTH_REACH);
    expect(play.ball.y).toBe(FLOOR-MOUTH_HEIGHT);
    expect(Math.sign(play.ball.vx)).toBe(-facing);
  });
  it('lets a ground-level drag cross the whole decorated clearing', () => {
    const { ball } = clearing(true, displays);
    placeBall(ball, -50, FLOOR, displays);
    expect([ball.x,ball.y]).toEqual([RADIUS,FLOOR-RADIUS]);
    placeBall(ball, 1200, FLOOR, displays);
    expect([ball.x,ball.y]).toEqual([720-RADIUS,FLOOR-RADIUS]);
  });
  it('stops a high drag at the first fixture', () => {
    const { ball } = clearing(true, displays);
    placeBall(ball, 225, 150, displays);
    placeBall(ball, 0, 150, displays);
    const nook = CATALOG.find(item => item.id === 'exp-corner')!.room!;
    expect([ball.x,ball.y]).toEqual([nook[0]+nook[2]+RADIUS,150]);
  });
  it('keeps high throws out of furniture and retrieves them', () => {
    for (const x of [14,96,228,360,492,573,706]) for (const y of [45,118,203,263]) {
      for (const vx of [-690,-220,0,220,690]) for (const vy of [-535,0,275]) {
        const p = clearing(true, displays);
        placeBall(p.ball, x, y, displays);
        release(p,vx,vy);
        let valid = true;
        for (let tick=0; tick<1800 && p.phase !== 'rest'; tick++) {
          fetchStep(p,1/120);
          const ball = p.ball;
          valid &&= !displays.some(([a,b,w,h]) => ball.x > a-RADIUS && ball.x < a+w+RADIUS
              && ball.y > b-RADIUS && ball.y < b+h+RADIUS);
        }
        expect(valid, `ball crosses a prop from ${x},${y}; ${vx},${vy}`).toBe(true);
        expect(p.phase, `no fetch from ${x},${y}; ${vx},${vy}`).toBe('rest');
      }
    }
  });
  it('returns both balls from the edges, floor, and top of the clearing', () => {
    for (const bouncy of [false,true]) for (const x of [14,85,228,380,578,706]) {
      for (const y of [14,120,263]) for (const vx of [-690,-50,0,330,690]) for (const vy of [-600,0,380]) {
        const play = clearing(bouncy);
        Object.assign(play.ball,{x,y});
        release(play,vx,vy);
        let inLane = true;
        for (let tick=0; tick<1800 && play.phase!=='rest'; tick++) {
          fetchStep(play,1/120);
          const { x, y } = play.ball;
          inLane &&= x-RADIUS >= 0 && x+RADIUS <= 720 && y-RADIUS >= 0 && y+RADIUS <= FLOOR;
        }
        expect(inLane).toBe(true);
        expect([play.phase,play.x,play.ball.y]).toEqual(['rest',HOME,FLOOR-RADIUS]);
      }
    }
  });
  it.each([[-690,-580,1/120], [620,-240,1/60], [0,0,1/60], [-140,340,1/120]])(
    'retrieves a throw with velocity (%s, %s)', (vx,vy,dt) => {
      for (const bouncy of [false,true]) {
        const play = clearing(bouncy);
        const phases = new Set<Play['phase']>();
        release(play,vx,vy);
        for (let tick=0;tick<12/dt && play.phase!=='rest';tick++) {
          phases.add(play.phase); fetchStep(play,dt);
        }
        expect(phases).toEqual(new Set(['chase','pounce','carry','drop']));
        expect(play.phase).toBe('rest'); expect(play.x).toBe(HOME);
        expect(play.ball.y).toBe(FLOOR-RADIUS);
      }
    });
});

describe('quiet time in the clearing', () => {
  it('rests between gestures and shows all four before repeating', () => {
    vi.useFakeTimers();
    try {
      const data: DOMStringMap = {};
      const idle = idleBandit(data);
      idle(true);
      vi.advanceTimersByTime(1300);
      expect(data.idle).toBeUndefined();
      const seen = [];
      for (let i=0; i<5; i++) {
        idle(true);
        expect(vi.getTimerCount()).toBe(1);
        vi.advanceTimersToNextTimer();
        seen.push(data.idle);
        vi.advanceTimersByTime(5000);
        expect(data.idle).toBe(seen[i]);
      }
      expect(new Set(seen.slice(0,4))).toEqual(new Set(['sniff','listen','paw','tail']));
      expect(seen[4]).toBe(seen[0]);
    } finally { vi.useRealTimers(); }
  });
  it('varies the visits without skipping an activity or repeating across a boundary', () => {
    vi.useFakeTimers();
    try {
      const seen: string[] = [];
      const idle = idleBandit({}, move => { seen.push(move); return true; });
      for (let i=0; i<25; i++) { idle(true); vi.advanceTimersToNextTimer(); }
      expect(['sniff','paw']).toContain(seen[0]);
      for (let i=0; i<seen.length; i+=5) {
        expect(new Set(seen.slice(i,i+5))).toEqual(new Set(['sniff','listen','paw','tail','settle']));
      }
      for (let i=1; i<seen.length; i++) expect(seen[i]).not.toBe(seen[i-1]);
    } finally { vi.useRealTimers(); }
  });

  it('hands the den to the walk without starting another timer', () => {
    vi.useFakeTimers();
    try {
      const data: DOMStringMap = {};
      const visit = vi.fn(() => true);
      const idle = idleBandit(data, visit);
      idle(true);
      vi.advanceTimersByTime(60_000);
      expect(visit).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
      expect(data.idle).toBeUndefined();
      idle(true);
      idle(false);
      vi.advanceTimersByTime(60_000);
      expect(visit).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });

  it('cancels a pending or active gesture and does not replay it on return', () => {
    vi.useFakeTimers();
    try {
      const data: DOMStringMap = {};
      const idle = idleBandit(data);
      for (const started of [false,true]) {
        idle(true);
        if (started) vi.advanceTimersToNextTimer();
        const last = data.idle;
        idle(false);
        vi.advanceTimersByTime(60_000);
        expect(data.idle).toBeUndefined();
        expect(vi.getTimerCount()).toBe(0);
        idle(true);
        vi.advanceTimersToNextTimer();
        expect(data.idle).toBeDefined();
        expect(data.idle).not.toBe(last);
        idle(false);
      }
    } finally { vi.useRealTimers(); }
  });
});

describe('exploring the clearing', () => {
  const step = (p: Play, seconds: number) => {
    for (let i=0; i<Math.round(seconds*120); i++) fetchStep(p,1/120);
  };

  it.each(['resting','sleeping'] as const)('settles in place for a %s visit without moving the ball', action => {
    const p = clearing(true), ball = {...p.ball};
    p.x = 481; p.facing = -1;
    expect(startVisit(p,action,p.ball)).toBe(true);
    expect(p.visit?.stage).toBe('resting');
    const rest = quietSecondsLeft(p.visit)!;
    step(p,rest-.25);
    expect(p.visit?.stage).toBe('resting');
    step(p,.5);
    if (action === 'sleeping') {
      expect(p.visit?.stage).toBe('sleeping');
      expect(startVisit(p,'swat',p.ball)).toBe(false);
      step(p,quietSecondsLeft(p.visit)!+.1);
    }
    expect(p.visit).toBeNull();
    expect([p.x,p.facing,p.stride]).toEqual([481,-1,0]);
    expect(p.ball).toEqual(ball);
    expect(startVisit(p,'listen',{x:350,y:240})).toBe(true);
  });

  it.each(['resting','sleeping'] as const)('holds the %s pose while the user interacts', stage => {
    const p = clearing();
    startVisit(p, stage, p.ball);
    if (stage === 'sleeping') step(p, 11);
    step(p, quietSecondsLeft(p.visit)!-.25);
    const pose = { ...p.visit };
    for (let i = 0; i < 360; i++) fetchStep(p, 1/120, true);
    expect(p.visit).toEqual(pose);
    expect(p.x).toBe(HOME);
    step(p,.5);
    expect(p.visit).toBeNull();
  });

  it('lets a throw interrupt a nap without waiting for the sleeper', () => {
    const p = clearing();
    startVisit(p,'sleeping',p.ball);
    step(p,11);
    expect(p.visit?.stage).toBe('sleeping');
    release(p,180,-230);
    expect(p.phase).toBe('chase');
    expect(quietSecondsLeft(p.visit)).toBeNull();
    expect(startVisit(p,'resting',p.ball)).toBe(false);
    step(p,12);
    expect(p.phase).toBe('rest');
  });

  it.each([88,165,661])('walks to a scent at %s before lowering the muzzle', x => {
    const p = clearing(), target = {x, y:FLOOR-5};
    const ball = {...p.ball};
    expect(startVisit(p,'sniff',target)).toBe(true);
    expect(startVisit(p,'listen',target)).toBe(false);
    step(p,.6);
    expect(p.visit?.stage).toBe('approach');
    expect(p.x).not.toBe(HOME);
    expect(p.stride).toBeGreaterThan(0);
    for (let i=0; i<1200 && p.visit?.stage==='approach'; i++) fetchStep(p,1/120);
    expect(p.visit?.stage).toBe('sniff');
    expect(Math.abs(p.x-p.facing*MOUTH_REACH-x)).toBeLessThan(2);
    const arrived = p.x;
    step(p,3);
    expect(p.visit).toBeNull();
    expect(p.x).toBe(arrived);
    expect(p.ball).toEqual(ball);
  });

  it.each([14,228,530,706])('swats the resting ball at %s and follows the roll', x => {
    for (const bouncy of [false,true]) {
      const p = clearing(bouncy);
      p.ball.x = x;
      const ball = p.ball;
      expect(startVisit(p,'swat',ball)).toBe(true);
      for (let i=0; i<1200 && p.visit?.stage==='approach'; i++) fetchStep(p,1/120);
      expect(p.visit?.stage).toBe('swat');
      expect(Math.abs(ball.vx)).toBe(0);
      step(p,.47);
      expect(ball.x).toBe(x);
      step(p,.03);
      expect(Math.abs(ball.vx)).toBeGreaterThan(0);
      expect(ball.y).toBeLessThan(FLOOR-RADIUS);
      const stages = new Set<string>();
      for (let i=0; i<1500 && p.visit; i++) {
        stages.add(p.visit.stage); fetchStep(p,1/120);
      }
      expect(stages.has('follow')).toBe(true);
      expect(p.visit).toBeNull();
      expect(p.phase).toBe('rest');
      expect(p.ball).toBe(ball);
      expect(ballMoving(ball)).toBe(false);
      expect(Math.abs(ball.x-x)).toBeGreaterThan(8);
    }
  });

  it('stops at the hand without moving home or taking control of a throw', () => {
    const p = clearing();
    startVisit(p,'listen',{x:235,y:FLOOR-60});
    step(p,.85);
    const here = p.x;
    stopVisit(p);
    step(p,1);
    expect(p.x).toBe(here); expect(p.x).not.toBe(HOME);
    startVisit(p,'swat',p.ball);
    release(p,260,-275);
    expect(p.visit).toBeNull();
    expect(startVisit(p,'sniff',p.ball)).toBe(false);
    step(p,12);
    expect(p.phase).toBe('rest'); expect(p.x).toBe(HOME);
  });

  it('keeps the ball rolling if a hand interrupts the follow', () => {
    const p = clearing();
    startVisit(p,'swat',p.ball);
    for (let i=0; i<1200 && !ballMoving(p.ball); i++) fetchStep(p,1/120);
    expect(ballMoving(p.ball)).toBe(true);
    stopVisit(p);
    expect(startVisit(p,'swat',p.ball)).toBe(false);
    const here = p.x, contact = p.ball.x;
    step(p,4);
    expect(p.x).toBe(here); expect(p.ball.x).not.toBe(contact);
    expect(ballMoving(p.ball)).toBe(false);
  });
});

describe('stroking the fur', () => {
  it('responds to accumulated movement, not a stationary pointer or a jump', () => {
    const coat = { level:0, travel:0, last:0 };
    stroke(coat,.2,5); stroke(coat,200,10);
    expect(coat.level).toBe(0);
    for(let n=1;n<=15;n++) stroke(coat,24,25*n);
    expect(coat.level).toBe(1); expect(coat.travel).toBe(360);
    stroke(coat,8,1300); expect(coat.travel).toBe(8);
  });
});
