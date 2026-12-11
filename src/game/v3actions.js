// Things to DO in the 3D hero mode (game rules; the 3D view draws them):
// - Stations spread over the whole world (map + the land around it): hold E
//   to fire them. Every use levels a station up (max 3): stronger, longer.
//   The noise draws hunters, though.
// - Supply crates parachute down every round; red ones hold a power weapon
//   (Banana Minigun, Rocket Launcher, Freeze Blaster).
// - Grenades (G), golden bananas hidden all over the world (Gru Coins, once
//   per map), three side quests every round (bananas + hero XP).
// - Hunters: packs of mutants leave the track to chase the hero. The hero
//   has health; knocked out, it is back after a few seconds.
// - At a tower: E takes control of it (or repairs it), F gives it a pep talk.
// - Towers near the hero fight 15% faster (Commander aura); first person
//   gives the hero FOCUS (double damage, headshots x3).
// Timers run on game time, so they follow pause and 3x speed.
(function () {
  const U = MT.util;
  const CFG = MT.CFG;

  const STATIONS = [
    { id: 'turbo', name: 'Turbo Generator', color: 0xffb300, css: '#ffb300', cd: 60, dur: 25, desc: 'all towers attack faster' },
    { id: 'radar', name: 'Radar Dish', color: 0x40c4ff, css: '#40c4ff', cd: 55, dur: 20, desc: 'every Camo mutant is revealed' },
    { id: 'cryo', name: 'Cryo Pump', color: 0x80deea, css: '#80deea', cd: 45, dur: 6, desc: 'all mutants slowed by 50%' },
    { id: 'cash', name: 'Banana Tree', color: 0xffe135, css: '#ffe135', cd: 40, desc: 'shake it for a pile of bananas' },
    { id: 'armory', name: 'Hero Armory', color: 0xff5252, css: '#ff5252', cd: 50, dur: 30, desc: 'hero deals double damage, +2 pierce' },
  ];
  const WEAPONS = {
    minigun: { name: 'BANANA MINIGUN', css: '#ffe135', dur: 15, rate: 0.3, desc: 'bananas, very fast' },
    rocket: { name: 'ROCKET LAUNCHER', css: '#8bc34a', ammo: 12, rate: 1.4, desc: '12 rockets that blow up crowds' },
    freeze: { name: 'FREEZE BLASTER', css: '#4fc3f7', dur: 18, rate: 0.85, desc: 'icy blasts that slow everything they hit' },
  };
  const QUESTS = [
    { id: 'heroPops', text: (n) => `Pop ${n} mutants with your hero`, n: (r) => 12 + Math.floor(r / 2) },
    { id: 'headshots', text: (n) => `Land ${n} headshots in first person`, n: (r) => 6 + Math.floor(r / 6) },
    { id: 'hunters', text: (n) => `Defeat ${n} hunters`, n: () => 4 },
    { id: 'towerPops', text: (n) => `Pop ${n} mutants while steering a tower (E)`, n: (r) => 10 + Math.floor(r / 3) },
    { id: 'stations', text: (n) => `Use ${n} stations`, n: () => 2 },
    { id: 'crates', text: (n) => `Grab ${n} supply crates`, n: () => 2 },
    { id: 'grenade', text: (n) => `Pop ${n} mutants with grenades (G)`, n: (r) => 6 + Math.floor(r / 4) },
    { id: 'scout', text: () => 'Scout the next wave at the Wave Gate', n: () => 1 },
    { id: 'airPops', text: (n) => `Pop ${n} mutants in mid-air (jump!)`, n: () => 5 },
    { id: 'noDamage', text: () => 'Finish the round without getting hit', n: () => 1 },
  ];
  // mutants that make good hunters (they run after the hero on foot)
  const HUNTERS = ['pip', 'grumble', 'chomper', 'dasher', 'zoomer', 'rascal', 'jailbird', 'hulk', 'brute', 'tincan', 'rubber', 'magma', 'rage'];
  const HOLD = 1.1; // seconds to hold E at a station
  const REACH = 46; // how close the hero must be
  const BUFFS = {
    turbo: { name: 'TURBO', css: '#ffb300' },
    radar: { name: 'RADAR', css: '#40c4ff' },
    cryo: { name: 'CRYO', css: '#80deea' },
    armory: { name: 'ARMORY', css: '#ff5252' },
    rampage: { name: 'RAMPAGE', css: '#ff9100' },
  };
  // tower attacks the player can steer
  const STEER = { proj: 1, instant: 1, chain: 1, lob: 1, melee: 1, radial: 1, aura: 1, ring: 1 };

  class Actions {
    constructor(view) {
      this.v = view;
      this.g = view.g;
      this.buffs = {};
      this.turboMul = 0.77;
      this.boost = new Map(); // tower id -> { t: time left, cd: cooldown }
      this.stations = null;
      this.crates = [];
      this.orbs = [];
      this.grenades = [];
      this.grenadeCd = 0;
      this.weapon = null;
      this.charge = 0;
      this.lastRound = this.g.round;
      this.wasActive = false;
      this.quests = [];
      this.golden = null;
      this.hp = this.hpMax = 100;
      this.hurtT = 0;
      this.hitThisRound = false;
      this.ko = 0;
      this.huntT = 10;
      this.rnd = MT.Draw.rng((this.g.mapDef.seed || 1) * 31 + 5);
    }

    get terrain() {
      return this.v.terrain;
    }

    // ------------------------------------------------------------ setup (once the 3D world exists)
    setup() {
      this.placeStations();
      this.placeGolden();
    }

    spot(r, tries = 200, filter) {
      const b = this.terrain.bounds;
      for (let i = 0; i < tries; i++) {
        const x = b.x0 + this.rnd() * (b.x1 - b.x0), y = b.y0 + this.rnd() * (b.y1 - b.y0);
        if (!this.terrain.free(x, y, r)) continue;
        if (this.g.towers.some((t) => Math.hypot(t.x - x, t.y - y) < t.size + r + 10)) continue;
        if (filter && !filter(x, y)) continue;
        return { x, y };
      }
      return null;
    }

    // far apart from each other, on the map and on the land around it
    spread(n, r, filter) {
      const cands = [];
      for (let i = 0; i < 90; i++) {
        const p = this.spot(r, 60, filter);
        if (p) cands.push(p);
      }
      const out = [];
      if (!cands.length) return out;
      out.push(cands[Math.floor(this.rnd() * cands.length)]);
      while (out.length < n) {
        let best = null, bs = -1;
        for (const p of cands) {
          const d = Math.min(...out.map((c) => Math.hypot(c.x - p.x, c.y - p.y)));
          if (d > bs) {
            bs = d;
            best = p;
          }
        }
        if (!best || bs < 60) break;
        out.push(best);
      }
      return out;
    }

    placeStations() {
      const pts = this.spread(STATIONS.length, 26);
      this.stations = pts.map((p, i) => Object.assign({}, STATIONS[i], { x: p.x, y: p.y, cd: 0, max: STATIONS[i].cd, lvl: 1 }));
      for (const s of this.stations) {
        this.terrain.blockers.push({ x: s.x, y: s.y, r: 16 });
        this.terrain.platforms.push({ x: s.x, y: s.y, r: 14, top: this.v.H(s.x, s.y) + 30 });
      }
    }

    // golden bananas: on roofs and rocks, and floating high over the land (jump!)
    placeGolden() {
      const g = this.g, T = this.terrain;
      const id = g.mapDef.id;
      const found = MT.Save.flagSet('goldBanana');
      const list = [];
      const tops = T.platforms.filter((p) => p.top - this.v.H(p.x, p.y) > 18 && p.top - this.v.H(p.x, p.y) < 105);
      for (let i = tops.length - 1; i > 0; i--) {
        const j = Math.floor(this.rnd() * (i + 1));
        [tops[i], tops[j]] = [tops[j], tops[i]];
      }
      tops.slice(0, 4).forEach((p) => list.push({ x: p.x, y: p.y, z: p.top + 14 }));
      const pts = this.spread(8 - list.length, 20, (x, y) => list.every((o) => Math.hypot(o.x - x, o.y - y) > 140));
      pts.forEach((p, i) => list.push({ x: p.x, y: p.y, z: this.v.H(p.x, p.y) + 48 + (i % 3) * 20 }));
      this.golden = list.map((o, i) => Object.assign(o, { i, got: !!found[id + ':' + i] }));
    }

    // ------------------------------------------------------------ game time
    step(dt) {
      const g = this.g, v = this.v;
      for (const k in this.buffs) {
        this.buffs[k] -= dt;
        if (this.buffs[k] <= 0) delete this.buffs[k];
      }
      for (const [id, b] of this.boost) {
        b.t = Math.max(0, b.t - dt);
        b.cd = Math.max(0, b.cd - dt);
        if (!b.t && !b.cd) this.boost.delete(id);
      }
      if (this.stations) for (const s of this.stations) s.cd = Math.max(0, s.cd - dt);
      if (this.buffs.radar) for (const e of g.enemies) if (e.camo) e.camo = false;
      if (this.grenadeCd > 0) this.grenadeCd -= dt;
      if (this.weapon && this.weapon.t != null) {
        this.weapon.t -= dt;
        if (this.weapon.t <= 0) this.dropWeapon();
      }
      // a new round: supply drop, new quests
      if (g.round !== this.lastRound) {
        this.lastRound = g.round;
        this.hitThisRound = false;
        if (v.active && g.roundActive) {
          this.dropCrates(g.round >= 20 ? 3 : 2, g.round >= 3);
          this.newQuests();
          this.huntT = 9;
        }
      }
      // the round is over: the quest for a clean round pays out
      if (this.wasActive && !g.roundActive) {
        if (!this.hitThisRound) this.progress('noDamage');
        this.despawnHunters();
      }
      this.wasActive = g.roundActive;
      for (const c of this.crates) c.t -= dt;
      for (const o of this.orbs) o.t -= dt;
      this.crates = this.crates.filter((c) => c.t > 0 && !c.taken);
      this.orbs = this.orbs.filter((o) => o.t > 0 && !o.taken);
      this.stepGrenades(dt);
      // hero health
      if (this.ko > 0) {
        this.ko -= dt;
        if (this.ko <= 0) v.respawn();
      } else if (this.hurtT > 0) this.hurtT -= dt;
      else this.hp = Math.min(this.hpMax, this.hp + 7 * dt);
      // hunters come in packs while a round runs
      if (v.active && g.roundActive && this.ko <= 0) {
        this.huntT -= dt;
        if (this.huntT <= 0) {
          this.huntT = Math.max(9, 17 - g.round * 0.12);
          this.spawnHunters(Math.min(6, 2 + Math.floor(g.round / 12)));
        }
        // the round's own mutants are all gone: the hunters run off
        if (g.spawnIdx >= g.spawnList.length && !g.enemies.some((e) => !e.dead && !e.hunter)) this.despawnHunters();
      }
    }

    setLevel(lvl) {
      const k = this.hp / this.hpMax;
      this.hpMax = 100 + 10 * ((lvl || 1) - 1);
      this.hp = this.hpMax * k;
    }

    // ------------------------------------------------------------ hunters
    spawnHunters(n, near) {
      const g = this.g, h = this.v.hero;
      if (!h) return;
      const pool = new Set();
      for (const gr of MT.Rounds.get(Math.max(1, g.round)) || []) if (HUNTERS.includes(gr.type)) pool.add(gr.type);
      const types = pool.size ? [...pool] : ['chomper', 'rascal'];
      let at = null;
      const b = this.terrain.bounds;
      for (let i = 0; i < 40 && !at; i++) {
        const a = Math.random() * Math.PI * 2, d = near ? 150 + Math.random() * 80 : 330 + Math.random() * 180;
        const cx = (near || h).x, cy = (near || h).y;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
        if (this.terrain.inMap(x, y) && this.terrain.near(this.terrain.wd, x, y) < 10 && !g.mapDef.allWater) continue;
        at = { x, y };
      }
      if (!at) return;
      for (let i = 0; i < n; i++) {
        const type = types[Math.floor(Math.random() * types.length)];
        const e = g.spawnEnemy(type, { path: 0, dist: 1 });
        e.hunter = true;
        e.camo = false;
        e.x = at.x + (Math.random() - 0.5) * 50;
        e.y = at.y + (Math.random() - 0.5) * 50;
        g.fx.puffs.explode(6, e.x, e.y);
      }
      this.v.toast(`HUNTERS! ${n} mutants left the track to come after you.`, 2000);
      MT.Audio.play('warning');
    }

    huntMove(e, moved, dt) {
      const v = this.v, h = v.hero;
      if (!v.active || !h) {
        e.destroy();
        return;
      }
      const dx = h.x - e.x, dy = h.y - e.y, d = Math.hypot(dx, dy) || 1;
      const reach = e.radius + 14;
      if (this.ko > 0) {
        // the hero is down: they lose interest and wander
        e._hd = (e._hd || 0) + dt * 0.5;
      } else if (d > reach) {
        const st = Math.min(moved * 1.15, d - reach);
        e.x += (dx / d) * st;
        e.y += (dy / d) * st;
        e._hd = Math.atan2(dy, dx);
        e.dir = dx > 0 ? 1 : -1;
      } else {
        e._hd = Math.atan2(dy, dx);
        e._atk = (e._atk || 0.4) - dt;
        if (e._atk <= 0) {
          e._atk = 1;
          // a jump takes the hero out of reach
          if (v.heroAir() < 20) this.hurt(4 + e.radius * 0.35 + this.g.round * 0.08, e);
        }
      }
      const b = this.terrain.bounds;
      e.x = U.clamp(e.x, b.x0, b.x1);
      e.y = U.clamp(e.y, b.y0, b.y1);
    }

    despawnHunters() {
      for (const e of this.g.enemies) {
        if (e.hunter && !e.dead) {
          this.g.fx.puffs.explode(5, e.x, e.y);
          e.destroy();
        }
      }
    }

    hurt(n, src) {
      if (this.ko > 0) return;
      this.hp -= n;
      this.hurtT = 4;
      this.hitThisRound = true;
      this.v.onHurt(n, src);
      if (this.hp <= 0) {
        this.hp = 0;
        this.ko = 7;
        this.v.onKnockOut();
      }
    }

    // ------------------------------------------------------------ crates, orbs, weapons, grenades
    dropCrates(n, weapon) {
      const avoid = (x, y) => this.crates.every((c) => Math.hypot(c.x - x, c.y - y) > 160);
      let dropped = 0;
      for (let i = 0; i < n + (weapon ? 1 : 0); i++) {
        const p = this.spot(16, 200, avoid);
        if (!p) continue;
        this.crates.push({ x: p.x, y: p.y, t: 50, age: 0, id: Math.random(), kind: weapon && i === n ? 'weapon' : 'crate' });
        dropped++;
      }
      if (dropped) this.v.toast(`Supply drop! ${dropped} crates are parachuting down${weapon ? ' (one with a power weapon)' : ''}.`, 2400);
    }

    onPop(e, tower) {
      const v = this.v, h = v.hero;
      if (e.boss && v.active) this.orbs.push({ x: e.x, y: e.y, t: 25, age: 0, id: Math.random() });
      if (!v.active) return;
      if (tower && tower === h) {
        this.progress('heroPops');
        if (v.heroAir() > 18) this.progress('airPops');
      }
      if (tower && tower === v.ctrl) this.progress('towerPops');
      if (e.hunter) this.progress('hunters');
      if (this.grenadeNow) this.progress('grenade');
    }

    giveWeapon(id) {
      const w = WEAPONS[id];
      this.weapon = { id, t: w.dur != null ? w.dur : null, ammo: w.ammo || null };
      this.v.banner(w.name, w.css, w.desc);
      MT.Audio.play('ability');
    }

    dropWeapon() {
      this.weapon = null;
      this.v.toast('Power weapon used up: back to your own blaster.', 1600);
    }

    onHeroShot() {
      const w = this.weapon;
      if (w && w.ammo != null && --w.ammo <= 0) this.dropWeapon();
    }

    throwGrenade() {
      const v = this.v, h = v.hero;
      if (!h || this.ko > 0 || v.ctrl) return;
      if (this.grenadeCd > 0) {
        v.toast(`Grenade ready in ${Math.ceil(this.grenadeCd)}s`, 900);
        return;
      }
      const s = v.muzzleWorld();
      let tx, tz;
      const ap = v.aimPoint;
      if (ap && Math.hypot(ap.x - h.x, ap.z - h.y) < 340 && ap.y < s.y + 40) {
        tx = ap.x;
        tz = ap.z;
      } else {
        const d = ap ? Math.min(340, Math.hypot(ap.x - h.x, ap.z - h.y)) : 260;
        tx = h.x + Math.cos(v.yaw) * d;
        tz = h.y + Math.sin(v.yaw) * d;
      }
      const dist = Math.hypot(tx - h.x, tz - h.y);
      this.grenades.push({ sx: s.x, sy: s.y, sz: s.z, tx, ty: v.H(tx, tz), tz, t: 0, T: 0.45 + dist / 700, id: Math.random() });
      this.grenadeCd = 6;
      MT.Audio.play('throw');
    }

    grenadePos(o) {
      const f = Math.min(1, o.t / o.T);
      const peak = 40 + o.T * 60;
      return {
        x: o.sx + (o.tx - o.sx) * f,
        y: o.sy + (o.ty - o.sy) * f + 4 * peak * f * (1 - f),
        z: o.sz + (o.tz - o.sz) * f,
      };
    }

    stepGrenades(dt) {
      const g = this.g, h = this.v.hero;
      for (const o of this.grenades) {
        o.t += dt;
        if (o.t < o.T || o.done) continue;
        o.done = true;
        const lvl = (h && h.level) || 1;
        const r = 75;
        this.grenadeNow = true;
        g.explode(o.tx, o.tz, { tex: 'p_rocket', explode: { r, dmg: 3 + Math.floor(lvl / 2), pierce: 40 } }, h, new Set());
        this.grenadeNow = false;
        g.fx.boom(o.tx, o.tz, r);
        g.fx.ring(o.tx, o.tz, r, 0xffb300, { disc: true, dur: 380 });
        g.shake && g.shake(0.25);
        MT.Audio.play('boom', o.tx);
      }
      this.grenades = this.grenades.filter((o) => !o.done);
    }

    // ------------------------------------------------------------ effects on the sim
    rateMul(t) {
      let m = 1;
      if (this.buffs.turbo) m *= this.turboMul;
      const b = this.boost.get(t.id);
      if (b && b.t > 0) m *= 0.67;
      const v = this.v, h = v.hero;
      if (v.active && h && t !== h && U.dist2(t.x, t.y, h.x, h.y) < 150 * 150) m *= 0.87;
      if (t.manual) {
        m *= 0.75;
        if (t === h) {
          if (this.buffs.rampage) m *= 0.5;
          if (this.weapon) m *= WEAPONS[this.weapon.id].rate;
        }
      }
      return m;
    }

    // the projectile a hand-steered hero (or tower) fires
    heroProj(p, t) {
      const v = this.v;
      if (t && t !== v.hero) {
        // a tower under the player's control: +50%, headshots double
        const k = 1.5 * (v.critAim ? 2 : 1);
        return scale(p, k, 0);
      }
      const w = this.weapon;
      let q = p;
      if (w) {
        const lvl = (v.hero && v.hero.level) || 1;
        if (w.id === 'minigun') q = Object.assign({}, p, { tex: 'p_banana', spin: 16, dmg: Math.max(1, p.dmg || 1), explode: null });
        else if (w.id === 'rocket') q = Object.assign({}, p, { tex: 'p_rocket', speed: 560, spin: 0, dmg: 0, pierce: 1, homing: false, explode: { r: 60, dmg: 3 + Math.floor(lvl / 3), pierce: 26 } });
        else if (w.id === 'freeze') q = Object.assign({}, p, { tex: 'p_ice', spin: 0, dmg: Math.max(1, p.dmg || 1), slow: { mul: 0.4, dur: 2.5 }, explode: { r: 36, dmg: Math.max(1, p.dmg || 1), pierce: 10 } });
      }
      let mult = 1;
      if (v.firstPerson) mult *= 2;
      if (this.buffs.armory) mult *= 2;
      if (v.critAim) mult *= 3;
      return scale(q, mult, this.buffs.armory ? 2 : 0);
    }

    // ------------------------------------------------------------ quests
    newQuests() {
      const pool = QUESTS.filter((q) => q.id !== 'scout' || this.terrain.gates.length);
      const pick = [];
      while (pick.length < 3 && pool.length) pick.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      const r = Math.max(1, this.g.round);
      this.quests = pick.map((q) => {
        const n = q.n(r);
        return { id: q.id, text: q.text(n), need: n, have: 0, done: false, reward: 80 + 20 * r };
      });
    }

    progress(id, n = 1) {
      for (const q of this.quests) {
        if (q.id !== id || q.done) continue;
        q.have = Math.min(q.need, q.have + n);
        if (q.have >= q.need) {
          q.done = true;
          const g = this.g, h = this.v.hero;
          g.money += q.reward;
          if (h) g.gainHeroXp(h, Math.ceil(g.heroXpToNext(h) * 0.25));
          this.v.banner('QUEST COMPLETE', '#7be35a', `${q.text}  ·  +${U.money(q.reward)} and hero XP`);
          MT.Audio.play('roundEnd');
        }
      }
    }

    // ------------------------------------------------------------ hero actions
    nearestStation() {
      const h = this.v.hero;
      if (!this.stations || !h) return null;
      let best = null, bd = REACH;
      for (const s of this.stations) {
        const d = Math.hypot(s.x - h.x, s.y - h.y);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      return best;
    }

    nearestTower() {
      const h = this.v.hero, g = this.g;
      let best = null, bd = 60;
      for (const t of g.towers) {
        if (t === h) continue;
        const d = Math.hypot(t.x - h.x, t.y - h.y) - t.size * 0.5;
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
      return best;
    }

    canSteer(t) {
      return !!(t && t.stats && STEER[t.stats.attack] && !t.omega);
    }

    // E pressed (not held): repair or take control of the tower next to the hero
    press() {
      const v = this.v;
      if (v.ctrl) return v.releaseControl();
      if (this.ko > 0 || this.nearestStation()) return;
      const t = this.nearestTower();
      if (!t) return;
      const g = this.g;
      if (t.disabled > 0) {
        t.disabled = 0;
        t.clearDisable();
        g.fx.floatText(t.x, t.y - 40, 'FIXED!', '#7be35a', 18);
        g.fx.sparks.explode(10, t.x, t.y - 16);
        MT.Audio.play('upgrade');
        v.toast(`${t.def.name} is back in action!`, 1600);
        return;
      }
      if (this.canSteer(t)) v.takeControl(t);
      else v.toast(`${t.def.name} can't be steered. F gives it a pep talk.`, 1800);
    }

    // F: pep talk for the tower next to the hero
    pep() {
      if (this.v.ctrl || this.ko > 0) return;
      const t = this.nearestTower();
      if (!t) return;
      const g = this.g;
      const b = this.boost.get(t.id) || { t: 0, cd: 0 };
      if (b.cd > 0) {
        this.v.toast(`${t.def.name} needs a breather: ${Math.ceil(b.cd)}s`, 1400);
        return;
      }
      b.t = 20;
      b.cd = 45;
      this.boost.set(t.id, b);
      g.fx.floatText(t.x, t.y - 40, U.pick(['GO GO GO!', 'BELLO!', 'FASTER!', 'POKA!']), '#ffd83a', 18);
      g.fx.ring(t.x, t.y, 50, 0xffd83a, { dur: 400 });
      MT.Audio.play('chord');
    }

    activate(s) {
      const g = this.g;
      const k = 1 + 0.25 * (s.lvl - 1);
      s.cd = s.max;
      if (s.dur) this.buffs[s.id] = s.dur * k;
      if (s.id === 'turbo') this.turboMul = 0.77 - 0.05 * (s.lvl - 1);
      if (s.id === 'cryo') {
        for (const e of g.enemies) {
          if (e.dead) continue;
          e.applySlow(e.boss ? 0.7 : 0.5, s.dur * k, false, false, 'wet');
        }
        g.fx.weather('snow', 3);
      }
      if (s.id === 'cash') {
        const v = (150 + 25 * Math.max(1, g.round)) * s.lvl;
        g.money += v;
        g.fx.floatText(s.x, s.y - 50, '+' + U.money(v), '#ffe14a', 22);
        MT.Audio.play('coin');
      }
      if (s.id === 'radar') for (const e of g.enemies) e.camo = false;
      g.fx.ring(s.x, s.y, 90, s.color, { dur: 600, force: true });
      g.fx.sparks.explode(14, s.x, s.y - 20);
      MT.Audio.play('ability');
      this.v.banner(`${s.name.toUpperCase()} · LV ${s.lvl}`, s.css, s.desc + (s.dur ? ` for ${Math.round(s.dur * k)}s` : ''));
      s.lvl = Math.min(3, s.lvl + 1);
      this.progress('stations');
      // the racket draws hunters
      if (g.roundActive && Math.random() < 0.6) this.spawnHunters(2 + Math.floor(Math.random() * 2), s);
    }

    pickUp(kind, o) {
      const g = this.g, h = this.v.hero;
      o.taken = true;
      if (kind === 'orb') {
        this.buffs.rampage = 15;
        this.v.banner('RAMPAGE!', '#ff9100', 'Your hero attacks twice as fast for 15s');
        MT.Audio.play('ability');
        return;
      }
      this.progress('crates');
      if (o.kind === 'weapon') {
        this.giveWeapon(U.pick(Object.keys(WEAPONS)));
        return;
      }
      const r = Math.floor(Math.random() * 4);
      if (r === 0 && h) {
        const xp = Math.ceil(g.heroXpToNext(h) * 0.35);
        g.gainHeroXp(h, xp);
        g.fx.floatText(o.x, o.y - 30, '+' + xp + ' XP', '#b388ff', 20);
      } else if (r === 1) {
        for (const t of g.units()) for (const k in t.abilityCd) t.abilityCd[k] = Math.max(0, t.abilityCd[k] - 12);
        g.fx.floatText(o.x, o.y - 30, 'COOLDOWNS -12s', '#40c4ff', 18);
      } else if (r === 2) {
        this.grenadeCd = 0;
        this.hp = this.hpMax;
        g.fx.floatText(o.x, o.y - 30, 'HEALED + GRENADE', '#7be35a', 18);
      } else {
        const v = 60 + 15 * Math.max(1, g.round);
        g.money += v;
        g.fx.floatText(o.x, o.y - 30, '+' + U.money(v), '#ffe14a', 20);
      }
      MT.Audio.play('coin');
    }

    grabGolden(o) {
      const g = this.g;
      o.got = true;
      MT.Save.addFlag('goldBanana', g.mapDef.id + ':' + o.i);
      const coins = !g.sandbox && !g.cheated ? 15 : 0;
      if (coins) {
        MT.Save.addCoins(coins);
        g.coinsEarned += coins;
      }
      g.money += 100;
      const n = this.golden.filter((b) => b.got).length;
      this.v.banner(`GOLDEN BANANA ${n}/${this.golden.length}`, '#ffd54f', coins ? `+${coins} Gru Coins  ·  +$100` : '+$100 (no Gru Coins in the Sandbox)');
      MT.Audio.play('fusionReady');
    }

    // every frame of the 3D view (real time): pick-ups, holding E, the prompt
    frame(dt, holdE) {
      const v = this.v, h = v.hero, g = this.g;
      if (!h) return null;
      if (this.ko > 0) return { text: `Knocked out! Back in ${Math.ceil(this.ko)}s`, color: '#ff5a4a' };
      if (v.ctrl) return { text: `Steering ${v.ctrl.def.name}: +50% damage · right mouse zooms · E to let go`, color: '#7be35a' };
      const hy = v.heroFeet();
      for (const c of this.crates) {
        c.age += dt;
        if (!c.taken && c.age > 1.6 && Math.hypot(c.x - h.x, c.y - h.y) < 28) this.pickUp('crate', c);
      }
      for (const o of this.orbs) {
        o.age += dt;
        if (!o.taken && Math.hypot(o.x - h.x, o.y - h.y) < 30) this.pickUp('orb', o);
      }
      if (this.golden) for (const o of this.golden) if (!o.got && Math.hypot(o.x - h.x, o.y - h.y) < 24 && Math.abs(hy + 30 - o.z) < 38) this.grabGolden(o);
      for (const pk of g.pickups) if (!pk.done && pk.img && Math.hypot(pk.img.x - h.x, pk.img.y - h.y) < 34) g.collect(pk);
      // the Wave Gate: scouting the next wave
      for (const gt of this.terrain.gates) {
        if (Math.hypot(gt.pen.x - h.x, gt.pen.y - h.y) < 130 && this.scoutedRound !== g.round) {
          this.scoutedRound = g.round;
          this.progress('scout');
          const bonus = 40 + 10 * Math.max(1, g.round);
          g.money += bonus;
          v.toast(`Scouted the next wave! +${U.money(bonus)}`, 1800);
          MT.Audio.play('coin');
        }
      }
      const s = this.nearestStation();
      if (s) {
        if (s.cd > 0) {
          this.charge = 0;
          return { text: `${s.name} (Lv ${s.lvl}): recharging, ${Math.ceil(s.cd)}s`, color: '#9aa7b8' };
        }
        if (holdE) {
          this.charge += dt;
          if (this.charge >= HOLD) {
            this.charge = 0;
            this.activate(s);
          }
        } else this.charge = 0;
        return { text: `Hold E · ${s.name} Lv ${s.lvl}: ${s.desc}${s.dur ? ` (${Math.round(s.dur * (1 + 0.25 * (s.lvl - 1)))}s)` : ''}`, color: s.css, charge: this.charge / HOLD };
      }
      this.charge = 0;
      const t = this.nearestTower();
      if (t) {
        if (t.disabled > 0) return { text: `E · Repair ${t.def.name}`, color: '#7be35a' };
        const b = this.boost.get(t.id);
        const pepTxt = b && b.t > 0 ? `pumped up ${Math.ceil(b.t)}s` : b && b.cd > 0 ? `pep talk in ${Math.ceil(b.cd)}s` : 'F · Pep talk';
        return { text: `${this.canSteer(t) ? 'E · Take control' : "Can't be steered"} · ${pepTxt} · ${t.def.name}`, color: '#ffd83a' };
      }
      return null;
    }

    // active buffs for the HUD
    list() {
      const out = [];
      const v = this.v;
      if (v.active && v.firstPerson && !v.ctrl) out.push({ name: 'FOCUS x2', css: '#ffffff', t: null });
      if (this.weapon) {
        const w = WEAPONS[this.weapon.id];
        out.push({ name: w.name + (this.weapon.ammo != null ? ' ×' + this.weapon.ammo : ''), css: w.css, t: this.weapon.t });
      }
      for (const k in this.buffs) out.push({ name: BUFFS[k].name, css: BUFFS[k].css, t: this.buffs[k] });
      let pumped = 0;
      for (const b of this.boost.values()) if (b.t > 0) pumped++;
      if (pumped) out.push({ name: `PEP TALK x${pumped}`, css: '#ffd83a', t: null });
      return out;
    }
  }

  // a projectile with its damage multiplied (and extra pierce)
  function scale(p, mult, pierce) {
    if (mult === 1 && !pierce) return p;
    const q = Object.assign({}, p);
    q.dmg = (p.dmg || 0) > 0 ? p.dmg * mult : p.dmg;
    if (p.moabDmg) q.moabDmg = p.moabDmg * mult;
    if (p.bruteDmg) q.bruteDmg = p.bruteDmg * mult;
    if (p.explode) q.explode = Object.assign({}, p.explode, { dmg: p.explode.dmg * mult, pierce: p.explode.pierce + pierce * 3 });
    if (q.dmg === 0 && !p.explode) q.dmg = mult > 1 ? mult - 1 : 0;
    q.pierce = (p.pierce || 1) + pierce;
    return q;
  }

  MT.V3Actions = Actions;
  MT.V3Actions.STATIONS = STATIONS;
  MT.V3Actions.WEAPONS = WEAPONS;
})();
