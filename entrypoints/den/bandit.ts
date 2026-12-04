import type { CareCue, SceneBox } from '../../utils/shop';
import { copy } from '../../utils/copy';
import { ballMoving, clamp, clearing, fetchStep, flick, FLOOR, HOME, idleBandit, LOFT_RAMP, MOUTH_HEIGHT, MOUTH_REACH, placeBall, quietSecondsLeft, RADIUS, release, roll, startVisit, stopVisit, stroke, walkingPaw, type Sample, type TouchResponse } from '../../utils/play';

// One pose drives Bandit in the clearing.
export function bringBanditToLife(onCare: (id: string) => Promise<boolean>) {
  const scene = document.getElementById('scene')!;
  const svg = scene.querySelector('svg')!;
  const quietButton = document.getElementById('quiet') as HTMLButtonElement;
  let napNext = true;
  let trustyRest: { id: string; cue: CareCue } | undefined;
  let joyful = false;
  let hasBall = false, userFetch = false;
  let elevation = 0;
  let activity: { id: string; cue: CareCue; arrivalX: number; contacted: boolean; confirmed: boolean; shared: boolean } | undefined;
  let lastScent: SVGGraphicsElement | undefined;
  const idle = idleBandit(svg.dataset, move => {
    if (!motion || document.hidden || move === 'tail') return false;
    if (move === 'paw' && !hasBall) move = 'sniff';
    if (move === 'settle') {
      if (joyful && napNext && trustyRest && perform(trustyRest.id, trustyRest.cue, false)) {
        napNext = false;
        return true;
      }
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
  let play = clearing();
  let motion = false;
  let frame = 0, before = 0, lastInput = 0, lastContact = -Infinity;
  const reacting = (now: number) => now-lastContact < 2100;
  const keepsPose = () => {
    const stage = play.visit?.stage;
    return stage && stage !== 'approach' && stage !== 'follow' && stage !== 'return';
  };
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

  const rampHeight = (x: number) => {
    const { foot, start, top, rise, height } = LOFT_RAMP;
    return clamp((x-foot)/(start-foot),0,1)*rise + clamp((x-start)/(top-start),0,1)*(height-rise);
  };
  const floorHeight = (x: number) => {
    if (!activity) return 0;
    if (activity.id === 'exp-loft') return rampHeight(x);
    const depth = 1-clamp(Math.abs(play.x-activity.arrivalX)/113,0,1);
    return (FLOOR-(activity.cue.floor ?? FLOOR))*depth;
  };
  function showActivity(now: number, dt: number): number {
    const v = play.visit, act = activity;
    const arrived = act && v && v.stage !== 'approach' && v.stage !== 'return';
    if (arrived && !act.contacted) {
      act.contacted = true;
      void (act.shared ? onCare(act.id) : Promise.resolve(true)).then(ok => {
        if (activity !== act || !ok) return;
        act.confirmed = true;
        if (!motion) draw(performance.now(), 1/60);
      });
    }
    const id = arrived && act.confirmed ? act.id : '';
    if (id && scene.dataset.care !== id) scene.dataset.care = id;
    if (!id && scene.dataset.care) delete scene.dataset.care;
    const lift = floorHeight(play.x);
    elevation = motion ? lerp(elevation, lift, 1-Math.exp(-dt*17)) : lift;
    const shove = id === 'toy-tube' ? motion ? Math.sin(Math.PI*clamp((v!.age-.46)/1.5,0,1)) : .66 : 0;
    pose('tube-spin', `translate(${n(shove*17)} 0) rotate(${n(shove*32)})`);
    pose('tube-shadow', `translate(${n(shove*17)} 0)`);
    const bite = id.startsWith('snack-') ? Math.sin(now*.022)**2 : 0;
    const treat = part('offered-treat');
    if (id.startsWith('snack-')) {
      treat.setAttribute('href', id === 'snack-jam' ? '#art-jam-bite' : id === 'snack-cake' ? '#art-cake-bite' : '#art-' + id);
      fade('offered-treat', !motion ? 0 : Math.max(0,1-(v!.age-.8)*.95));
      pose('offered-treat', `translate(0 ${n(bite*1.5)}) scale(${n(1-Math.min(.7,v!.age*.3))})`);
    } else fade('offered-treat',0);
    if (id.startsWith('trink-')) {
      const [x,y] = act!.cue.target!;
      pose('trinket-show', `translate(${x} ${y-6})`);
      part('held-trinket').setAttribute('href', '#art-' + id);
    }
    return bite;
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
        if (v.stage === 'sniff' || v.stage === 'listen') svg.dataset.idle = v.stage;
        else delete svg.dataset.idle;
      }
    } else if (scene.hasAttribute('data-roam')) {
      delete scene.dataset.roam;
      delete svg.dataset.idle;
    }
    const bite = showActivity(now, dt);
    const label = asleep ? copy.den.wakeButton : lying ? copy.den.napButton : copy.den.restButton;
    if (quietButton.textContent !== label) quietButton.textContent = label;
    const busy = phase !== 'rest' || ballMoving(b) || pointer !== null;
    if (quietButton.disabled !== busy) quietButton.disabled = busy;
    const target = lying && reacting(now) ? aim : v?.action === 'listen' || v?.stage === 'return' ? { x: v.goal-v.facing*(MOUTH_REACH+30), y: v.target.y }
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
    const walking = motion && (phase === 'rest' || phase === 'carry') ? clamp(Math.abs(play.speed)/46,0,1) : 0;
    const gait = motion ? Math.sin(play.stride)*speed*(1-walking) : 0;
    const weightShift = walking*Math.cos(play.stride*2);
    const bound = motion ? Math.abs(Math.cos(play.stride))*speed*(1-walking) : 0;
    const sniff = v?.stage === 'sniff' ? Math.sin(Math.PI*v.age/2.5)**.7 * clamp((target.y-FLOOR+53)/41,0,1) : 0;
    const swatAge = v?.stage === 'swat' ? v.age : 0;
    const windup = Math.sin(Math.PI*clamp(swatAge/.30,0,1));
    const tap = v?.stage === 'inspect' && activity?.id.startsWith('toy-')
      ? Math.sin(Math.PI*clamp((v.age-.24)/.8,0,1)) : 0;
    const swipe = Math.sin(Math.PI*clamp((swatAge-.30)/.36,0,1)) + tap;
    const leap = phase === 'pounce' ? Math.sin(Math.PI*clamp(play.age/.32,0,1)) : 0;
    const scoop = phase === 'pounce' ? clamp(play.age/.32,0,1)**2 : 0;
    const brace = (phase === 'chase' ? Math.max(0,1-play.age/.18) : 0) + (closeBall ? .55 : 0);
    const noseTwitch = now-boopAt < 620;
    const sneeze = noseTwitch ? (motion ? Math.max(0,1-(now-boopAt)/620)*Math.sin((now-boopAt)*.031) : .34)*(asleep ? .29 : 1) : 0;
    const kick = motion ? Math.sin(kickClock) * itch : itch*.45;
    if (!hand && offeredAt >= 0 && now-offeredAt > 1700) offeredAt = -1;
    const wantsPaw = (phase === 'rest' || phase === 'drop') && offeredAt >= 0 && (!motion || now-offeredAt > 350);
    palm = lerp(palm, wantsPaw ? 1 : 0, k);
    const closed = clamp(warmth*.98 + itch*.71 + flop*.42 + Math.abs(sneeze)*.6 + curl, 0,1);
    if (scene.dataset.fetch !== phase) {
      scene.dataset.fetch = phase;
      for (const id of ['bandit','scratch','offer']) {
        (document.getElementById(id) as HTMLButtonElement).disabled = phase !== 'rest' && phase !== 'drop';
      }
    }
    const mood = flop>.55 ? 'belly' : palm>.58 ? 'palm' : itch>.12 ? 'scratch' : warmth>.12 ? 'rub' : 'watch';
    if (scene.dataset.pet !== mood) scene.dataset.pet = mood;
    pose('pet-position',`translate(${n(play.x-HOME)} ${n(-elevation)})`);
    const facingScale = Math.sign(flip || play.facing)*Math.max(.62,Math.abs(flip));
    const depthScale = 1-clamp(elevation/LOFT_RAMP.height,0,1)*.21;
    pose('pet-facing',`scale(${n(facingScale*depthScale)} ${n(depthScale)})`);
    pose('pet-shadow',`translate(${n(-5.38*lounge)} ${n(2-1.5*lounge)}) scale(${n(1+.217*lounge-.22*leap-.10*bound)} ${n(1-.2*lounge)})`);
    fade('pet-shadow',.27-.04*lounge);
    const bob = 1.85*weightShift;
    pose('pet-lift',`translate(0 ${n(bob-9*bound-25*leap+7*brace+8*scoop)})`);
    pose('pet-body',`translate(${n(-2*palm)} ${n(4*flop+17*fold)}) rotate(${n(-3*speed*(1-walking)-3*gait-12*scoop-12*flop+itch*2)} 0 -25) scale(1 ${n(1-.07*brace-.10*scoop-.19*flop-.04*fold)})`);
    part('paws-forward').style.display = restInk > 0 ? 'inline' : 'none';
    part('pet-coat').style.display = restInk < 1 ? '' : 'none';
    fade('paws-forward',restInk);
    fade('pet-coat',1-restInk);
    pose('paws-forward',`translate(0 ${n(-20*fold)})`);
    pose('rest-far-paw',`rotate(${n(7*palm + itch*(2+kick*2))} 101 130)`);
    pose('head-mount',`translate(${n(73+5*lounge)} ${n(111+4*lounge)}) rotate(${n(10-5*lounge)})`);
    pose('pet-coat',`rotate(${n(-itch*2)} 171 114)`);
    const headSide = clamp(((aim.x-play.x)*play.facing+50)/34,-1,1);
    const tilt = -lookY*5 + lean*9*warmth + warmth*(4+6*headSide) - 6*scoop + 3*gait + 2.4*weightShift + bite*5 - flop*17 + palm*7 + sneeze*10 - sniff*23 - swipe*7 + 8*fold - 19*curl;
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
    const tail = -itch*14+kick*6+8*gait+4*walking*Math.sin(play.stride-.5)-8*leap-3*flop-5*palm+reach*Math.sin(t*13)*7-6*sniff-7*windup+6*swipe;
    pose('pet-tail',`translate(189 109) rotate(${n(tail+14*recline+14*curl)}) scale(${n(1-.91*curl)} 1) translate(-189 -109)`);
    fade('pet-tail',(1-restInk)*(1-clamp((curl-.48)/.34,0,1)));
    pose('wrapped-tail',`translate(192 110) scale(${n(.1+.9*curl)} 1) translate(-192 -110)`);
    fade('wrapped-tail',clamp((curl-.27)/.37,0,1));

    const offeredPaw = palm*(1-.91*curl);
    const handLift = offeredPaw*clamp(24-targetY*10,15,34);
    const shoe = (step: number, jointY: number, footX: number, footY: number) => {
      const paw = walkingPaw(play.stride, step);
      const reach = walking*paw.x;
      const footWorldX = play.x + play.facing*((footX-133)*.84+reach)*depthScale;
      const slope = activity?.id === 'exp-loft' ? elevation-rampHeight(footWorldX) : 0;
      const x = reach/.84, y = (-walking*paw.lift-bob+slope)/.84;
      const height = footY-jointY;
      return new DOMMatrix([1, 0, x/height, 1+y/height, -x*jointY/height, -y*jointY/height]);
    };
    const fore = walking > 0 ? shoe(0,115,65,164) : limb(106,125,26*gait+24*leap+19*flop+26*reach+handLift+18*swipe-9*windup+14*recline,
      -23*offeredPaw-24*reach-3*leap-19*swipe+3*windup-15*recline+16*curl, 2*offeredPaw-3*flop-10*windup-11*recline);
    const hind = walking > 0 ? shoe(.25,109,177,160) : limb(183,115,-30*gait-24*leap-56*flop-15*itch+kick*29+29*recline, -3*recline,-14*recline);
    matrix('leg-near-front',fore);
    matrix('paw-target',fore);
    matrix('leg-near-hind',hind);
    matrix('leg-far-front',walking > 0 ? shoe(.5,112,113,155) : limb(123,118,-30*gait+36*leap+27*flop+20*reach+19*recline,-9*reach-9*recline,-7*recline));
    matrix('leg-far-hind',walking > 0 ? shoe(.75,108,211,152) : limb(196,112,30*gait-22*leap-46*flop+9*recline,-13*recline,-13*recline));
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
    fade('pet-delight',Math.max(delight, bite*.58));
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
      const pauseVisit = reacting(now) || pointer !== null;
      for (let i=0;i<steps;i++) fetchStep(play,dt/steps,pauseVisit);
    }
    if (visit && !play.visit) activity = undefined;
    if (visit && !play.visit) aim = visit.action === 'swat' ? { ...play.ball } : restGaze();
    if (oldPhase !== 'drop' && play.phase === 'drop') {
      if (userFetch) void onCare('toy-ball');
      userFetch = false;
    }
    draw(now,dt);
    const left = quietSecondsLeft(play.visit);
    if (motion && left !== null && left > 0 && !reacting(now) && recline === 1 && curl === Number(play.visit?.stage === 'sleeping')) {
      before = 0;
      if (pointer === null) {
        stillSince = performance.now();
        quietTimer = window.setTimeout(() => {
          stopQuietTimer();
          resume();
        }, Math.ceil(left*1000));
      }
    } else if (motion && (elevation > .1 || recline > 0 || play.visit || ballMoving(play.ball) || play.phase!=='rest' || Math.abs(flip-play.facing)>.01 || now<flopUntil+650 || now-lastInput<2600)) frame = requestAnimationFrame(step);
    else {
      before = 0;
      idle(motion && pointer === null && offeredAt < 0 && play.phase === 'rest');
    }
  }
  function renderInput(): void {
    idle(false);
    lastInput = performance.now();
    if (!frame && !document.hidden) frame = requestAnimationFrame(step);
  }
  function wake(): void {
    stopQuietTimer();
    stopVisit(play);
    activity = undefined;
    lastContact = -Infinity;
    renderInput();
  }
  function react(): void {
    if (!keepsPose()) wake();
    else {
      stopQuietTimer();
      renderInput();
    }
    lastContact = lastInput;
  }
  function settle(keepPlace = false): void {
    stopQuietTimer();
    if (frame) cancelAnimationFrame(frame);
    if (!keepPlace || quietSecondsLeft(play.visit) === null) activity = undefined;
    userFetch = false;
    frame = before = 0; offeredAt = -1; palm = reach = 0; lastFoot = -1; lastContact = -Infinity;
    part('pawprints').replaceChildren(); prints.length = 0;
    if (pointer !== null && svg.hasPointerCapture(pointer)) svg.releasePointerCapture(pointer);
    pointer = null; hand = null; samples = []; previousZone = '';
    if (keepPlace && play.phase === 'rest') {
      if (quietSecondsLeft(play.visit) === null) stopVisit(play);
      Object.assign(play.ball, { y: FLOOR-RADIUS, vx: 0, vy: 0 });
    } else play = clearing(play.bouncy, play.obstacles);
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
    if (!hasBall) return;
    if (!motion) { settle(); void onCare('toy-ball'); return; }
    userFetch = true;
    release(play,vx,vy); wake();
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
    if (response.travel >= 55) void onCare('pet');
    if (at < flopUntil) flopUntil = at+2400;
    else if (zone === 'back' && !keepsPose() && back.travel >= 300) flopUntil = at+3000;
    react();
  }
  function guide(at: number): void {
    const [vx,vy] = flick(samples,at);
    const trace = {...play.ball,vx,vy};
    const path = [`M${n(trace.x)} ${n(trace.y)}`];
    for (let i=0;i<24;i++) { roll(trace,1/60,play.bouncy,play.obstacles); path.push(`L${n(trace.x)} ${n(trace.y)}`); }
    part('throw-guide').setAttribute('d',path.join(' '));
  }
  function move(e: PointerEvent): void {
    if (!e.isPrimary || (pointer!==null && e.pointerId!==pointer)) return;
    // Let the pointer cross the scenery without calling him away from a scent.
    if (play.visit && pointer === null && !zoneOf(e.target as Element)) {
      const releasePaw = offeredAt >= 0;
      hand = null; previousZone = ''; offeredAt = -1;
      if (releasePaw) react();
      return;
    }
    const p = point(e); if (!p) return;
    aim = p;
    if (play.phase==='held' && e.pointerId===pointer) {
      placeBall(play.ball,p.x+offsetX,p.y+offsetY,play.obstacles);
      samples = samples.filter(s=>p.at-s.at<=115);
      samples.push({...p, x:play.ball.x, y:play.ball.y});
      if (Math.abs(play.ball.x-play.x)>55) play.facing = play.ball.x<play.x ? 1 : -1;
      guide(p.at);
    } else {
      const node = pointer===null ? e.target as Element : document.elementFromPoint(e.clientX,e.clientY);
      const raw = zoneOf(node);
      const zone = raw==='nose' ? 'head' : raw;
      const travel = hand ? Math.hypot(p.x-hand.x,p.y-hand.y) : 0;
      if (pointer!==null) contactTravel += travel;
      if (zone === 'paw' && play.visit?.stage !== 'sleeping') {
        if (previousZone!=='paw' || (travel>10 && palm<.4)) { offeredAt=p.at; react(); }
      } else if (offeredAt >= 0) { offeredAt=-1; react(); }
      if (hand && p.at-hand.at<220 && zone===previousZone && (zone==='head'||zone==='back')) {
        caress(zone,travel,p.x-hand.x,p.at);
      }
      previousZone = zone;
    }
    hand = p;
    // Only contact changes a visit. A passing pointer can still steer the idle gaze.
    if (!play.visit) renderInput();
  }
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button!==0 || pointer!==null) return;
    const zone = zoneOf(e.target as Element), p = point(e);
    if (!zone || !p || (zone !== 'ball' && play.phase !== 'rest' && play.phase !== 'drop')) return;
    e.preventDefault(); pointer=e.pointerId; svg.setPointerCapture(pointer);
    previousZone=zone==='nose'?'head':zone; hand=aim=p; contactTravel=0; tappedNose=zone==='nose';
    offeredAt=zone==='paw'?p.at:-1;
    if (zone==='ball') {
      play.phase='held'; play.age=play.speed=0;
      offsetX=play.ball.x-p.x; offsetY=play.ball.y-p.y;
      samples=[{ x:play.ball.x, y:play.ball.y, at:p.at }];
      flopUntil=0; head.level=back.level=0;
      wake();
    } else react();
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
      if (p && contactTravel<4) {
        if (previousZone === 'head' && tappedNose) boopAt=p.at;
        else if (previousZone === 'head' || previousZone === 'back') caress(previousZone,24,1,p.at);
        else if (previousZone === 'paw') offeredAt=p.at-400;
      }
      react();
    }
    hand=null; previousZone='';
  });
  function cancelGrab(e: PointerEvent): void {
    if (pointer!==e.pointerId) return;
    if (play.phase === 'held') settle();
    else {
      pointer=null; hand=null; previousZone=''; offeredAt=-1;
      react();
    }
  }
  svg.addEventListener('pointercancel',cancelGrab);
  svg.addEventListener('lostpointercapture',cancelGrab);
  svg.addEventListener('pointerleave',()=>{
    if (pointer!==null) return;
    const releasePaw = offeredAt >= 0;
    offeredAt=-1; hand=null; previousZone=''; aim=restGaze();
    if (releasePaw) react();
    else if (!play.visit) renderInput();
  });
  for (const [id,zone] of [['bandit','head'],['scratch','back']] as const) {
    document.getElementById(id)!.addEventListener('click',()=>caress(zone,62,5,performance.now()));
  }
  document.getElementById('offer')!.addEventListener('click',()=>{
    if ((play.phase!=='rest' && play.phase!=='drop')) return;
    hand=null; previousZone='';
    if (performance.now() < flopUntil) flopUntil=performance.now()+2400;
    aim={x:play.x-85*play.facing,y:FLOOR-18-elevation}; offeredAt=performance.now()-400;
    react();
  });
  quietButton.addEventListener('click', () => {
    if (pointer !== null || play.phase !== 'rest' || ballMoving(play.ball)) return;
    const prior = play.visit?.stage;
    const comfort = prior === 'resting' ? activity : undefined;
    wake();
    if (prior === 'sleeping') return;
    hand = null; offeredAt = -1; previousZone = '';
    head.level = back.level = head.travel = back.travel = flopUntil = 0;
    aim = restGaze();
    startVisit(play, prior === 'resting' ? 'sleeping' : 'resting', aim);
    if (play.visit && prior === 'resting') {
      play.visit.stage = 'sleeping'; play.visit.age = 0;
      activity = comfort;
    }
  });
  document.getElementById('toss')!.addEventListener('click',()=>{
    if (!hasBall || pointer!==null) return;
    const left = alternate; alternate=!alternate;
    placeBall(play.ball,left ? HOME+78 : HOME-78,FLOOR-MOUTH_HEIGHT-30,play.obstacles);
    flopUntil=0; head.level=back.level=0;
    toss(left ? -420 : 420,-385);
  });
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) settle(true);
    else resume();
  });
  window.addEventListener('blur',()=>{
    if (pointer !== null) settle(play.phase !== 'held');
  });
  function perform(id: string, cue: CareCue, shared = true): boolean {
    if (pointer !== null || play.phase !== 'rest' || ballMoving(play.ball) || document.hidden) return false;
    if (cue.act === 'lamp' || cue.act === 'fetch') return false;
    wake();
    offeredAt = -1; flopUntil = head.level = back.level = 0;
    const [x,y] = cue.target ?? [play.x-play.facing*MOUTH_REACH, FLOOR-42];
    // Look out over the lane from the deck. Let Bandit walk back after each visit.
    const loft = id === 'exp-loft';
    const spot = loft ? { x: x-65, y } : { x, y };
    if (!startVisit(play, cue.act, spot, !!cue.target)) return false;
    const visit = play.visit!;
    if (loft) {
      visit.goal = x;
      visit.facing = 1;
      visit.returnTo = LOFT_RAMP.foot-15;
    } else if (cue.floor !== undefined) {
      visit.returnTo = visit.goal < HOME ? visit.goal+122 : visit.goal-122;
    }
    activity = { id, cue, arrivalX: visit.goal, shared, contacted: false, confirmed: false };
    if (!motion) {
      play.x = visit.goal;
      play.facing = visit.facing;
      visit.stage = cue.act === 'sleeping' ? 'sleeping' : cue.act;
    }
    return true;
  }

  settle();
  return {
    perform,
    setJoy(joy: number, rest?: { id: string; cue: CareCue }) {
      joyful = joy >= 60;
      trustyRest = rest;
    },
    setMotion(on: boolean) {
      if (motion===on) return;
      motion=on;
      settle(true);
    },
    setObstacles(obstacles: readonly SceneBox[]) {
      play.obstacles = obstacles;
      placeBall(play.ball,play.ball.x,play.ball.y,play.obstacles);
    },
    setBall(bouncy: boolean) {
      const removed = hasBall && !bouncy;
      play.bouncy = hasBall = bouncy;
      if (removed && play.phase !== 'rest') settle(true);
      scene.toggleAttribute('data-ball', bouncy);
      document.getElementById('toss')!.hidden = !bouncy;
    },
  };
}
