import { copy } from '../../utils/copy';
import { ballMoving, clamp, clearing, fetchStep, flick, FLOOR, HOME, idleBandit, MOUTH_HEIGHT, MOUTH_REACH, quietSecondsLeft, RADIUS, release, roll, startVisit, stopVisit, stroke, type Sample, type TouchResponse } from '../../utils/play';

// One pose drives Bandit in the clearing.
export function bringBanditToLife() {
  const scene = document.getElementById('scene')!;
  const svg = scene.querySelector('svg')!;
  const quietButton = document.getElementById('quiet') as HTMLButtonElement;
  let napNext = true;
  let lastScent: SVGGraphicsElement | undefined;
  const idle = idleBandit(svg.dataset, move => {
    if (!motion || document.hidden || move === 'tail') return false;
    if (move === 'settle') {
      if (!startVisit(play, napNext ? 'sleeping' : 'resting', restGaze())) return false;
      napNext = !napNext;
      frame = requestAnimationFrame(step);
      return true;
    }
    let spot = { x: play.x < HOME ? 450 + Math.random()*72 : 223 + Math.random()*76, y: FLOOR-62 };
    if (move === 'sniff') {
      const scents = Array.from(svg.querySelectorAll<SVGGraphicsElement>('[data-scent]')).filter(node => node !== lastScent);
      const scent = scents[Math.floor(Math.random()*scents.length)];
      const root = svg.getCTM(), matrix = scent?.getCTM();
      if (!scent || !root || !matrix) return false;
      const box = scent.getBBox();
      spot = new DOMPoint(box.x+box.width*.5, box.y+box.height*.18).matrixTransform(root.inverse().multiply(matrix));
      lastScent = scent;
    }
    if (!startVisit(play, move === 'paw' ? 'swat' : move, spot)) return false;
    frame = requestAnimationFrame(step);
    return true;
  });
  const parts = new Map(Array.from(svg.querySelectorAll<SVGGraphicsElement>('[id]'), node => [node.id, node]));
  const part = (id: string) => parts.get(id)!;
  const line = document.getElementById('pet-line')!;
  const say = (key: keyof typeof copy.den.play) => {
    if (line.textContent !== copy.den.play[key]) line.textContent = copy.den.play[key];
  };
  let play = clearing();
  let motion = false;
  let frame = 0, before = 0, lastInput = 0;
  let quietTimer = 0, stillSince = 0, recline = 0, curl = 0;
  let pointer: number | null = null;
  let hand: Sample | null = null, previousZone = '';
  let samples: Sample[] = [];
  let offsetX = 0, offsetY = 0, contactTravel = 0, tappedNose = false;
  let offeredAt = -1, palm = 0, reach = 0, lastFoot = -1;
  const prints: { node: SVGUseElement; at: number }[] = [];
  const restGaze = () => ({ x: play.x-play.facing*MOUTH_REACH, y: FLOOR-47 });
  let aim = restGaze();
  const head: TouchResponse = { level: 0, travel: 0, last: -1000 };
  const back: TouchResponse = { ...head };
  let push = 0, lookX = 0, lookY = 0, lean = 0, warmth = 0, itch = 0;
  let flip = 1, flop = 0, flopUntil = 0, boopAt = -2000, kickClock = 0;
  let alternate = false;
  const n = (v: number) => Number(v.toFixed(2));
  const pose = (id: string, value: string) => part(id).setAttribute('transform', value);
  const fade = (id: string, value: number) => part(id).setAttribute('opacity', String(n(value)));
  const lerp = (a: number,b: number,k: number) => a+(b-a)*k;

  // The two near legs share the coat outline. Move its control points with the paws.
  const contour = part('coat-contour');
  const restCoat = contour.getAttribute('d')!;
  const skin = restCoat.split(/(-?[\d.]+,-?[\d.]+)/).map(token => {
    if (!token.includes(',')) return token;
    const [x,y] = token.split(',').map(Number) as [number,number];
    const fore = x < 134;
    const weight = fore ? clamp((134-x)/34,0,1)*clamp((y-116)/29,0,1)
      : clamp((x-145)/26,0,1)*clamp((y-103)/32,0,1);
    return weight ? { x,y,fore,weight } : token;
  });

  function limb(x: number,y: number,angle: number,dx = 0,dy = 0): DOMMatrix {
    return new DOMMatrix().translate(x+dx,y+dy).rotate(angle).translate(-x,-y);
  }
  function matrix(id: string,m: DOMMatrix): void {
    pose(id,`matrix(${[m.a,m.b,m.c,m.d,m.e,m.f].join(' ')})`);
  }

  function draw(now: number, dt: number): void {
    const k = motion ? 1-Math.exp(-dt*15) : 1;
    const b = play.ball, phase = play.phase;
    const fetching = phase === 'chase' || phase === 'pounce' || phase === 'carry';
    const interested = phase === 'held' || fetching;
    const v = play.visit, lying = quietSecondsLeft(v) !== null, asleep = v?.stage === 'sleeping';
    const settleRate = motion ? 1-Math.exp(-dt*(lying ? 3.8 : 11)) : 1;
    recline = lerp(recline, Number(lying), settleRate);
    curl = lerp(curl, Number(asleep), settleRate);
    if (Math.abs(recline-Number(lying)) < .003) recline = Number(lying);
    if (Math.abs(curl-Number(asleep)) < .003) curl = Number(asleep);
    // The stretched coat shares the face. The sleeper keeps the original folded limbs.
    const lounge = Math.max(0,recline-curl);
    const fold = recline*(1-lounge);
    const blend = clamp((lounge-.28)/.45,0,1);
    const restInk = blend*blend*(3-2*blend);
    if (v) {
      if (scene.dataset.roam !== v.stage) {
        scene.dataset.roam = v.stage;
        if (v.stage === 'resting' || v.stage === 'sleeping') say(v.stage);
        if (v.stage === 'sniff' || v.stage === 'listen') svg.dataset.idle = v.stage;
        else delete svg.dataset.idle;
      }
    } else if (scene.hasAttribute('data-roam')) {
      const wasQuiet = scene.dataset.roam === 'resting' || scene.dataset.roam === 'sleeping';
      delete scene.dataset.roam;
      delete svg.dataset.idle;
      if (wasQuiet && (line.textContent === copy.den.play.resting || line.textContent === copy.den.play.sleeping)) say('idle');
    }
    const label = asleep ? copy.den.wakeButton : lying ? copy.den.napButton : copy.den.restButton;
    if (quietButton.textContent !== label) quietButton.textContent = label;
    const busy = phase !== 'rest' || ballMoving(b) || pointer !== null;
    if (quietButton.disabled !== busy) quietButton.disabled = busy;
    const target = v?.action === 'listen' ? { x: v.goal-v.facing*(MOUTH_REACH+30), y: v.target.y }
      : v?.target ?? (interested && phase !== 'carry' ? b : aim);
    const snout = play.x - MOUTH_REACH*play.facing;
    const closeBall = phase === 'held' && Math.hypot(target.x-snout, target.y-(FLOOR-47)) < 100;
    reach = lerp(reach,closeBall ? 1 : 0,k);
    const targetX = clamp((target.x-snout)*play.facing/110,-1,1);
    const targetY = clamp((target.y-(FLOOR-47))/84,-1,1);
    lookX = lerp(lookX,targetX,k); lookY = lerp(lookY,targetY,k);
    warmth = lerp(warmth,head.level,k); itch = lerp(itch,back.level,k);
    lean = lerp(lean,push,k);
    flop = lerp(flop,now < flopUntil ? 1 : 0,k*.8);
    flip = lerp(flip,play.facing, motion ? Math.min(1,dt*22) : 1);
    const speed = clamp(Math.abs(play.speed)/200,0,1);
    const t = motion ? now/1000 : 0;
    const gait = motion ? Math.sin(play.stride) * (v ? Math.min(.88,speed*2.5) : speed) : 0;
    const bound = motion ? Math.abs(Math.cos(play.stride))*speed*(v ? .45 : 1) : 0;
    const sniff = v?.stage === 'sniff' ? Math.sin(Math.PI*v.age/2.5)**.7 * clamp((target.y-FLOOR+53)/41,0,1) : 0;
    const swatAge = v?.stage === 'swat' ? v.age : 0;
    const windup = Math.sin(Math.PI*clamp(swatAge/.30,0,1));
    const swipe = Math.sin(Math.PI*clamp((swatAge-.30)/.36,0,1));
    const leap = phase === 'pounce' ? Math.sin(Math.PI*clamp(play.age/.32,0,1)) : 0;
    const scoop = phase === 'pounce' ? clamp(play.age/.32,0,1)**2 : 0;
    const brace = (phase === 'chase' ? Math.max(0,1-play.age/.18) : 0) + (closeBall ? .55 : 0);
    const sneeze = motion ? Math.max(0,1-(now-boopAt)/620)*Math.sin((now-boopAt)*.031) : 0;
    const kick = motion ? Math.sin(kickClock) * itch : itch*.45;
    if (!hand && offeredAt >= 0 && now-offeredAt > 1700) offeredAt = -1;
    const wantsPaw = !lying && (phase === 'rest' || phase === 'drop') && flop < .3 && offeredAt >= 0 && (!motion || now-offeredAt > 350);
    palm = lerp(palm, wantsPaw ? 1 : 0, k);
    if (wantsPaw && palm > .7) say('palm');
    const closed = clamp(warmth*.98 + itch*.71 + flop*.42 + Math.abs(sneeze)*.6 + curl, 0,1);
    if (scene.dataset.fetch !== phase) {
      scene.dataset.fetch = phase;
      for (const id of ['bandit','scratch','offer']) {
        (document.getElementById(id) as HTMLButtonElement).disabled = phase !== 'rest' && phase !== 'drop';
      }
    }
    const mood = flop>.55 ? 'belly' : palm>.58 ? 'palm' : itch>.12 ? 'scratch' : warmth>.12 ? 'rub' : 'watch';
    if (scene.dataset.pet !== mood) scene.dataset.pet = mood;
    pose('pet-position',`translate(${n(play.x-HOME)} 0)`);
    pose('pet-facing',`scale(${n(flip)} 1)`);
    pose('pet-shadow',`translate(${n(-5.38*lounge)} ${n(2-1.5*lounge)}) scale(${n(1+.217*lounge-.22*leap-.10*bound)} ${n(1-.2*lounge)})`);
    fade('pet-shadow',.27-.04*lounge);
    pose('pet-lift',`translate(0 ${n(-9*bound-25*leap+7*brace+8*scoop)})`);
    pose('pet-body',`translate(${n(-2*palm)} ${n(4*flop+17*fold)}) rotate(${n(-3*speed-3*gait-12*scoop-12*flop+itch*2)} 0 -25) scale(1 ${n(1-.07*brace-.10*scoop-.19*flop-.04*fold)})`);
    part('paws-forward').style.display = restInk > 0 ? 'inline' : 'none';
    part('pet-coat').style.display = restInk < 1 ? '' : 'none';
    fade('paws-forward',restInk);
    fade('pet-coat',1-restInk);
    pose('paws-forward',`translate(0 ${n(-20*fold)})`);
    pose('head-mount',`translate(${n(73+5*lounge)} ${n(111+4*lounge)}) rotate(${n(10-5*lounge)})`);
    pose('pet-coat',`rotate(${n(-itch*2)} 171 114)`);
    const headSide = clamp(((aim.x-play.x)*play.facing+50)/34,-1,1);
    const tilt = -lookY*5 + lean*9*warmth + warmth*(4+6*headSide) - 6*scoop + 3*gait - flop*17 + palm*7 + sneeze*10 - sniff*23 - swipe*7 + 8*fold - 19*curl;
    pose('pet-head',`translate(${n(lookX*2+lean*3*warmth+18*curl)} ${n(lookY*2-warmth*3+6*scoop+itch*2+sniff*10-8*fold+4*curl)}) rotate(${n(tilt)} 6 11)`);
    pose('pet-gaze',`translate(${n(lookX*1.8)} ${n(lookY*1.3)})`);
    pose('pet-blink',`translate(0 -7) scale(1 ${n(1-.78*closed)}) translate(0 7)`);
    fade('pet-blink',clamp((.87-closed)/.28,0,1));
    fade('fetch-brows',interested && phase!=='carry' ? 1-closed : 0);
    fade('happy-eyes',clamp((closed-.52)/.35,0,1)*(1-curl));
    fade('sleep-eyes',curl);
    part('pet-smile').setAttribute('d',`M-48 12q3 ${n(5+3*closed+palm)} 10 ${n(4-closed*2)}`);
    // Both ends of each ear stay on the head as its tip moves.
    const left = warmth*(.18-.07*headSide) + itch*.12 + gait*.06 - lookX*.06 + curl*.16;
    const right = -warmth*(.18+.07*headSide) - itch*.12 - gait*.06 - lookX*.06 - curl*.14;
    pose('ear-left',`matrix(${1+left*10/17} 0 ${left} 1 ${left*(22+330/17)} 0)`);
    pose('ear-right',`matrix(${1-right*4/7} 0 ${right} 1 ${right*(36+36/7)} 0)`);
    const tail = -itch*14+kick*6+8*gait-8*leap-3*flop-5*palm+reach*Math.sin(t*13)*7-6*sniff-7*windup+6*swipe;
    pose('pet-tail',`translate(189 109) rotate(${n(tail+14*recline+14*curl)}) scale(${n(1-.91*curl)} 1) translate(-189 -109)`);
    fade('pet-tail',(1-restInk)*(1-clamp((curl-.48)/.34,0,1)));
    pose('wrapped-tail',`translate(192 110) scale(${n(.1+.9*curl)} 1) translate(-192 -110)`);
    fade('wrapped-tail',clamp((curl-.27)/.37,0,1));

    const handLift = palm*clamp(24-targetY*10,15,34);
    const fore = limb(106,125,26*gait+24*leap+19*flop+26*reach+handLift+18*swipe-9*windup+14*recline,
      -23*palm-24*reach-3*leap-19*swipe+3*windup-15*recline+16*curl, 2*palm-3*flop-10*windup-11*recline);
    const hind = limb(183,115,-30*gait-24*leap-56*flop-15*itch+kick*29+29*recline, -3*recline,-14*recline);
    matrix('leg-near-front',fore);
    matrix('paw-target',fore);
    matrix('leg-near-hind',hind);
    matrix('leg-far-front',limb(123,118,-30*gait+36*leap+27*flop+20*reach+19*recline,-9*reach-9*recline,-7*recline));
    matrix('leg-far-hind',limb(196,112,30*gait-22*leap-46*flop+9*recline,-13*recline,-13*recline));
    const flex = !fore.isIdentity || !hind.isIdentity;
    const outline = flex ? skin.map(node => {
      if (typeof node==='string') return node;
      const {x,y,weight} = node, m = node.fore ? fore : hind;
      return `${n(x+weight*((m.a-1)*x+m.c*y+m.e))},${n(y+weight*(m.b*x+(m.d-1)*y+m.f))}`;
    }).join('') : restCoat;
    if (contour.getAttribute('d')!==outline) contour.setAttribute('d',outline);
    fade('belly-patch',flop);
    fade('hip-crease',1-clamp(Math.abs(kick)+flop+speed,0,1));
    const delight = clamp((Math.max(warmth,itch)-.65)*2.5,0,1);
    fade('pet-delight',delight);
    const contact = Math.max(head.last,back.last);
    const touch = hand && !interested && (previousZone==='head' || previousZone==='back');
    fade('fur-touch',touch ? clamp(1-(now-contact)/190,0,1)*Math.min(1,warmth+itch) : 0);
    if (touch) pose('fur-touch',`translate(${n(aim.x)} ${n(aim.y-3)}) rotate(${n(lean*30)})`);
    pose('pet-delight',`translate(${n(lean*5)} ${n(4*Math.sin(t*4)-6*delight)})`);
    pose('play-ball',`translate(${n(b.x)} ${n(b.y)})`);
    pose('ball-spin',`rotate(${n(b.spin)}) scale(${n(1 + .13*Number(phase==='held'))})`);
    const height = clamp((FLOOR-b.y-RADIUS)/230,0,1);
    pose('ball-shadow',`translate(${n(b.x)} ${FLOOR+1}) scale(${n(1-height*.65)} 1)`);
    fade('ball-shadow',.37-height*.24);
    const foot = Math.floor(play.stride/Math.PI);
    if (motion && fetching && speed>.45 && foot!==lastFoot && prints.length<14) {
      const node = document.createElementNS('http://www.w3.org/2000/svg','use');
      node.setAttribute('href','#paw-mark');
      node.setAttribute('transform',`translate(${n(play.x+(foot%2?11:-26)*play.facing)} ${FLOOR+(foot%2?4:-2)}) rotate(${-72*play.facing})`);
      part('pawprints').append(node); prints.push({node,at:now}); lastFoot = foot;
    }
    for (let i=prints.length-1;i>=0;i--) {
      const mark = prints[i]!;
      const opacity = .45*(1-(now-mark.at)/1200);
      if (opacity<=0) { mark.node.remove(); prints.splice(i,1); }
      else mark.node.setAttribute('opacity',String(n(opacity)));
    }
  }

  // Keep one timer instead of repainting a motionless animal on every frame.
  function stopQuietTimer(): void {
    if (!quietTimer) return;
    clearTimeout(quietTimer);
    quietTimer = 0;
    const left = quietSecondsLeft(play.visit);
    if (play.visit && left !== null) play.visit.age += Math.min(left,(performance.now()-stillSince)/1000);
  }
  function resume(): void {
    if (!motion || document.hidden) return;
    if (quietSecondsLeft(play.visit) === null) idle(true);
    else if (!frame) frame = requestAnimationFrame(step);
  }

  function step(now: number): void {
    frame = 0;
    if (document.hidden) return;
    const dt = before ? clamp((now-before)/1000,0,.05) : 1/60;
    before = now;
    for (const response of [head,back]) if (now-response.last > 120) response.level *= Math.exp(-dt*2.9);
    if (now-lastInput > 150) push *= Math.exp(-dt*7);
    kickClock += dt * (13+10*back.level);
    const oldPhase = play.phase, visit = play.visit;
    if (oldPhase === 'held' && now-(samples.at(-1)?.at ?? now)>110 && part('throw-guide').getAttribute('d')) {
      part('throw-guide').setAttribute('d','');
    }
    if (motion) {
      // Small steps keep catches and bounces stable on slow displays.
      const steps = Math.ceil(dt*120) || 1;
      for (let i=0;i<steps;i++) fetchStep(play,dt/steps);
    }
    if (visit && !play.visit) aim = visit.action === 'swat' ? { ...play.ball } : restGaze();
    if (play.phase !== oldPhase) {
      if (play.phase === 'carry') say('carry');
      if (play.phase === 'drop') say('drop');
    }
    draw(now,dt);
    const left = quietSecondsLeft(play.visit);
    if (motion && left !== null && left > 0 && recline === 1 && curl === Number(play.visit?.stage === 'sleeping')) {
      before = 0;
      stillSince = performance.now();
      quietTimer = window.setTimeout(() => {
        stopQuietTimer();
        resume();
      }, Math.ceil(left*1000));
    } else if (motion && (recline > 0 || play.visit || ballMoving(play.ball) || play.phase!=='rest' || Math.abs(flip-play.facing)>.01 || now<flopUntil+650 || now-lastInput<2600)) frame = requestAnimationFrame(step);
    else {
      before = 0;
      idle(motion && pointer === null && offeredAt < 0 && play.phase === 'rest');
    }
  }
  function wake(): void {
    stopQuietTimer();
    stopVisit(play);
    idle(false);
    lastInput = performance.now();
    if (!frame && !document.hidden) frame = requestAnimationFrame(step);
  }
  function settle(keepPlace = false): void {
    stopQuietTimer();
    if (frame) cancelAnimationFrame(frame);
    frame = before = 0; offeredAt = -1; palm = reach = 0; lastFoot = -1;
    part('pawprints').replaceChildren(); prints.length = 0;
    if (pointer !== null && svg.hasPointerCapture(pointer)) svg.releasePointerCapture(pointer);
    pointer = null; hand = null; samples = []; previousZone = '';
    if (keepPlace && play.phase === 'rest') {
      if (quietSecondsLeft(play.visit) === null) stopVisit(play);
      Object.assign(play.ball, { y: FLOOR-RADIUS, vx: 0, vy: 0 });
    } else play = clearing(play.bouncy);
    head.level = back.level = head.travel = back.travel = 0;
    flopUntil = flop = itch = warmth = push = lean = 0; flip = play.facing;
    aim = restGaze(); lookX = lookY = 0;
    part('throw-guide').setAttribute('d','');
    idle(false);
    recline = Number(quietSecondsLeft(play.visit) !== null);
    curl = Number(play.visit?.stage === 'sleeping');
    draw(performance.now(),1);
    resume();
  }
  function toss(vx: number, vy: number): void {
    offeredAt = -1;
    part('throw-guide').setAttribute('d','');
    if (!motion) { settle(); say('drop'); return; }
    release(play,vx,vy); say('chase'); wake();
  }
  function point(e: PointerEvent): Sample | null {
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
    return { x:p.x, y:p.y, at: performance.now() };
  }
  function zoneOf(target: Element | null): string { return target?.closest('[data-zone]')?.getAttribute('data-zone') ?? ''; }
  function caress(zone: string, distance: number, dx: number, at: number): void {
    if (play.phase !== 'rest' && play.phase !== 'drop') return;
    const response = zone==='head' ? head : back;
    stroke(response,distance,at);
    if (response.last !== at) return;
    offeredAt = -1;
    push = clamp(dx/8,-1,1);
    if (zone === 'head') say(head.level>.78 ? 'melt' : 'head');
    else if (at < flopUntil) { flopUntil = at+2400; say('belly'); }
    else if (back.travel>=300) { flopUntil = at+3000; say('flop'); }
    else say('back');
    wake();
  }
  function guide(at: number): void {
    const [vx,vy] = flick(samples,at);
    const trace = {...play.ball,vx,vy};
    const path = [`M${n(trace.x)} ${n(trace.y)}`];
    for (let i=0;i<24;i++) { roll(trace,1/60,play.bouncy); path.push(`L${n(trace.x)} ${n(trace.y)}`); }
    part('throw-guide').setAttribute('d',path.join(' '));
  }
  function move(e: PointerEvent): void {
    if (!e.isPrimary || (pointer!==null && e.pointerId!==pointer)) return;
    // Let the pointer cross the scenery without calling him away from a scent.
    if (play.visit && pointer === null && !zoneOf(e.target as Element)) return;
    const p = point(e); if (!p) return;
    aim = p;
    if (play.phase==='held' && e.pointerId===pointer) {
      play.ball.x = clamp(p.x+offsetX,RADIUS,720-RADIUS);
      play.ball.y = clamp(p.y+offsetY,RADIUS,FLOOR-RADIUS);
      samples = samples.filter(s=>p.at-s.at<=115);
      samples.push({...p, x:play.ball.x, y:play.ball.y});
      if (Math.abs(play.ball.x-play.x)>55) play.facing = play.ball.x<play.x ? 1 : -1;
      if (Math.hypot(play.ball.x-(play.x-play.facing*MOUTH_REACH),play.ball.y-(FLOOR-47))<100) say('tease');
      else say('held');
      guide(p.at);
    } else {
      const node = pointer===null ? e.target as Element : document.elementFromPoint(e.clientX,e.clientY);
      const raw = zoneOf(node);
      const zone = raw==='nose' ? 'head' : raw;
      const travel = hand ? Math.hypot(p.x-hand.x,p.y-hand.y) : 0;
      if (pointer!==null) contactTravel += travel;
      if (zone === 'paw' && play.visit?.stage !== 'sleeping') {
        if (previousZone!=='paw' || (travel>10 && palm<.4)) offeredAt=p.at;
      } else offeredAt=-1;
      if (hand && p.at-hand.at<220 && zone===previousZone && (zone==='head'||zone==='back')) {
        caress(zone,travel,p.x-hand.x,p.at);
      }
      previousZone = zone;
    }
    hand = p;
    // A passing pointer does not wake a sleeper. A stroke or tap does.
    if (quietSecondsLeft(play.visit) === null || (zoneOf(e.target as Element) === 'paw' && play.visit?.stage === 'resting')) wake();
  }
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button!==0 || pointer!==null) return;
    const zone = zoneOf(e.target as Element), p = point(e);
    if (!zone || !p) return;
    e.preventDefault(); pointer=e.pointerId; svg.setPointerCapture(pointer);
    previousZone=zone==='nose'?'head':zone; hand=aim=p; contactTravel=0; tappedNose=zone==='nose';
    offeredAt=zone==='paw'?p.at:-1;
    if (zone==='ball') {
      play.phase='held'; play.age=play.speed=0;
      offsetX=play.ball.x-p.x; offsetY=play.ball.y-p.y;
      samples=[{ x:play.ball.x, y:play.ball.y, at:p.at }];
      flopUntil=0; head.level=back.level=0; say('held');
    }
    wake();
  });
  svg.addEventListener('pointerup', e => {
    if (pointer!==e.pointerId) return;
    const p=point(e);
    if (play.phase==='held') {
      if (p && hand && (p.x!==hand.x || p.y!==hand.y)) move(e);
      const velocity=flick(samples,performance.now());
      pointer=null; toss(...velocity);
    } else {
      pointer=null;
      offeredAt=-1;
      if (p && contactTravel<4 && previousZone==='head') {
        if (tappedNose) { boopAt=p.at; say('boop'); wake(); }
        else caress('head',24,1,p.at);
      }
    }
    hand=null; previousZone=''; wake();
  });
  function cancelGrab(e: PointerEvent): void {
    if (pointer!==e.pointerId) return;
    settle(); say('idle');
  }
  svg.addEventListener('pointercancel',cancelGrab);
  svg.addEventListener('lostpointercapture',cancelGrab);
  svg.addEventListener('pointerleave',()=>{
    if (pointer!==null) return;
    offeredAt=-1; hand=null; previousZone=''; aim=restGaze();
    if (!play.visit) wake();
  });
  for (const [id,zone] of [['bandit','head'],['scratch','back']] as const) {
    document.getElementById(id)!.addEventListener('click',()=>caress(zone,62,5,performance.now()));
  }
  document.getElementById('offer')!.addEventListener('click',()=>{
    if ((play.phase!=='rest' && play.phase!=='drop')) return;
    hand=null; previousZone='';
    flopUntil=0; aim={x:play.x-85*play.facing,y:FLOOR-18}; offeredAt=performance.now()-400;
    say('palm'); wake();
  });
  quietButton.addEventListener('click', () => {
    if (pointer !== null || play.phase !== 'rest' || ballMoving(play.ball)) return;
    const prior = play.visit?.stage;
    wake();
    if (prior === 'sleeping') return;
    hand = null; offeredAt = -1; previousZone = '';
    head.level = back.level = head.travel = back.travel = flopUntil = 0;
    aim = restGaze();
    startVisit(play, prior === 'resting' ? 'sleeping' : 'resting', aim);
    if (play.visit && prior === 'resting') { play.visit.stage = 'sleeping'; play.visit.age = 0; }
  });
  document.getElementById('toss')!.addEventListener('click',()=>{
    if (pointer!==null) return;
    const left = alternate; alternate=!alternate;
    play.ball.x=left ? HOME+78 : HOME-78; play.ball.y=FLOOR-MOUTH_HEIGHT-30;
    flopUntil=0; head.level=back.level=0;
    toss(left ? -420 : 420,-385);
  });
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) {
      settle(true);
      if (quietSecondsLeft(play.visit) === null) say('idle');
    }
    else resume();
  });
  window.addEventListener('blur',()=>{ if (pointer!==null) { settle(); say('idle'); } });
  settle();
  say('idle');
  return {
    setMotion(on: boolean) {
      if (motion===on) return;
      const inPlay=play.phase!=='rest'; motion=on; settle(true);
      if (quietSecondsLeft(play.visit) === null) say(inPlay?'drop':'idle');
    },
    setBall(bouncy: boolean) {
      play.bouncy=bouncy;
      for (const id of ['field-skin','mouth-skin']) part(id).setAttribute('href',bouncy?'#art-toy-ball':'#yarn-ball');
    },
  };
}
