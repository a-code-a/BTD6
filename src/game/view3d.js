// 3D HERO MODE (hotkey K): the running game as a real 3D world. The 2D
// simulation keeps running underneath; every frame this view shows it with
// 3D models (mutants, towers, heroes, scenery) on a terrain built from the
// map, with open land around it to explore. The player walks and jumps the
// hero around in first person (V: over the shoulder), shoots with the mouse,
// throws grenades, takes over towers and does the side activities of
// MT.V3Actions. Shots go through the normal tower code (the hero's
// findTarget returns what is under the crosshair), so pops, bananas, XP,
// traits and abilities work exactly as they do in 2D. Effects, projectiles
// and texts without a model are drawn as billboards.
(function () {
  const U = MT.util;
  const CFG = MT.CFG;
  const PI = Math.PI;
  const FLY = 24; // flying mutants hover this far above their route in 2D
  const FLY_H = 58; // ...and this high in 3D
  const WALK = 175, SPRINT = 270; // px per second
  const JUMP = 360, JUMP2 = 320, GRAV = 980; // jump speeds and gravity (px/s, px/s²)
  const SENS = 0.0022; // mouse look, radians per pixel
  const CAM_BACK = 190, SHOULDER = 60;
  const FOV = 72;
  // images that lie flat on the ground instead of standing up
  const FLAT = { fx_ring: 1, fx_disc: 1, fx_swirl: 1, fx_vortex: 1, fx_shock: 1, fx_puddle: 1, fx_shadow: 1, fx_jellywave: 1 };
  const OVERLAY_DEPTH = 6680; // screen overlays from here up (flashes, banners, HUD)
  const SKY = {
    default: { top: '#4fa8f5', bottom: '#d9f1ff', fog: 0xcde9fb, sun: 1 },
    moon: { top: '#03040f', bottom: '#2b3160', fog: 0x1c2042, sun: 0.8 },
    volcano: { top: '#250806', bottom: '#b4421f', fog: 0x5e1f12, sun: 0.8 },
    lab: { top: '#0d131c', bottom: '#3c4d60', fog: 0x2b3746, sun: 0.75 },
    factory: { top: '#14110d', bottom: '#5a5246', fog: 0x3a342c, sun: 0.75 },
    bank: { top: '#140f05', bottom: '#5e4c22', fog: 0x3b3016, sun: 0.75 },
    avl: { top: '#011a2e', bottom: '#127296', fog: 0x0d5677, sun: 0.75, near: 380, far: 1500 },
    arctic: { top: '#7ab3e3', bottom: '#f1f8ff', fog: 0xe3f1ff, sun: 1 },
    desert: { top: '#62b0fa', bottom: '#ffe0a3', fog: 0xf6dcab, sun: 1.1 },
    city: { top: '#ff8a55', bottom: '#ffdcae', fog: 0xf2c79c, sun: 0.9 },
  };
  // first-person weapon: [gun, glow, sleeve]
  const VIEW_GUN = {
    gru: [0x90caf9, 0x4fc3f7, 0x2b2b33], lucy: [0xec407a, 0xff80ab, 0x26a6b5], nefario: [0x689f38, 0x9be15d, 0xeceff1],
    kevin: [0xffb300, 0xffe082, 0xffd83a], vector: [0x7b1fa2, 0xce93d8, 0xff8a3a], dru: [0xffc93c, 0xfff176, 0xf5f5f5],
    agnes: [0xfff59d, 0xff80ab, 0xff9ce6], elmacho: [0xd32f2f, 0xffcc80, 0xd32f2f],
  };
  // where a tower's shots leave its model (model space, before scaling)
  const TIP = { tesla: [0, 54, 0], farm: [0, 34, 0], lab: [0, 36, 0], sub: [0, 20, 12], catapult: [0, 34, -17], rocket: [12, 25, 26], sniper: [12, 22, 36], pilot: [0, 30, 0], omega: [27, 40, 26] };
  const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

  // ------------------------------------------------------------------ beams
  // Lasers and lightning (Phaser Graphics in 2D) become glowing ribbons; the
  // hero's shots leave glowing trails.
  class Beams {
    constructor(scene) {
      const T = THREE;
      this.max = 3500;
      this.pos = new Float32Array(this.max * 18);
      this.col = new Float32Array(this.max * 18);
      const geo = (this.geo = new T.BufferGeometry());
      geo.setAttribute('position', new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage));
      geo.setAttribute('color', new T.BufferAttribute(this.col, 3).setUsage(T.DynamicDrawUsage));
      this.mat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false });
      this.mesh = new T.Mesh(geo, this.mat);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 5;
      scene.add(this.mesh);
      this.c = new T.Color();
    }
    // res(x, y, isStart) -> 3D point for a 2D beam end
    update(beams, cam, res, trails) {
      this.n = 0;
      this.cam = cam;
      for (const b of beams) {
        const a = Math.max(0, b.life / b.max);
        const A = res(b.x1, b.y1, true), Bp = res(b.x2, b.y2, false);
        const pts = b.jag ? jagged(b.x1, b.y1, b.x2, b.y2) : [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }];
        const n = pts.length - 1;
        const P = pts.map((p, i) => {
          const f = n ? i / n : 0;
          return { x: p.x + (A.x - b.x1) * (1 - f) + (Bp.x - b.x2) * f, y: A.y + (Bp.y - A.y) * f, z: p.y + (A.z - b.y1) * (1 - f) + (Bp.z - b.y2) * f };
        });
        this.c.setHex(b.color);
        const { r, g, b: bl } = this.c;
        for (let i = 1; i < P.length; i++) {
          const p = P[i - 1], q = P[i];
          this.seg3(p.x, p.y, p.z, q.x, q.y, q.z, b.width * 3, r * 0.3 * a, g * 0.3 * a, bl * 0.3 * a);
          this.seg3(p.x, p.y, p.z, q.x, q.y, q.z, b.width, r * a, g * a, bl * a);
          this.seg3(p.x, p.y, p.z, q.x, q.y, q.z, Math.max(0.8, b.width * 0.4), a, a, a);
        }
      }
      for (const tr of trails || []) {
        const pts = tr.pts, k = pts.length;
        this.c.setHex(tr.color);
        for (let i = 1; i < k; i++) {
          const f = i / k, a = pts[i - 1], b = pts[i];
          this.seg3(a.x, a.y, a.z, b.x, b.y, b.z, tr.w * f, this.c.r * f, this.c.g * f, this.c.b * f);
          this.seg3(a.x, a.y, a.z, b.x, b.y, b.z, tr.w * f * 0.35, f, f, f);
        }
      }
      this.geo.setDrawRange(0, this.n * 6);
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.color.needsUpdate = true;
    }
    // a ribbon between two 3D points that turns its flat side to the camera
    seg3(ax, ha, az, bx, hb, bz, w, r, g, b) {
      if (this.n >= this.max) return;
      const dx = bx - ax, dy = hb - ha, dz = bz - az;
      const mx = (ax + bx) / 2 - this.cam.x, my = (ha + hb) / 2 - this.cam.y, mz = (az + bz) / 2 - this.cam.z;
      let sx = dy * mz - dz * my, sy = dz * mx - dx * mz, sz = dx * my - dy * mx;
      const l = Math.hypot(sx, sy, sz) || 1;
      const k = w / 2 / l;
      sx *= k; sy *= k; sz *= k;
      const v = [
        ax - sx, ha - sy, az - sz, ax + sx, ha + sy, az + sz, bx + sx, hb + sy, bz + sz,
        ax - sx, ha - sy, az - sz, bx + sx, hb + sy, bz + sz, bx - sx, hb - sy, bz - sz,
      ];
      const o = this.n * 18;
      for (let i = 0; i < 18; i++) this.pos[o + i] = v[i];
      for (let i = 0; i < 18; i += 3) {
        this.col[o + i] = r;
        this.col[o + i + 1] = g;
        this.col[o + i + 2] = b;
      }
      this.n++;
    }
  }

  function jagged(x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const n = Math.max(3, Math.min(12, Math.round(len / 18)));
    const nx = -dy / len, ny = dx / len;
    const pts = [{ x: x1, y: y1 }];
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const off = (Math.random() - 0.5) * Math.min(26, len * 0.22);
      pts.push({ x: x1 + dx * t + nx * off, y: y1 + dy * t + ny * off });
    }
    pts.push({ x: x2, y: y2 });
    return pts;
  }

  function skyTexture(sky) {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 256;
    const ctx = c.getContext('2d');
    const gr = ctx.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, sky.top);
    gr.addColorStop(0.75, sky.bottom);
    gr.addColorStop(1, sky.bottom);
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // a floating name tag (stations, gates)
  function labelSprite(w = 80) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true, fog: false }));
    s.scale.set(w, w / 4, 1);
    s.userData = { c, t, txt: '' };
    return s;
  }
  function setLabel(s, txt, sub, color) {
    const key = txt + '|' + sub + '|' + color;
    if (s.userData.txt === key) return;
    s.userData.txt = key;
    const ctx = s.userData.c.getContext('2d');
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(20,32,58,0.8)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(8, 4, 240, 56, 14);
    else ctx.rect(8, 4, 240, 56);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.font = `26px ${MT.FONT.title}`;
    ctx.fillText(txt, 128, 32);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 16px ${MT.FONT.body}`;
    ctx.fillText(sub, 128, 53);
    s.userData.t.needsUpdate = true;
  }

  const CSS = `
  .v3-hud{position:fixed;z-index:21;pointer-events:none;overflow:hidden;color:#fff;font-family:${MT.FONT.body};user-select:none}
  .v3-hud .t{font-family:${MT.FONT.title};letter-spacing:.5px;text-shadow:0 2px 0 #2a1d14,0 0 6px rgba(0,0,0,.55)}
  .v3-stats{position:absolute;left:14px;top:12px;display:flex;gap:10px;font-size:20px}
  .v3-stats span{background:rgba(27,51,92,.72);border:2px solid #24497f;border-radius:12px;padding:3px 11px}
  .v3-buffs{position:absolute;left:50%;top:12px;transform:translateX(-50%);display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:40%}
  .v3-buffs span{font-size:15px;border-radius:10px;padding:2px 9px;background:rgba(10,18,34,.7);border:2px solid currentColor}
  .v3-boss{position:absolute;left:50%;top:46px;transform:translateX(-50%);width:300px;text-align:center;font-size:15px}
  .v3-boss b{display:block;height:9px;margin-top:3px;background:rgba(0,0,0,.6);border-radius:5px;overflow:hidden;border:1px solid #000}
  .v3-boss b i{display:block;height:100%;background:linear-gradient(#ff7a6b,#d32f2f)}
  .v3-quests{position:absolute;left:14px;top:54px;display:flex;flex-direction:column;gap:4px;font-size:13px;max-width:300px}
  .v3-quests div{background:rgba(10,18,34,.66);border-left:4px solid #ffd83a;border-radius:6px;padding:3px 8px}
  .v3-quests div.done{border-color:#7be35a;opacity:.6;text-decoration:line-through}
  .v3-quests em{font-style:normal;color:#ffd83a;font-weight:bold}
  .v3-quests .gold{border-color:#ffd54f;color:#ffe082}
  .v3-next{position:absolute;right:12px;font-size:13px;background:rgba(10,18,34,.7);border-radius:8px;padding:4px 9px;max-width:210px;line-height:1.35}
  .v3-next b{font-family:${MT.FONT.title};color:#e040fb;font-weight:normal}
  .v3-cross{position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px 0 0 -17px}
  .v3-cross:before,.v3-cross:after{content:'';position:absolute;background:#fff;box-shadow:0 0 0 1.5px rgba(0,0,0,.6);border-radius:2px}
  .v3-cross:before{left:16px;top:3px;width:2px;height:28px}
  .v3-cross:after{top:16px;left:3px;height:2px;width:28px}
  .v3-cross i{position:absolute;inset:9px;border:2px solid rgba(255,255,255,.85);border-radius:50%;box-shadow:0 0 0 1px rgba(0,0,0,.45)}
  .v3-cross.on:before,.v3-cross.on:after{background:#ff5a4a}
  .v3-cross.on i{border-color:#ff5a4a}
  .v3-cross.crit:before,.v3-cross.crit:after{background:#ffd83a}
  .v3-cross.crit i{border-color:#ffd83a;inset:6px}
  .v3-hit{position:absolute;left:50%;top:50%;width:46px;height:46px;margin:-23px 0 0 -23px;opacity:0}
  .v3-hit i{position:absolute;width:11px;height:3px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.6);border-radius:2px}
  .v3-hit i:nth-child(1){left:1px;top:6px;transform:rotate(45deg)}
  .v3-hit i:nth-child(2){right:1px;top:6px;transform:rotate(-45deg)}
  .v3-hit i:nth-child(3){left:1px;bottom:6px;transform:rotate(-45deg)}
  .v3-hit i:nth-child(4){right:1px;bottom:6px;transform:rotate(45deg)}
  .v3-hit.kill i{background:#ff5a4a;width:14px}
  .v3-target{position:absolute;left:50%;top:calc(50% + 30px);transform:translateX(-50%);text-align:center;font-size:17px;white-space:nowrap}
  .v3-target b{display:block;width:120px;height:7px;margin:4px auto 0;background:rgba(0,0,0,.55);border-radius:4px;overflow:hidden}
  .v3-target b i{display:block;height:100%;background:#ff5a4a}
  .v3-prompt{position:absolute;left:50%;bottom:78px;transform:translateX(-50%);font-size:16px;background:rgba(10,18,34,.72);border:2px solid currentColor;border-radius:12px;padding:5px 14px;white-space:nowrap;display:none}
  .v3-prompt b{display:block;height:6px;margin-top:4px;background:rgba(255,255,255,.2);border-radius:3px;overflow:hidden}
  .v3-prompt b i{display:block;height:100%;background:currentColor}
  .v3-hp{position:absolute;left:50%;bottom:40px;transform:translateX(-50%);width:260px;text-align:center;font-size:13px}
  .v3-hp b{display:block;height:12px;background:rgba(0,0,0,.6);border:2px solid #24497f;border-radius:7px;overflow:hidden;margin-top:2px}
  .v3-hp b i{display:block;height:100%;background:linear-gradient(#8ef27a,#3fae2a);transition:width .15s}
  .v3-hp.low b i{background:linear-gradient(#ff8a7a,#d32f2f)}
  .v3-hint{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);font-size:12px;background:rgba(0,0,0,.42);border-radius:10px;padding:3px 12px;white-space:nowrap}
  .v3-abil{position:absolute;left:14px;bottom:14px;display:flex;gap:8px}
  .v3-abil div{position:relative;width:46px;height:46px;border-radius:50%;background:rgba(27,51,92,.8);border:2px solid #ffd83a;display:flex;align-items:center;justify-content:center}
  .v3-abil div.cd{border-color:#6b7d99;filter:grayscale(.7) brightness(.7)}
  .v3-abil img{width:36px;height:36px}
  .v3-abil em{position:absolute;right:-3px;top:-5px;font-style:normal;font-size:13px;background:#24497f;border-radius:6px;padding:0 4px;font-family:${MT.FONT.title}}
  .v3-abil u{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-decoration:none;font-size:17px;font-family:${MT.FONT.title};text-shadow:0 2px 0 #000}
  .v3-gren{position:absolute;right:14px;bottom:14px;width:58px;height:58px;border-radius:50%;background:rgba(27,51,92,.8);border:3px solid #7be35a;display:flex;align-items:center;justify-content:center;flex-direction:column;font-size:12px}
  .v3-gren.cd{border-color:#6b7d99;opacity:.7}
  .v3-gren span{font-family:${MT.FONT.title};font-size:20px}
  .v3-mini{position:absolute;right:12px;top:12px;border:3px solid #24497f;border-radius:10px;background:#1b335c;box-shadow:0 3px 10px rgba(0,0,0,.4)}
  .v3-toast{position:absolute;left:50%;top:76px;transform:translateX(-50%);font-size:17px;background:rgba(27,51,92,.85);border:2px solid #ffd83a;border-radius:12px;padding:6px 16px;opacity:0;transition:opacity .25s;max-width:70%;text-align:center}
  .v3-banner{position:absolute;left:0;right:0;top:25%;text-align:center;font-size:46px;opacity:0;transition:opacity .3s}
  .v3-banner small{display:block;font-size:19px;font-family:${MT.FONT.body};color:#fff}
  .v3-hurt{position:absolute;inset:0;box-shadow:inset 0 0 120px 30px rgba(255,30,30,.75);opacity:0;transition:opacity .15s}
  .v3-ko{position:absolute;inset:0;display:none;align-items:center;justify-content:center;flex-direction:column;background:rgba(60,0,0,.45);font-size:48px;color:#ff8a80;backdrop-filter:grayscale(1)}
  .v3-ko small{font-size:18px;font-family:${MT.FONT.body};color:#fff}
  .v3-lock{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;background:rgba(10,18,34,.55);font-size:30px;text-align:center}
  .v3-lock small{font-size:15px;font-family:${MT.FONT.body};opacity:.94;line-height:1.55}
  `;

  class View3D {
    constructor(game) {
      this.g = game;
      this.active = false;
      this.built = false;
      this.firstPerson = true;
      this.keys = {};
      this.yaw = 0;
      this.pitch = 0.15;
      this.firing = false;
      this.locked = false;
      this.aim = null; // mutant under the crosshair
      this.critAim = false; // ...and aimed at its head (first person)
      this.aimPoint = null; // the 3D point under the crosshair
      this.ground = null; // where the crosshair meets the ground (map px)
      this.ctrl = null; // a tower the player steers
      this.zoom = false;
      this.hy = 0; // the hero's feet (world height)
      this.vy = 0;
      this.air = false;
      this.jumps = 0;
      this.walk = 0;
      this.bob = 0;
      this.buffT = 0;
      this.frameNo = 0;
      this.kick = 0;
      this.trails = [];
      this.meshes = new Map(); // billboards: Phaser object / particle -> THREE.Mesh
      this.texBase = new Map();
      this.texFrame = new Map();
      this.inst = new Map(); // mutant type -> instanced mesh
      this.instByMesh = new Map();
      this.towerMesh = new Map(); // tower -> mesh
      this.info = new Map();
      this.towerOf = new Map();
      this.icons = {};
      this.actions = new MT.V3Actions(this);
      const d = (this.dummy = {
        x: 0, y: 0, dist: 0, radius: 8, dead: false, boss: false, burrowed: false, camo: false, flying: false,
        id: -7, def: { rbe: 0 }, remaining: 0, speedNow: () => 0,
      });
      d.path = { at: () => ({ x: d.x, y: d.y }) };
      this.H = (x, y) => (this.terrain ? this.terrain.height(x, y) : 0);
    }

    // ---------------------------------------------------------------- game hooks
    step(dt) {
      this.actions.step(dt);
    }
    rateMul(t) {
      return this.actions.rateMul(t);
    }
    heroProj(p, t) {
      return this.actions.heroProj(p, t);
    }
    huntMove(e, moved, dt) {
      this.actions.huntMove(e, moved, dt);
    }
    onPop(e, tower) {
      this.actions.onPop(e, tower);
      if (!this.active || !this.built) return;
      const h = this.hero;
      if (tower && (tower === h || tower === this.ctrl)) this.hitT = { t: 0.22, kill: true };
      if (Math.hypot(e.x - h.x, e.y - h.y) > 900) return;
      const L = this.conf.list;
      const n = e.boss ? 48 : 9;
      const base = this.H(e.x, e.y) + (e.flying ? FLY_H : 0) + e.radius * 1.3;
      const cols = e.boss ? [0x8e44c9, 0x3a6fb7, 0xffd83a, 0xff5252] : [0x8e44c9, 0x3a6fb7, 0x2b2b30, 0xc490ea];
      const big = e.boss ? 2 : 1;
      for (let i = 0; i < n; i++) {
        if (L.length >= this.conf.cap) L.shift();
        const a = Math.random() * PI * 2, sp = (60 + Math.random() * 120) * big;
        L.push({
          x: e.x, y: base, z: e.y, vx: Math.cos(a) * sp, vy: 120 + Math.random() * 200 * big, vz: Math.sin(a) * sp,
          rx: Math.random() * 6, ry: Math.random() * 6, spin: (Math.random() - 0.5) * 18,
          s: (e.boss ? 4.5 : 2.4) * (0.6 + Math.random() * 0.7), c: cols[i % cols.length], t: 1.2 + Math.random() * 0.8,
        });
      }
    }

    // hero body state (used by the actions)
    heroFeet() {
      return this.hy;
    }
    heroAir() {
      return this.hero ? this.hy - this.H(this.hero.x, this.hero.y) : 0;
    }

    onHurt(n, src) {
      this.hurtFlash = 0.35;
      this.g.trauma = Math.min(1, (this.g.trauma || 0) + 0.25);
      MT.Audio.play('clank');
      // knocked back a little
      const h = this.hero;
      if (src) {
        const dx = h.x - src.x, dy = h.y - src.y, d = Math.hypot(dx, dy) || 1;
        this.moveHero(h.x + (dx / d) * 12, h.y + (dy / d) * 12);
      }
    }

    onKnockOut() {
      this.releaseControl(true);
      this.firing = false;
      this.banner('KNOCKED OUT!', '#ff5a4a', 'The hunters got you. Back in a few seconds...');
      MT.Audio.play('defeat');
    }

    respawn() {
      const h = this.hero, a = this.actions;
      a.hp = a.hpMax;
      if (this.home && h) {
        h.x = this.home.x;
        h.y = this.home.y;
        this.hy = this.H(h.x, h.y);
        this.vy = 0;
      }
      this.toast('Back on your feet!', 1500);
    }

    takeControl(t) {
      this.ctrl = t;
      t.manual = true;
      this.zoom = false;
      this.firing = false;
      this.toast(`You are steering the ${t.def.name}: +50% damage. E lets go.`, 2200);
      MT.Audio.play('click');
    }

    releaseControl(quiet) {
      const t = this.ctrl;
      if (!t) return;
      t.manual = false;
      this.ctrl = null;
      this.zoom = false;
      if (!quiet) this.toast('Back on foot.', 1000);
    }

    // ---------------------------------------------------------------- setup
    build() {
      const T = THREE;
      const g = this.g;
      const W = CFG.MAP_W, H = CFG.H;
      const r = (this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
      r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      r.outputColorSpace = T.SRGBColorSpace;
      r.shadowMap.enabled = true;
      r.shadowMap.type = T.PCFSoftShadowMap;
      const cv = (this.canvas = r.domElement);
      Object.assign(cv.style, { position: 'fixed', zIndex: 20, display: 'none', cursor: 'crosshair' });
      document.body.appendChild(cv);
      const scene = (this.scene = new T.Scene());
      const sky = (this.sky = SKY[g.mapDef.id] || SKY.default);
      scene.background = skyTexture(sky);
      scene.fog = new T.Fog(sky.fog, sky.near || 1000, sky.far || 3200);
      scene.add(new T.HemisphereLight(0xffffff, 0x8a7a66, 1.75 * sky.sun));
      const sun = new T.DirectionalLight(0xfff4e0, 1.9 * sky.sun);
      sun.position.set(W / 2 - 520, 1000, H / 2 - 640);
      sun.target.position.set(W / 2, 0, H / 2);
      scene.add(sun.target);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900, near: 100, far: 2800 });
      sun.shadow.camera.updateProjectionMatrix();
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.8;
      scene.add(sun);
      this.cam = new T.PerspectiveCamera(FOV, 16 / 9, 1.5, 8000);
      scene.add(this.cam);
      this.geo = new T.PlaneGeometry(1, 1);
      this.toon = MT.V3Models.material();
      this.toonCamo = MT.V3Models.material({ transparent: true, opacity: 0.42, depthWrite: false });
      this.terrain = new MT.V3Terrain(g);
      this.terrain.build(scene, r);
      this.actions.setup();
      this.beams = new Beams(scene);
      this.ray = new T.Raycaster();
      this.center = new T.Vector2(0, 0);
      this.tmp = { m: new T.Matrix4(), q: new T.Quaternion(), e: new T.Euler(0, 0, 0, 'YXZ'), p: new T.Vector3(), s: new T.Vector3(), c: new T.Color(), v: new T.Vector3() };
      this.buildSky();
      this.buildConfetti();
      this.buildStations();
      this.buildGates();
      this.buildGolden();
      this.buildHelpers();
      this.buildViewGun();
      this.buildHud();
      this.bindInput();
      this.built = true;
    }

    // sun, clouds, stars
    buildSky() {
      const T = THREE, g = this.g;
      const W = CFG.MAP_W, H = CFG.H;
      const th = this.terrain.th;
      const id = g.mapDef.id;
      const dir = new T.Vector3(-0.42, 0.42, -0.6).normalize();
      const centre = new T.Vector3(W / 2, 0, H / 2);
      if (th.outer === 'walls' || id === 'avl') return;
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const ctx = c.getContext('2d');
      const gr = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      const sunCol = id === 'volcano' ? '255,120,60' : id === 'city' ? '255,190,120' : '255,250,220';
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.18, 'rgba(' + sunCol + ',1)');
      gr.addColorStop(0.4, 'rgba(' + sunCol + ',0.35)');
      gr.addColorStop(1, 'rgba(' + sunCol + ',0)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, 128, 128);
      const st = new T.CanvasTexture(c);
      st.colorSpace = T.SRGBColorSpace;
      if (id === 'moon') {
        const earth = new T.Mesh(new T.SphereGeometry(150, 32, 24), new T.MeshLambertMaterial({ color: 0x3a7bd5, fog: false }));
        earth.position.copy(centre).addScaledVector(dir, 3600);
        this.scene.add(earth);
        const land = new T.Mesh(new T.SphereGeometry(151, 12, 9), new T.MeshLambertMaterial({ color: 0x4caf50, fog: false, transparent: true, opacity: 0.85 }));
        land.scale.set(1, 0.7, 0.5);
        land.position.copy(earth.position);
        this.scene.add(land);
        const pts = [];
        const rnd = MT.Draw.rng(9);
        for (let i = 0; i < 900; i++) {
          const a = rnd() * PI * 2, b = Math.acos(rnd() * 0.95);
          pts.push(centre.x + Math.cos(a) * Math.sin(b) * 4500, Math.cos(b) * 4500, centre.z + Math.sin(a) * Math.sin(b) * 4500);
        }
        const sg = new T.BufferGeometry();
        sg.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
        this.scene.add(new T.Points(sg, new T.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, fog: false })));
        return;
      }
      const sun = new T.Sprite(new T.SpriteMaterial({ map: st, blending: T.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
      sun.scale.set(900, 900, 1);
      sun.position.copy(centre).addScaledVector(dir, 4200);
      this.scene.add(sun);
      const B = new MT.V3Models.Builder();
      const rnd = MT.Draw.rng((g.mapDef.seed || 1) * 11);
      const cc = id === 'volcano' ? [0x5a4a46, 0x463936] : id === 'city' ? [0xffe0c0, 0xffd0a8] : [0xffffff, 0xeef4ff];
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * PI * 2 + rnd() * 0.3, rad = 1100 + rnd() * 1300;
        const cx = Math.cos(a) * rad, cz = Math.sin(a) * rad, cy = 480 + rnd() * 300;
        for (let k = 0; k < 6; k++) {
          const rr = 40 + rnd() * 45;
          B.sphere(rr, cc[k % 2], cx + (k - 2.5) * 44 + rnd() * 20, cy + rnd() * 26 + (k % 3 === 1 ? 24 : 0), cz + (rnd() - 0.5) * 60, 1.1, 0.65, 1);
        }
      }
      this.clouds = new T.Mesh(B.build(), MT.V3Models.material());
      this.clouds.position.copy(centre);
      this.scene.add(this.clouds);
    }

    buildConfetti() {
      const T = THREE;
      const cap = 900;
      const m = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), MT.V3Models.material({ vertexColors: false }), cap);
      m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
      this.conf = { mesh: m, list: [], cap };
    }

    updateConfetti(dt) {
      const { mesh, list } = this.conf;
      const { m: M, q, e: eu, p, s, c } = this.tmp;
      let n = 0;
      for (let i = list.length - 1; i >= 0; i--) {
        const o = list[i];
        o.t -= dt;
        if (o.t <= 0) {
          list.splice(i, 1);
          continue;
        }
        o.vy -= 560 * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        o.z += o.vz * dt;
        const fl = this.H(o.x, o.z) + o.s * 0.5;
        if (o.y < fl) {
          o.y = fl;
          o.vy *= -0.3;
          o.vx *= 0.55;
          o.vz *= 0.55;
          o.spin *= 0.5;
        }
        o.rx += o.spin * dt;
        p.set(o.x, o.y, o.z);
        eu.set(o.rx, o.ry + o.rx * 0.5, 0);
        q.setFromEuler(eu);
        const k = o.s * Math.min(1, o.t * 2.5);
        s.set(k, k * 0.35, k);
        M.compose(p, q, s);
        mesh.setMatrixAt(n, M);
        c.setHex(o.c);
        mesh.setColorAt(n, c);
        n++;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }

    buildStations() {
      const T = THREE;
      this.stationObjs = this.actions.stations.map((s) => {
        const grp = new T.Group();
        const m = MT.V3Models.withOutline(MT.V3Models.stationGeo(s.id), this.toon);
        m.castShadow = true;
        grp.add(m);
        const ring = new T.Mesh(new T.RingGeometry(36, 42, 40), new T.MeshBasicMaterial({ color: s.color, transparent: true, opacity: 0.85, side: T.DoubleSide, depthWrite: false }));
        ring.rotation.x = -PI / 2;
        ring.position.y = 0.6;
        grp.add(ring);
        const beam = new T.Mesh(new T.CylinderGeometry(5, 9, 520, 10, 1, true), new T.MeshBasicMaterial({ color: s.color, transparent: true, opacity: 0.22, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false }));
        beam.position.y = 260;
        grp.add(beam);
        const label = labelSprite();
        label.position.y = 80;
        grp.add(label);
        // level pips
        const pips = [0, 1, 2].map((i) => {
          const p = new T.Mesh(new T.SphereGeometry(3, 8, 6), new T.MeshBasicMaterial({ color: 0x555555 }));
          p.position.set(-9 + i * 9, 62, 0);
          grp.add(p);
          return p;
        });
        grp.position.set(s.x, this.H(s.x, s.y), s.y);
        this.scene.add(grp);
        return { s, grp, ring, beam, label, m, pips };
      });
      this.crateObjs = new Map();
    }

    // the Wave Gates: a sign with the next round and its mutants waiting behind the gate
    buildGates() {
      this.gateObjs = this.terrain.gates.map((gt) => {
        const label = labelSprite(130);
        label.position.set(gt.x, this.H(gt.x, gt.y) + 118, gt.y);
        this.scene.add(label);
        return { gt, label };
      });
      this.pen = new Map(); // type -> instanced mesh of waiting mutants
      this.penKey = null;
    }

    updatePens(time) {
      const g = this.g, T = THREE;
      const n = g.round + 1;
      const key = n + '|' + g.mode;
      if (key !== this.penKey) {
        this.penKey = key;
        let groups = [];
        if (g.mode !== 'boss' && (g.freeplay || g.sandbox || n <= g.diff.rounds)) groups = MT.Rounds.get(n) || [];
        const agg = [];
        groups.forEach((gr) => {
          let a = agg.find((o) => o.type === gr.type && !!o.camo === !!gr.camo);
          if (!a) agg.push((a = { type: gr.type, camo: gr.camo, fort: gr.fort, count: 0 }));
          a.count += gr.count;
        });
        agg.sort((a, b) => MT.ENEMIES[b.type].rbe - MT.ENEMIES[a.type].rbe);
        this.nextWave = { n, agg, total: agg.reduce((s, a) => s + a.count, 0) };
        // who stands in the pen (at most 30, each type at least once)
        const show = [];
        let room = 30;
        for (const a of agg) {
          const k = Math.max(1, Math.min(a.count, Math.round((a.count / Math.max(1, this.nextWave.total)) * 30)));
          for (let i = 0; i < k && room > 0; i++, room--) show.push(a.type);
        }
        this.penShow = show;
        for (const m of this.pen.values()) m.count = 0;
      }
      const show = this.penShow || [];
      const { m: M, q, e: eu, p, s } = this.tmp;
      const counts = {};
      for (const go of this.gateObjs) {
        const gt = go.gt;
        const nw = this.nextWave;
        setLabel(go.label, nw.agg.length ? `NEXT: ROUND ${nw.n}` : 'NO MORE WAVES', nw.agg.length ? `${nw.total} mutants${nw.agg.some((a) => a.camo) ? ' · Camo!' : ''}${nw.agg.some((a) => MT.ENEMIES[a.type].flying) ? ' · flyers!' : ''}` : '', '#e040fb');
        // stand them in rows inside the pen, facing the map
        const face = Math.atan2(-gt.dx, -gt.dy);
        const px = -gt.dy, py = gt.dx;
        show.forEach((type, i) => {
          const def = MT.ENEMIES[type];
          let mesh = this.pen.get(type);
          if (!mesh) {
            mesh = new T.InstancedMesh(MT.V3Models.enemyGeo(type, def.radius), this.toon, 40);
            mesh.frustumCulled = false;
            mesh.castShadow = true;
            mesh.count = 0;
            this.scene.add(mesh);
            this.pen.set(type, mesh);
          }
          const row = Math.floor(i / 6), col = (i % 6) - 2.5;
          const x = gt.pen.x + px * col * 22 + gt.dx * (row * 26 - 40), y = gt.pen.y + py * col * 22 + gt.dy * (row * 26 - 40);
          const bob = Math.abs(Math.sin(time * 0.006 + i)) * 2;
          p.set(x, this.H(x, y) + bob + (def.flying ? 30 : 0), y);
          eu.set(0, face + Math.sin(time * 0.002 + i) * 0.3, 0);
          q.setFromEuler(eu);
          const k = def.boss ? 0.45 : 1;
          s.set(k, k, k);
          M.compose(p, q, s);
          const c = (counts[type] = (counts[type] || 0) + 1) - 1;
          if (c < 40) mesh.setMatrixAt(c, M);
        });
      }
      for (const [type, mesh] of this.pen) {
        mesh.count = Math.min(40, counts[type] || 0);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }

    buildGolden() {
      const T = THREE;
      const B = new MT.V3Models.Builder();
      B.torus(8, 3, 0xffd54f, 0, 10, 0, 0, PI / 2, 0.4, PI * 0.8);
      B.cyl(1, 3, 0x6d4c41, 2, 18, 0);
      const geo = B.build();
      const mat = MT.V3Models.material({ emissive: 0x6b4c00 });
      const ghost = MT.V3Models.material({ transparent: true, opacity: 0.25, depthWrite: false });
      this.goldObjs = (this.actions.golden || []).map((o) => {
        const m = new T.Mesh(geo, o.got ? ghost : mat);
        if (!o.got) {
          const halo = new T.Mesh(new T.SphereGeometry(14, 14, 10), new T.MeshBasicMaterial({ color: 0xffe082, transparent: true, opacity: 0.25, blending: T.AdditiveBlending, depthWrite: false }));
          halo.position.y = 10;
          m.add(halo);
        }
        m.castShadow = true;
        m.position.set(o.x, o.z, o.y);
        this.scene.add(m);
        return { o, m, ghost };
      });
    }

    buildHelpers() {
      const T = THREE;
      const ringGeo = new T.RingGeometry(0.97, 1, 72);
      const mk = (color) => {
        const m = new T.Mesh(ringGeo, new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: T.DoubleSide, depthTest: false, depthWrite: false, fog: false }));
        m.rotation.x = -PI / 2;
        m.renderOrder = 9;
        m.visible = false;
        this.scene.add(m);
        return m;
      };
      this.selRing = mk(0xffffff);
      this.ghostRing = mk(0x7be35a);
      this.ghostMat = MT.V3Models.material({ transparent: true, opacity: 0.55, depthWrite: false });
      this.ghost = new T.Mesh(this.geo, this.ghostMat);
      this.ghost.visible = false;
      this.scene.add(this.ghost);
      this.heroMat = MT.V3Models.material({ transparent: true, opacity: 1 });
      this.grenadeGeo = new T.SphereGeometry(4.5, 12, 9);
      this.grenadeMat = MT.V3Models.material({ vertexColors: false, color: 0x558b2f });
      this.grenadeObjs = new Map();
      // the blob under the hero's feet while jumping (where you will land)
      this.landMark = new T.Mesh(new T.CircleGeometry(10, 18), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
      this.landMark.rotation.x = -PI / 2;
      this.scene.add(this.landMark);
    }

    // the hero's weapon at the bottom right of the screen (first person), one per power weapon
    buildViewGun() {
      const T = THREE;
      const C = MT.V3Models.C;
      const [gc, glow, sleeve] = VIEW_GUN[this.g.heroId] || VIEW_GUN.gru;
      const mk = (fn) => {
        const B = new MT.V3Models.Builder();
        B.capsule(2.6, 12, sleeve, 0, -3, 9, PI / 2, 0, 0);
        B.sphere(3.2, C.skin, 0, -2, 1);
        fn(B);
        return B.build();
      };
      this.gunGeos = {
        base: mk((B) => {
          if (this.g.heroId === 'elmacho') B.sphere(4.5, C.skin, 0, -1, -2);
          else {
            B.cyl(1.7, 14, gc, 0, 0, -5, PI / 2, 0, 0);
            B.box(2.2, 4.5, 3, 0x2b2b30, 0, -3, 0);
            B.sphere(2.3, glow, 0, 0, -12.5);
          }
        }),
        minigun: mk((B) => {
          for (let i = 0; i < 5; i++) B.cyl(0.8, 18, 0xffc107, Math.cos(i * 1.256) * 2, Math.sin(i * 1.256) * 2, -7, PI / 2, 0, 0);
          B.cyl(3.4, 5, 0x5d4037, 0, 0, 1, PI / 2, 0, 0);
          B.torus(3, 0.8, 0xffe135, 0, 0, -15);
        }),
        rocket: mk((B) => {
          B.cyl(3.3, 20, 0x556b2f, 0, 1, -5, PI / 2, 0, 0);
          B.cone(2.8, 5, C.red, 0, 1, -16, -PI / 2, 0, 0);
          B.box(2.2, 5, 3, 0x2b2b30, 0, -3, 1);
        }),
        freeze: mk((B) => {
          B.cyl(2.6, 16, 0x90caf9, 0, 0, -6, PI / 2, 0, 0);
          B.sphere(3.6, 0x4fc3f7, 0, 0, -15);
          B.box(5, 2, 6, 0xe1f5fe, 0, 3, -4);
        }),
      };
      const gun = (this.viewGun = new T.Mesh(this.gunGeos.base, MT.V3Models.material({ fog: false })));
      gun.renderOrder = 10;
      this.flash = new T.Mesh(new T.SphereGeometry(3, 10, 8), new T.MeshBasicMaterial({ color: glow, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
      this.flash.position.set(0, 0, -15);
      gun.add(this.flash);
      gun.scale.setScalar(0.5);
      gun.position.set(6, -5.5, -13);
      this.cam.add(gun);
    }

    buildHud() {
      if (!document.getElementById('v3-css')) {
        const st = document.createElement('style');
        st.id = 'v3-css';
        document.head.appendChild(st);
      }
      document.getElementById('v3-css').textContent = CSS;
      const d = (this.hudEl = document.createElement('div'));
      d.className = 'v3-hud';
      d.style.display = 'none';
      d.innerHTML = `
        <div class="v3-hurt"></div>
        <div class="v3-stats t"><span class="v3-lives"></span><span class="v3-cash"></span><span class="v3-round"></span><span class="v3-level"></span></div>
        <div class="v3-quests"></div>
        <div class="v3-buffs t"></div>
        <div class="v3-boss t"></div>
        <canvas class="v3-mini"></canvas>
        <div class="v3-next"></div>
        <div class="v3-cross"><i></i></div>
        <div class="v3-hit"><i></i><i></i><i></i><i></i></div>
        <div class="v3-target t"></div>
        <div class="v3-prompt t"><span></span><b><i></i></b></div>
        <div class="v3-hp t"><span></span><b><i></i></b></div>
        <div class="v3-abil"></div>
        <div class="v3-gren"><span>G</span><small>grenade</small></div>
        <div class="v3-hint">WASD walk · Space jump (x2) · Shift sprint · Click shoot · G grenade · E use / take over tower · F pep talk · V view · Enter next round · K 2D</div>
        <div class="v3-toast t"></div>
        <div class="v3-banner t"></div>
        <div class="v3-ko t">KNOCKED OUT<small></small></div>
        <div class="v3-lock t">CLICK TO PLAY<small>Explore the land around the map: stations (hold E), crates, golden bananas, the Wave Gate.<br>Space jumps (twice in the air) · G throws a grenade · E at a tower: take control (+50% damage)<br>Hunters leave the track to chase you: watch your health!<br>Esc frees the mouse (for the shop) · Enter starts the next round · K switches back to 2D</small></div>`;
      document.body.appendChild(d);
      const q = (c) => d.querySelector(c);
      this.el = {
        lives: q('.v3-lives'), cash: q('.v3-cash'), round: q('.v3-round'), level: q('.v3-level'), hit: q('.v3-hit'),
        cross: q('.v3-cross'), target: q('.v3-target'), abil: q('.v3-abil'), toast: q('.v3-toast'), banner: q('.v3-banner'),
        lock: q('.v3-lock'), mini: q('.v3-mini'), buffs: q('.v3-buffs'), boss: q('.v3-boss'), prompt: q('.v3-prompt'),
        promptTxt: q('.v3-prompt span'), promptBar: q('.v3-prompt i'), quests: q('.v3-quests'), next: q('.v3-next'),
        hp: q('.v3-hp'), hpTxt: q('.v3-hp span'), hpBar: q('.v3-hp i'), gren: q('.v3-gren'), hurt: q('.v3-hurt'), ko: q('.v3-ko'), koTxt: q('.v3-ko small'),
      };
      const mini = this.terrain.mini;
      this.el.mini.width = mini.width;
      this.el.mini.height = mini.height;
      this.el.next.style.top = mini.height + 24 + 'px';
      this.miniCtx = this.el.mini.getContext('2d');
      this.last = {};
    }

    bindInput() {
      const KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, KeyE: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, ShiftLeft: 1, ShiftRight: 1 };
      this.onKeyDown = (e) => {
        if (!this.active || this.g.paused) return;
        if (KEYS[e.code]) {
          if (e.code === 'KeyE' && !e.repeat) this.actions.press();
          this.keys[e.code] = true;
          if (e.code.startsWith('Arrow')) e.preventDefault();
        }
        if (e.repeat) return;
        if (e.code === 'Space') {
          e.preventDefault();
          this.jump();
        }
        if (e.code === 'KeyV' && !this.ctrl) this.setView(!this.firstPerson);
        if (e.code === 'KeyG') this.actions.throwGrenade();
        if (e.code === 'KeyF') this.actions.pep();
      };
      this.onKeyUp = (e) => {
        if (KEYS[e.code]) this.keys[e.code] = false;
      };
      this.onBlur = () => {
        this.keys = {};
        this.firing = false;
      };
      this.onDown = (e) => {
        if (!this.active) return;
        e.preventDefault();
        MT.Audio.init();
        if (!this.locked) {
          this.lock();
          return;
        }
        if (e.button === 2) {
          if (this.ctrl) this.zoom = true;
          else this.rightClick();
          return;
        }
        if (e.button !== 0) return;
        if (!this.groundClick()) this.firing = true;
      };
      this.onUp = (e) => {
        if (e.button === 0) this.firing = false;
        if (e.button === 2) this.zoom = false;
      };
      this.onMove = (e) => {
        if (!this.active || !this.locked) return;
        const k = this.cam ? this.cam.fov / FOV : 1;
        this.yaw += (e.movementX || 0) * SENS * k;
        const fp = this.firstPerson || this.ctrl;
        this.pitch = U.clamp(this.pitch + (e.movementY || 0) * SENS * k, fp ? -1.2 : -0.45, fp ? 1.35 : 1.1);
      };
      this.onLock = () => {
        this.locked = document.pointerLockElement === this.canvas;
        if (!this.locked) {
          this.firing = false;
          this.zoom = false;
          this.keys = {};
        }
      };
      this.onMenu = (e) => e.preventDefault();
      window.addEventListener('keydown', this.onKeyDown, true);
      window.addEventListener('keyup', this.onKeyUp, true);
      window.addEventListener('blur', this.onBlur);
      this.canvas.addEventListener('mousedown', this.onDown);
      document.addEventListener('mouseup', this.onUp);
      document.addEventListener('mousemove', this.onMove);
      document.addEventListener('pointerlockchange', this.onLock);
      this.canvas.addEventListener('contextmenu', this.onMenu);
    }

    setView(fp) {
      this.firstPerson = fp;
      if (!fp) this.pitch = U.clamp(this.pitch, -0.45, 1.1);
      this.toast(fp ? 'First person: FOCUS! Double damage, headshots deal x3.' : 'Third person: a better overview, no Focus bonus.', 2000);
    }

    jump() {
      if (this.ctrl || this.actions.ko > 0 || !this.hero) return;
      if (!this.air) {
        this.vy = JUMP;
        this.air = true;
        this.jumps = 1;
        MT.Audio.play('hover');
      } else if (this.jumps < 2) {
        this.vy = JUMP2;
        this.jumps = 2;
        this.g.fx.puffs.explode(4, this.hero.x, this.hero.y);
        MT.Audio.play('jet');
      }
    }

    // ------------------------------------------------------------ switching
    toggle() {
      if (this.active) this.exit();
      else this.enter();
    }

    lock() {
      try {
        const pr = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
        if (pr && pr.catch) pr.catch(() => {});
      } catch (e) {
        /* needs a click first */
      }
    }

    enter() {
      const g = this.g;
      if (!window.THREE) return g.hud.toast('3D mode needs lib/three.min.js');
      if (g.over) return;
      const h = g.towers.find((t) => t.hero);
      if (!h) {
        g.hud.toast(`Place ${g.heroDef.name} first (hotkey ${g.heroDef.key}), then press K to play in 3D!`, 3200);
        return;
      }
      if (!this.built) this.build();
      if (g.placing) g.cancelPlacing();
      if (g.moving) g.cancelMove();
      if (g.selected) g.select(null);
      this.hero = h;
      h.manual = true;
      this.home = { x: h.x, y: h.y };
      this.hy = this.H(h.x, h.y);
      this.vy = 0;
      this.air = false;
      this.active = true;
      this.faceTrack();
      this.canvas.style.display = '';
      this.hudEl.style.display = '';
      this.layout(true);
      const hud = g.hud;
      this.toastPatched = Object.prototype.hasOwnProperty.call(hud, 'toast');
      const orig = hud.toast;
      hud.toast = (msg, ...rest) => {
        this.toast(msg, rest[0]);
        return orig.call(hud, msg, ...rest);
      };
      const fx = g.fx;
      const big = fx.bigText;
      fx.bigText = (str, color, size, sub) => {
        this.banner(str, color, sub);
        return big.call(fx, str, color, size, sub);
      };
      if (!this.actions.quests.length) this.actions.newQuests();
      this.lock();
      this.toast(`3D HERO MODE: you are ${g.heroDef.name}! Explore, hunt and help your towers.`, 2800);
      MT.Audio.play('chord');
    }

    // quiet: the scene is shutting down (its HUD is already gone)
    exit(quiet) {
      if (!this.active) return;
      const g = this.g;
      this.releaseControl(true);
      this.active = false;
      this.firing = false;
      this.keys = {};
      this.actions.despawnHunters();
      const h = this.hero;
      if (h) {
        h.manual = false;
        // back to a spot the 2D game allows (off the map / on a tower: where it started)
        if (this.home && !(this.terrain.inMap(h.x, h.y) && g.canPlace(h.x, h.y, h.def.size || 18, { ignore: h }))) {
          h.x = this.home.x;
          h.y = this.home.y;
        }
      }
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
      this.canvas.style.display = 'none';
      this.hudEl.style.display = 'none';
      if (!this.toastPatched) delete g.hud.toast;
      delete g.fx.bigText;
      if (quiet) return;
      g.recalcBuffs();
      if (!g.over) g.hud.toast('Back to 2D. Press K to jump back into 3D!');
    }

    destroy() {
      if (!this.built) return;
      this.exit(true);
      window.removeEventListener('keydown', this.onKeyDown, true);
      window.removeEventListener('keyup', this.onKeyUp, true);
      window.removeEventListener('blur', this.onBlur);
      document.removeEventListener('mouseup', this.onUp);
      document.removeEventListener('mousemove', this.onMove);
      document.removeEventListener('pointerlockchange', this.onLock);
      for (const t of this.texFrame.values()) t.dispose();
      for (const t of this.texBase.values()) t.dispose();
      this.scene.traverse((o) => {
        if (o.geometry && o.geometry !== this.geo) o.geometry.dispose();
        if (o.material) [].concat(o.material).forEach((m) => {
          if (m.map) m.map.dispose();
          m.dispose();
        });
      });
      this.renderer.dispose();
      this.canvas.remove();
      this.hudEl.remove();
      this.built = false;
    }

    faceTrack() {
      const h = this.hero;
      let best = null, bd = 1e18;
      for (const p of this.g.paths) {
        const pts = p.pts;
        for (let i = 0; i < pts.length; i += 3) {
          const d = U.dist2(h.x, h.y, pts[i].x, pts[i].y);
          if (d < bd) {
            bd = d;
            best = pts[Math.min(pts.length - 1, i + 40)];
          }
        }
      }
      if (best) this.yaw = Math.atan2(best.y - h.y, best.x - h.x);
      this.pitch = 0.12;
    }

    layout(force) {
      const rc = MT.game.canvas.getBoundingClientRect();
      const k = rc.width / CFG.W;
      const x = Math.round(rc.left), y = Math.round(rc.top);
      const w = Math.round(CFG.MAP_W * k), h = Math.round(rc.height);
      const l = this.last;
      if (!force && l.x === x && l.y === y && l.w === w && l.h === h) return;
      Object.assign(l, { x, y, w, h });
      for (const el of [this.canvas, this.hudEl]) Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      this.renderer.setSize(w, h, false);
      this.cam.aspect = w / h;
      this.cam.updateProjectionMatrix();
    }

    // ------------------------------------------------------------ the frame
    update(dt) {
      if (!this.active) return;
      const g = this.g;
      if (g.over || g.towers.indexOf(this.hero) < 0) {
        this.exit();
        return;
      }
      if (this.ctrl && g.towers.indexOf(this.ctrl) < 0) this.releaseControl();
      const hud = g.hud;
      const hide = g.paused || hud.powersOpen || (hud.sbPanel && hud.sbPanel.visible) || hud.cheatOpen;
      this.canvas.style.display = hide ? 'none' : '';
      this.hudEl.style.display = hide ? 'none' : '';
      if (hide) {
        if (document.pointerLockElement === this.canvas) document.exitPointerLock();
        return;
      }
      const time = performance.now();
      this.actions.setLevel(this.hero.level);
      this.layout();
      this.move(dt);
      this.updateCamera(dt);
      this.syncEnemies(time);
      this.syncTowers(time, dt);
      this.syncActions(time);
      this.updatePens(time);
      this.syncHelpers();
      this.shots3D();
      this.mirror();
      this.beams.update(g.fx.beams, this.cam.position, (x, y, s) => this.beamEnd(x, y, s), this.trails);
      this.terrain.update(time);
      this.updateConfetti(dt);
      if (this.clouds) this.clouds.rotation.y = time * 0.0000045;
      this.updateViewGun(dt);
      this.renderer.render(this.scene, this.cam);
      this.updateAim();
      this.prompt = this.actions.frame(dt, !!this.keys.KeyE);
      this.updateHud(dt);
    }

    heroHeight() {
      const m = this.towerMesh.get(this.hero);
      return (m && m.userData.h ? m.userData.h : 70) * (this.hero.growth || 1);
    }

    // the ground under a point, counting roofs, rocks and towers the hero can stand on
    floorAt(x, y, feet) {
      let f = this.H(x, y);
      const on = (px, py, r, top) => {
        if (top > f && feet >= top - 7 && (x - px) ** 2 + (y - py) ** 2 < r * r) f = top;
      };
      for (const p of this.terrain.platforms) on(p.x, p.y, p.r, p.top);
      for (const [t, m] of this.towerMesh) if (t !== this.hero && m.userData.h) on(t.x, t.y, t.size * 0.9, m.position.y + m.userData.h * m.scale.y * 0.92);
      return f;
    }

    moveHero(nx, ny) {
      const h = this.hero, b = this.terrain.bounds;
      nx = U.clamp(nx, b.x0, b.x1);
      ny = U.clamp(ny, b.y0, b.y1);
      const feet = this.hy;
      const push = (x, y, r, top) => {
        if (top != null && feet >= top - 7) return;
        const dx = nx - x, dy = ny - y;
        const d = Math.hypot(dx, dy);
        if (d < r && d > 0.01) {
          nx = x + (dx / d) * r;
          ny = y + (dy / d) * r;
        }
      };
      for (const [t, m] of this.towerMesh) if (t !== h) push(t.x, t.y, (t.size || 20) * U.clamp(MT.V3Models.towerScale(t), 1, 1.6) + 9, m.position.y + (m.userData.h || 40) * m.scale.y * 0.92);
      for (const o of this.terrain.blockers) push(o.x, o.y, o.r * 0.85 + 8, this.H(o.x, o.y) + 24);
      h.x = nx;
      h.y = ny;
    }

    move(dt) {
      const g = this.g, h = this.hero, k = this.keys;
      let f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
      let s = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
      if (h.disabled > 0 || this.ctrl || this.actions.ko > 0) f = s = 0;
      const len = Math.hypot(f, s);
      if (len) {
        const sp = ((k.ShiftLeft || k.ShiftRight ? SPRINT : WALK) * dt) / len;
        const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
        this.moveHero(h.x + (c * f - sn * s) * sp, h.y + (sn * f + c * s) * sp);
        if (s) h.setFacing(s < 0 ? -1 : 1);
        if (!this.air) this.walk += dt * (k.ShiftLeft || k.ShiftRight ? 15 : 11);
        this.buffT -= dt;
        if (this.buffT <= 0) {
          this.buffT = 0.35;
          g.recalcBuffs();
        }
      }
      // jumping and falling
      const floor = this.floorAt(h.x, h.y, this.hy);
      if (this.air) {
        this.vy -= GRAV * dt;
        this.hy += this.vy * dt;
        if (this.hy <= floor && this.vy <= 0) {
          this.hy = floor;
          this.vy = 0;
          this.air = false;
          this.jumps = 0;
          this.g.fx.dust.explode(3, h.x, h.y);
        }
      } else if (floor < this.hy - 6) {
        // walked off a ledge
        this.air = true;
        this.jumps = 1;
        this.vy = 0;
      } else this.hy = floor;
      const want = len && !this.air ? Math.abs(Math.sin(this.walk)) * 4 : 0;
      this.bob += (want - this.bob) * Math.min(1, dt * 18);
    }

    updateCamera(dt) {
      const h = this.hero, cam = this.cam;
      const a = this.yaw, p = this.pitch;
      const c = Math.cos(a), s = Math.sin(a), cp = Math.cos(p), sp = Math.sin(p);
      const dx = c * cp, dy = -sp, dz = s * cp;
      const rx = -s, rz = c;
      let x, y, z, lx, ly, lz;
      const t = this.ctrl;
      if (t) {
        // inside the steered tower, at its head
        const m = this.towerMesh.get(t);
        x = t.x;
        z = t.y;
        y = (m ? m.position.y + (m.userData.h || 40) * m.scale.y * 0.8 : this.H(t.x, t.y) + 36);
        lx = x + dx;
        ly = y + dy;
        lz = z + dz;
      } else if (this.firstPerson) {
        x = h.x;
        z = h.y;
        y = this.hy + this.heroHeight() * 0.9 + this.bob * 0.5;
        lx = x + dx;
        ly = y + dy;
        lz = z + dz;
      } else {
        const back = CAM_BACK * (0.75 + (h.growth || 1) * 0.25);
        const py = this.hy + this.heroHeight() * 0.95;
        x = h.x - dx * back + rx * SHOULDER;
        y = py - dy * back;
        z = h.y - dz * back + rz * SHOULDER;
        const b = this.terrain.bounds;
        x = U.clamp(x, b.x0 - 40, b.x1 + 40);
        z = U.clamp(z, b.y0 - 40, b.y1 + 40);
        y = Math.max(y, this.H(x, z) + 10);
        lx = h.x + dx * 400 + rx * SHOULDER;
        ly = py + dy * 400;
        lz = h.y + dz * 400 + rz * SHOULDER;
      }
      const tr = Math.min(1, this.g.trauma || 0);
      if (tr > 0.02) {
        x += (Math.random() - 0.5) * tr * 8;
        y += (Math.random() - 0.5) * tr * 8;
      }
      cam.position.set(x, y, z);
      cam.lookAt(lx, ly, lz);
      // scope: right mouse while steering a tower (the sniper zooms much further)
      const fov = this.zoom && t ? (t.type === 'sniper' ? 16 : 38) : FOV;
      if (Math.abs(cam.fov - fov) > 0.1) {
        cam.fov += (fov - cam.fov) * Math.min(1, dt * 14);
        cam.updateProjectionMatrix();
      }
      this.theta = Math.atan2(-c, -s);
      this.R = { x: rx, z: rz };
      this.F = { x: c, z: s };
    }

    // ------------------------------------------------------------ 3D models
    instFor(type, camo, r, need) {
      const key = type + (camo ? '~' : '');
      let b = this.inst.get(key);
      if (b && b.cap >= need) return b;
      const T = THREE;
      const cap = Math.max(32, Math.ceil(need * 1.5), b ? b.cap * 2 : 0);
      const geo = MT.V3Models.enemyGeo(type, r);
      if (b) {
        this.scene.remove(b.mesh);
        this.instByMesh.delete(b.mesh);
        b.mesh.dispose();
        if (b.ol) {
          this.scene.remove(b.ol);
          b.ol.dispose();
        }
      }
      const mesh = new T.InstancedMesh(geo, camo ? this.toonCamo : this.toon, cap);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      mesh.frustumCulled = false;
      mesh.count = 0;
      if (camo) mesh.renderOrder = 3;
      else mesh.castShadow = true;
      this.scene.add(mesh);
      let ol = null;
      if (!camo) {
        ol = new T.InstancedMesh(geo, MT.V3Models.outlineMaterial(geo.userData.h), cap);
        ol.instanceMatrix = mesh.instanceMatrix;
        ol.frustumCulled = false;
        ol.count = 0;
        this.scene.add(ol);
      }
      b = { mesh, ol, list: new Array(cap), n: 0, cap, h: geo.userData.h };
      this.inst.set(key, b);
      this.instByMesh.set(mesh, b);
      return b;
    }

    syncEnemies(time) {
      const g = this.g, S = MT.Draw.S;
      const { m: M, q, e: eu, p, s, c } = this.tmp;
      const need = {};
      const live = [];
      for (const e of g.enemies) {
        if (e.dead || !e.sprite || e.burrowed) continue;
        // hunters off the map have an invisible 2D sprite; everything else follows its sprite
        if (!e.sprite.visible && !e.hunter) continue;
        const camo = !!(e.camo || e.def.alwaysCamo);
        const key = e.type + (camo ? '~' : '');
        need[key] = (need[key] || 0) + 1;
        live.push([e, camo]);
      }
      for (const b of this.inst.values()) b.n = 0;
      for (const [e, camo] of live) {
        const key = e.type + (camo ? '~' : '');
        const b = this.instFor(e.type, camo, e.def.radius, need[key]);
        const sp = e.sprite;
        const ang = e.hunter ? e._hd || 0 : e.path.angleAt(e.dist);
        const walk = time * 0.011 + e.id * 1.7;
        const big = e.boss;
        const waddle = big ? Math.sin(walk * 0.5) * 0.04 : Math.sin(walk) * 0.1;
        const kx = Math.abs(sp.scaleX) * S || 1, ky = Math.abs(sp.scaleY) * S || 1;
        let y = this.H(e.x, e.y);
        if (e.flying) y += FLY_H + Math.sin(walk * 0.6) * 4;
        else y += big ? Math.abs(Math.sin(walk * 0.5)) * 2 : Math.abs(Math.sin(walk)) * e.radius * 0.18;
        p.set(e.x, y, e.y);
        eu.set(e.flying ? Math.sin(walk * 0.4) * 0.08 : 0, PI / 2 - ang, waddle);
        q.setFromEuler(eu);
        s.set(kx, ky, kx);
        M.compose(p, q, s);
        b.mesh.setMatrixAt(b.n, M);
        c.setHex(sp.isTinted ? sp.tintTopLeft : e.hunter ? 0xffd0d0 : 0xffffff);
        b.mesh.setColorAt(b.n, c);
        b.list[b.n] = e;
        e._v3y = y;
        e._v3h = b.h * ky;
        b.n++;
      }
      for (const b of this.inst.values()) {
        b.mesh.count = b.n;
        if (b.ol) b.ol.count = b.n;
        b.mesh.instanceMatrix.needsUpdate = true;
        b.mesh.instanceColor.needsUpdate = true;
      }
    }

    syncTowers(time, dt) {
      const g = this.g;
      const seen = new Set();
      for (const t of g.towers) {
        if (t.component) continue;
        seen.add(t);
        let m = this.towerMesh.get(t);
        if (!m) {
          m = new THREE.Mesh(this.geo, t.hero ? this.heroMat : this.toon.clone());
          m.castShadow = true;
          const ol = new THREE.Mesh(this.geo, MT.V3Models.outlineMaterial(40));
          m.add(ol);
          m.userData = { key: null, yaw: this.trackYaw(t), ol };
          this.scene.add(m);
          this.towerMesh.set(t, m);
        }
        const key = MT.V3Models.towerKey(t);
        if (m.userData.key !== key) {
          m.geometry = MT.V3Models.towerGeoFor(t);
          m.userData.key = key;
          m.userData.h = m.geometry.userData.h;
          m.userData.ol.geometry = m.geometry;
          m.userData.ol.material = MT.V3Models.outlineMaterial(m.userData.h);
        }
        const isHero = t === this.hero;
        m.visible = !(isHero && this.firstPerson && !this.ctrl) && t !== this.ctrl;
        let want = m.userData.yaw;
        const tg = t.aimTarget;
        if (isHero || t === this.ctrl) want = PI / 2 - this.yaw;
        else if (tg && !tg.dead && t.aimHold > 0) want = PI / 2 - Math.atan2(tg.y - t.y, tg.x - t.x);
        m.userData.yaw += angDiff(m.userData.yaw, want) * Math.min(1, dt * 14);
        const k = MT.V3Models.towerScale(t) * (1 + 0.06 * (t.kick || 0));
        let y = isHero ? this.hy : this.H(t.x, t.y);
        if (!isHero && t.moveAge < 0.45 && t.moveFrom) y += Math.sin((t.moveAge / 0.45) * PI) * 40;
        if (isHero) y += this.bob;
        m.position.set(t.x, y, t.y);
        let roll = 0;
        if (isHero) roll = this.actions.ko > 0 ? PI / 2.2 : Math.sin(this.walk) * 0.05 * (this.bob > 0.5 ? 1 : 0);
        m.rotation.set(0, m.userData.yaw, roll, 'YXZ');
        m.scale.setScalar(k);
        m.updateMatrixWorld();
        const sp = t.sprite;
        if (!isHero) m.material.color.setHex(sp && sp.isTinted ? sp.tintTopLeft : t === this.ctrl ? 0xb9ffb0 : 0xffffff);
        else {
          this.heroMat.opacity = this.heroBlocks ? 0.35 : 1;
          this.heroMat.depthWrite = !this.heroBlocks;
          m.userData.ol.visible = !this.heroBlocks;
        }
      }
      for (const [t, m] of this.towerMesh) {
        if (seen.has(t)) continue;
        this.scene.remove(m);
        if (m.material !== this.heroMat) m.material.dispose();
        this.towerMesh.delete(t);
      }
    }

    // a new tower looks towards the track
    trackYaw(t) {
      let best = null, bd = 1e18;
      for (const p of this.g.paths) {
        for (let i = 0; i < p.pts.length; i += 4) {
          const d = U.dist2(t.x, t.y, p.pts[i].x, p.pts[i].y);
          if (d < bd) {
            bd = d;
            best = p.pts[i];
          }
        }
      }
      return best ? PI / 2 - Math.atan2(best.y - t.y, best.x - t.x) : 0;
    }

    // the muzzle of a tower's 3D model (world space)
    towerTip(t) {
      const m = this.towerMesh.get(t);
      const v = this.tmp.v;
      if (!m) return { x: t.x, y: this.H(t.x, t.y) + 24, z: t.y };
      const o = t.ultimate ? [0, 30, 20] : TIP[t.type] || [12, 21, 26];
      v.set(o[0], o[1], o[2]);
      m.localToWorld(v);
      return { x: v.x, y: v.y, z: v.z };
    }

    syncActions(time) {
      const T = THREE;
      const a = this.actions;
      for (const o of this.stationObjs) {
        const s = o.s;
        const ready = s.cd <= 0;
        o.beam.visible = ready;
        o.ring.material.color.setHex(ready ? s.color : 0x6b7d99);
        o.ring.material.opacity = ready ? 0.6 + Math.sin(time * 0.006) * 0.3 : 0.5;
        o.ring.rotation.z = time * 0.0006;
        const near = a.nearestStation() === s;
        o.ring.scale.setScalar(near && a.charge > 0 ? 1 + a.charge * 0.4 : 1);
        o.pips.forEach((p, i) => p.material.color.setHex(i < s.lvl ? s.color : 0x444444));
        setLabel(o.label, `${s.name} · Lv ${s.lvl}`, ready ? 'READY · hold E' : `recharging ${Math.ceil(s.cd)}s`, ready ? s.css : '#9aa7b8');
      }
      const alive = new Set();
      const add = (list, kind) => {
        for (const c of list) {
          alive.add(c.id);
          let m = this.crateObjs.get(c.id);
          if (!m) {
            if (kind === 'crate') {
              m = MT.V3Models.withOutline(MT.V3Models.crateGeo(), this.toon.clone());
              m.castShadow = true;
              if (c.kind === 'weapon') m.material.color.setHex(0xff8a80);
              // parachute
              const chute = new T.Mesh(new T.SphereGeometry(20, 12, 6, 0, PI * 2, 0, PI / 2), new T.MeshLambertMaterial({ color: c.kind === 'weapon' ? 0xe53935 : 0xffffff, side: T.DoubleSide }));
              chute.position.y = 46;
              chute.scale.y = 0.6;
              m.add(chute);
              const beam = new T.Mesh(new T.CylinderGeometry(2.5, 4, 300, 8, 1, true), new T.MeshBasicMaterial({ color: c.kind === 'weapon' ? 0xff5252 : 0xffe135, transparent: true, opacity: 0.25, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false }));
              beam.position.y = 150;
              m.add(beam);
              m.userData = { chute, beam };
            } else {
              m = new T.Mesh(new T.SphereGeometry(9, 16, 12), new T.MeshBasicMaterial({ color: 0xff9100 }));
              const halo = new T.Mesh(new T.SphereGeometry(15, 16, 12), new T.MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.35, blending: T.AdditiveBlending, depthWrite: false }));
              m.add(halo);
            }
            this.scene.add(m);
            this.crateObjs.set(c.id, m);
          }
          const base = this.H(c.x, c.y);
          const blink = c.t < 8 && Math.sin(time * 0.02) > 0;
          m.visible = !blink;
          if (kind === 'crate') {
            const drop = Math.max(0, 1 - c.age / 1.6);
            m.position.set(c.x, base + drop * 280, c.y);
            m.rotation.y = time * 0.0012;
            m.userData.chute.visible = drop > 0;
            m.userData.beam.visible = drop <= 0;
          } else {
            m.position.set(c.x, base + 22 + Math.sin(time * 0.005) * 5, c.y);
            m.scale.setScalar(1 + Math.sin(time * 0.01) * 0.12);
          }
        }
      };
      add(a.crates, 'crate');
      add(a.orbs, 'orb');
      for (const [id, m] of this.crateObjs) {
        if (alive.has(id)) continue;
        this.scene.remove(m);
        this.crateObjs.delete(id);
      }
      // golden bananas spin
      for (const go of this.goldObjs) {
        go.m.rotation.y = time * 0.003;
        go.m.position.y = go.o.z + Math.sin(time * 0.004 + go.o.i) * 3;
        if (go.o.got && go.m.material !== go.ghost) {
          go.m.material = go.ghost;
          go.m.clear();
        }
      }
      // grenades in flight
      const gl = new Set();
      for (const o of a.grenades) {
        gl.add(o.id);
        let m = this.grenadeObjs.get(o.id);
        if (!m) {
          m = new T.Mesh(this.grenadeGeo, this.grenadeMat);
          m.castShadow = true;
          this.scene.add(m);
          this.grenadeObjs.set(o.id, m);
        }
        const p = a.grenadePos(o);
        m.position.set(p.x, p.y, p.z);
        m.rotation.x += 0.3;
      }
      for (const [id, m] of this.grenadeObjs) {
        if (gl.has(id)) continue;
        this.scene.remove(m);
        this.grenadeObjs.delete(id);
      }
    }

    // placement ghost, range rings and the landing spot of a jump
    syncHelpers() {
      const g = this.g;
      const pl = g.placing;
      const gp = this.ground;
      if (pl && gp && this.terrain.inMap(gp.x, gp.y)) {
        const type = pl.type;
        const def = g.defOf(type);
        const hero = MT.isHero(type);
        const geo = hero ? MT.V3Models.heroGeo(type) : MT.V3Models.towerGeoFor({ type, tiers: [0, 0, 0], hero: false });
        this.ghost.geometry = geo;
        const ok = g.canPlace(gp.x, gp.y, def.size, g.placeOpts(type)) && (hero || g.money >= g.price(def.cost, gp.x, gp.y));
        this.ghostMat.color.setHex(ok ? 0xffffff : 0xff6b6b);
        this.ghost.position.set(gp.x, this.H(gp.x, gp.y), gp.y);
        this.ghost.rotation.y = PI / 2 - this.yaw + PI;
        this.ghost.visible = true;
        const r = def.base.range || 100;
        this.ghostRing.material.color.setHex(ok ? 0x7be35a : 0xff5a4a);
        this.ghostRing.position.set(gp.x, this.H(gp.x, gp.y) + 2, gp.y);
        this.ghostRing.scale.set(r, r, 1);
        this.ghostRing.visible = true;
      } else {
        this.ghost.visible = false;
        this.ghostRing.visible = false;
      }
      const sel = this.ctrl || g.selected;
      if (sel && sel !== this.hero && sel.stats && sel.stats.range < 1000) {
        const r = sel.stats.range;
        this.selRing.position.set(sel.x, this.H(sel.x, sel.y) + 2, sel.y);
        this.selRing.scale.set(r, r, 1);
        this.selRing.visible = true;
      } else this.selRing.visible = false;
      const h = this.hero;
      this.landMark.visible = this.air;
      if (this.air) this.landMark.position.set(h.x, this.floorAt(h.x, h.y, this.hy) + 0.6, h.y);
    }

    updateViewGun(dt) {
      const h = this.hero, a = this.actions;
      const w = a.weapon ? a.weapon.id : 'base';
      if (this.viewGun.geometry !== this.gunGeos[w]) this.viewGun.geometry = this.gunGeos[w];
      this.viewGun.visible = this.firstPerson && !this.ctrl && a.ko <= 0;
      if (this.lastShots == null) this.lastShots = h.shots;
      if (h.shots !== this.lastShots) {
        this.lastShots = h.shots;
        this.kick = 1;
        a.onHeroShot();
        if (this.critAim && this.aim) this.g.fx.floatText(this.aim.x, this.aim.y - this.aim.radius - 18, 'HEADSHOT!', '#ffd83a', 16);
      }
      this.kick = Math.max(0, this.kick - dt * 8);
      const sway = Math.sin(this.walk) * this.bob * 0.12;
      this.viewGun.position.set(6 + sway * 0.5, -5.5 - Math.abs(sway) * 0.3 + this.kick * 0.4, -13 + this.kick * 1.4);
      this.viewGun.rotation.set(this.kick * 0.18, 0, 0);
      this.flash.material.opacity = this.kick > 0.6 ? 0.9 : 0;
    }

    // ------------------------------------------------------------ shots in 3D
    // where the steered unit's shots leave the gun (world space)
    muzzleWorld() {
      const T = THREE;
      if (this.ctrl) {
        const c = this.cam.position;
        return new T.Vector3(c.x + this.F.x * 12 + this.R.x * 4, c.y - 6, c.z + this.F.z * 12 + this.R.z * 4);
      }
      if (this.firstPerson) {
        this.cam.updateMatrixWorld(true);
        return this.viewGun.localToWorld(new T.Vector3(0, 0, -13));
      }
      const h = this.hero;
      return new T.Vector3(h.x + this.R.x * 11 + this.F.x * 16, this.hy + this.heroHeight() * 0.6, h.y + this.R.z * 11 + this.F.z * 16);
    }

    // The sim moves every shot in 2D; here each gets a 3D flight. The player's
    // shots fly from the gun to the point under the crosshair (and hit the
    // ground when aimed at it); tower shots leave the barrel of the 3D model
    // and fly to the height of their target.
    shots3D() {
      const g = this.g, h = this.hero;
      this.trails = [];
      const glow = (VIEW_GUN[g.heroId] || VIEW_GUN.gru)[1];
      for (const p of g.projectiles) {
        if (p.dead || !p.tower) continue;
        let d = p._v3;
        const mine = p.tower === h || p.tower === this.ctrl;
        if (!d) {
          if (mine) {
            const tip = this.muzzleWorld();
            const ap = this.aimPoint || { x: p.x + Math.cos(p.angle) * 300, y: tip.y, z: p.y + Math.sin(p.angle) * 300 };
            d = { x0: p.x, y0: p.y, sy: tip.y, ay: ap.y, D: Math.max(8, Math.hypot(ap.x - p.x, ap.z - p.y)), ox: tip.x - p.x, oz: tip.z - p.y, ground: !!ap.ground, pts: [], mine };
          } else {
            const tip = this.towerTip(p.tower);
            const tg = p.target && !p.target.dead && p.target._v3y != null ? p.target : null;
            const ay = tg ? tg._v3y + tg._v3h * 0.55 : tip.y;
            const D = tg ? Math.max(20, Math.hypot(tg.x - p.x, tg.y - p.y)) : 200;
            d = { x0: p.x, y0: p.y, sy: tip.y, ay, D, ox: tip.x - p.x, oz: tip.z - p.y, blend: 60, pts: [] };
            // the minion turns towards where its shot is going
            const m = this.towerMesh.get(p.tower);
            if (m) m.userData.yaw = PI / 2 - p.angle;
          }
          p._v3 = d;
        }
        const trv = Math.hypot(p.x - d.x0, p.y - d.y0);
        const tr = trv / d.D;
        const k = d.blend ? Math.min(1, trv / d.blend) : Math.min(1, tr);
        d.px = p.x + d.ox * (1 - k);
        d.pz = p.y + d.oz * (1 - k);
        d.py = d.sy + (d.ay - d.sy) * Math.min(d.mine ? Infinity : 1, tr);
        if (d.mine) {
          const floor = this.H(d.px, d.pz);
          if ((d.ground && tr >= 1) || d.py < floor - 1) {
            if (p.p.explode) g.explode(p.x, p.y, p.p, p.tower, p.hit);
            g.fx.dust.explode(4, p.x, p.y);
            p.kill();
            continue;
          }
          d.pts.push({ x: d.px, y: d.py, z: d.pz });
          if (d.pts.length > 7) d.pts.shift();
          this.trails.push({ pts: d.pts, color: glow, w: 3.2 });
        } else {
          d.pts.push({ x: d.px, y: d.py, z: d.pz });
          if (d.pts.length > 2) d.pts.shift();
        }
      }
    }

    // a 2D beam end in 3D: from the barrel of the tower next to it, to the body of the mutant it hits
    beamEnd(x, y, start) {
      const g = this.g;
      if (start) {
        let best = null, bd = 46 * 46;
        for (const t of g.towers) {
          const d = U.dist2(x, y, t.x, t.y);
          if (d < bd) {
            bd = d;
            best = t;
          }
        }
        if (best) return this.towerTip(best);
      } else {
        let best = null, bd = 30 * 30;
        for (const e of g.queryEnemies(x, y, 30)) {
          const d = U.dist2(x, y, e.x, e.y);
          if (!e.dead && d < bd && e._v3y != null) {
            bd = d;
            best = e;
          }
        }
        if (best) return { x: best.x, y: best._v3y + best._v3h * 0.5, z: best.y };
      }
      return { x, y: this.H(x, y) + 24, z: y };
    }

    // ------------------------------------------------------------ billboards
    mirror() {
      const g = this.g;
      const f = ++this.frameNo;
      const info = this.info, towerOf = this.towerOf;
      info.clear();
      towerOf.clear();
      for (const e of g.enemies) {
        if (e.dead) continue;
        if (e.sprite) info.set(e.sprite, e);
        if (e.shadow) info.set(e.shadow, e);
      }
      for (const p of g.projectiles) if (!p.dead && p.sprite) info.set(p.sprite, p);
      for (const t of g.towers) if (t.sprite) towerOf.set(t.sprite, t);
      const h = this.hero;
      this.skip = new Set();
      this.heroBits = new Set();
      if (h) [h.aura, h.halo, h.badge, h.traitLabel].concat(h.orbs || []).forEach((o) => o && (this.firstPerson && !this.ctrl ? this.skip : this.heroBits).add(o));
      this.pCount = 0;
      this.flatN = 0;
      const list = g.children.list;
      for (let i = 0; i < list.length; i++) this.mirrorObj(list[i], 0, 0, 1, 1, null, f);
      for (const [k, m] of this.meshes) {
        if (m.userData.f === f) continue;
        m.visible = false;
        if (f - m.userData.f > 120) {
          this.scene.remove(m);
          m.material.dispose();
          this.meshes.delete(k);
        }
      }
    }

    meshFor(key, f) {
      let m = this.meshes.get(key);
      if (!m) {
        m = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, alphaTest: 0.2 }));
        m.rotation.order = 'YXZ';
        m.userData = { f };
        this.scene.add(m);
        this.meshes.set(key, m);
      }
      m.userData.f = f;
      m.visible = true;
      return m;
    }

    frameTex(fr, dynamic) {
      const img = fr.source.image;
      if (!img) return null;
      let base = this.texBase.get(img);
      if (!base) {
        base = new THREE.Texture(img);
        base.colorSpace = THREE.SRGBColorSpace;
        base.needsUpdate = true;
        this.texBase.set(img, base);
      }
      let t = this.texFrame.get(fr);
      if (!t) {
        t = base.clone();
        t.needsUpdate = true;
        this.texFrame.set(fr, t);
        dynamic = true;
      }
      if (dynamic) {
        const sw = img.width || 1, sh = img.height || 1;
        t.repeat.set(fr.cutWidth / sw, fr.cutHeight / sh);
        t.offset.set(fr.cutX / sw, 1 - (fr.cutY + fr.cutHeight) / sh);
      }
      return t;
    }

    mirrorObj(o, ox, oy, sc, alpha, depth, f) {
      if (!o.visible || o.alpha * alpha <= 0.01) return;
      const d = depth != null ? depth : o.depth;
      if (d >= OVERLAY_DEPTH || d === -100) return;
      const type = o.type;
      if (type === 'Container') {
        const l = o.list;
        for (let i = 0; i < l.length; i++) this.mirrorObj(l[i], ox + o.x * sc, oy + o.y * sc, sc * o.scaleX, alpha * o.alpha, d, f);
        return;
      }
      if (type === 'ParticleEmitter') return this.mirrorParticles(o, d, f);
      if (type !== 'Image' && type !== 'Sprite' && type !== 'Text') return;
      if (o === this.g.ghost || this.skip.has(o)) return;
      const ent = this.info.get(o);
      if (this.towerOf.has(o)) return;
      if (ent && ent.radius != null && ent.sprite === o) return;
      const key = o.texture && o.texture.key;
      if (key && this.terrain.decorKeys[key]) return;
      const fr = o.frame;
      if (!fr || !fr.source) return;
      const isText = type === 'Text';
      const res = isText ? (o.style && o.style.resolution) || 1 : 1;
      const w = ((fr.cutWidth / res) * Math.abs(o.scaleX) || 0) * sc;
      const h = ((fr.cutHeight / res) * Math.abs(o.scaleY) || 0) * sc;
      if (w < 0.5 || h < 0.5) return;
      const x = ox + o.x * sc, y = oy + o.y * sc;
      const flat = d < 1000 || FLAT[key];
      const m = this.meshFor(o, f);
      const mat = m.material;
      let dyn = false;
      if (isText && m.userData.txt !== o.text + '|' + fr.cutWidth) {
        m.userData.txt = o.text + '|' + fr.cutWidth;
        dyn = true;
      }
      const tex = this.frameTex(fr, dyn);
      if (isText && dyn && tex) tex.needsUpdate = true;
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
      mat.color.setHex(o.isTinted ? o.tintTopLeft : 0xffffff);
      mat.opacity = Math.min(1, o.alpha * alpha);
      const add = o.blendMode === 1 || o.blendMode === 'ADD';
      mat.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending;
      mat.depthWrite = !add && !flat;
      mat.alphaTest = add || flat ? 0.01 : 0.2;
      const fx = (o.flipX ? -1 : 1) * (o.scaleX < 0 ? -1 : 1);
      m.scale.set(w * fx, h, 1);
      const cx = (0.5 - o.originX) * w * fx, cy = (0.5 - o.originY) * h;
      m.renderOrder = 0;
      if (flat) {
        let gx = x, gy = y;
        if (ent && ent.flying && ent.shadow === o) {
          gx = ent.x;
          gy = ent.y + ent.radius * 0.3;
        }
        const r = o.rotation, c2 = Math.cos(r), s2 = Math.sin(r);
        const px = gx + cx * c2 - cy * s2, pz = gy + cx * s2 + cy * c2;
        m.position.set(px, this.H(px, pz) + 0.4 + (this.flatN++ % 300) * 0.004, pz);
        m.rotation.set(-PI / 2, -r, 0);
        m.renderOrder = -1;
        return;
      }
      // shots with a 3D flight
      if (ent && ent.sprite === o && ent._v3 && ent._v3.px != null) {
        const d3 = ent._v3, pts = d3.pts;
        const a = pts[Math.max(0, pts.length - 2)], b = pts[pts.length - 1];
        const vx = b.x - a.x, vy = b.y - a.y, vz = b.z - a.z;
        const r3 = ent.spin || ent.grow || (!vx && !vz) ? -o.rotation : Math.atan2(vy, vx * this.R.x + vz * this.R.z);
        m.position.set(d3.px, d3.py, d3.pz);
        m.rotation.set(0, this.theta, r3);
        return;
      }
      let gy = y, lift = 0;
      let rot = -o.rotation;
      if (ent && ent.sprite === o) {
        gy = ent.y;
        lift = 24;
        if (!ent.spin && !ent.grow) {
          const vx = Math.cos(ent.angle), vy = Math.sin(ent.angle);
          rot = Math.atan2((vx * this.F.x + vy * this.F.z) * 0.35, vx * this.R.x + vy * this.R.z);
        }
      } else if (this.heroBits.has(o)) gy = this.hero.y;
      else if (d >= 3000) lift = 18;
      const c = Math.cos(rot), s = Math.sin(rot);
      const lx = cx * c + cy * s, ly = cx * s - cy * c;
      const base = this.heroBits.has(o) ? this.hy : this.H(x, gy);
      const hgt = gy - y + lift + base;
      m.position.set(x + this.R.x * lx, hgt + ly, gy + this.R.z * lx);
      m.rotation.set(0, this.theta, rot);
    }

    mirrorParticles(em, d, f) {
      const alive = em.alive;
      if (!em.visible || !alive || !alive.length) return;
      const add = em.blendMode === 1 || em.blendMode === 'ADD';
      const lift = d < 3000 ? 22 : 14;
      for (let i = 0; i < alive.length; i++) {
        if (this.pCount++ > 600) return;
        const p = alive[i];
        const fr = p.frame || em.frame;
        if (!fr || !fr.source) continue;
        const w = fr.cutWidth * Math.abs(p.scaleX), h = fr.cutHeight * Math.abs(p.scaleY);
        if (w < 0.3 || p.alpha <= 0.01) continue;
        const m = this.meshFor(p, f);
        const mat = m.material;
        const tex = this.frameTex(fr, false);
        if (mat.map !== tex) {
          mat.map = tex;
          mat.needsUpdate = true;
        }
        mat.color.setHex(p.tint != null ? p.tint : 0xffffff);
        mat.opacity = Math.min(1, p.alpha);
        mat.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending;
        mat.depthWrite = false;
        mat.alphaTest = 0.01;
        m.renderOrder = 1;
        m.scale.set(w, h, 1);
        const x = p.x + em.x, z = p.y + em.y;
        m.position.set(x, lift + this.H(x, z), z);
        m.rotation.set(0, this.theta, -(p.rotation || 0));
      }
    }

    // ------------------------------------------------------------ aiming
    canHit(e) {
      const u = this.ctrl || this.hero;
      return !e.dead && (!e.camo || u.stats.camo) && this.g.hittable(e, u);
    }

    // where a ray first meets the terrain (t: distance along the ray)
    groundHit(o, d) {
      let t = 0;
      const b = this.terrain.bounds;
      for (let i = 0; i < 520; i++) {
        t += 4 + t * 0.012;
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        if (y <= this.H(x, z)) {
          if (x < b.x0 - 60 || x > b.x1 + 60 || z < b.y0 - 60 || z > b.y1 + 60) return null;
          return { x, y: z, t };
        }
        if (t > 4000 || (d.y >= 0 && y > 700)) return null;
      }
      return null;
    }

    updateAim() {
      const g = this.g, h = this.hero;
      this.ray.setFromCamera(this.center, this.cam);
      const o = this.ray.ray.origin, dir = this.ray.ray.direction;
      this.ground = this.groundHit(o, dir);
      if (this.ground && this.terrain.inMap(this.ground.x, this.ground.y)) {
        g.pointer.x = this.ground.x;
        g.pointer.y = this.ground.y;
      } else g.pointer.x = g.pointer.y = -100;
      const hm = this.towerMesh.get(h);
      this.heroBlocks = !this.firstPerson && !this.ctrl && !!(hm && this.ray.intersectObject(hm, false).length);
      let best = null;
      this.critAim = false;
      const meshes = [];
      for (const b of this.inst.values()) if (b.n) meshes.push(b.mesh);
      const groundT = this.ground ? this.ground.t : Infinity;
      const hits = this.ray.intersectObjects(meshes, false);
      for (const hit of hits) {
        if (hit.distance > groundT + 4) break; // behind a hill
        const b = this.instByMesh.get(hit.object);
        const e = b && b.list[hit.instanceId];
        if (e && this.canHit(e)) {
          best = e;
          this.critAim = (this.firstPerson || !!this.ctrl) && (hit.point.y - e._v3y) / (e._v3h || 1) > 0.6;
          this.aimPoint = { x: hit.point.x, y: hit.point.y, z: hit.point.z, ground: false };
          break;
        }
      }
      if (!best) {
        if (this.ground) this.aimPoint = { x: this.ground.x, y: this.H(this.ground.x, this.ground.y), z: this.ground.y, ground: true };
        else this.aimPoint = { x: o.x + dir.x * 1800, y: o.y + dir.y * 1800, z: o.z + dir.z * 1800, ground: false };
      }
      this.aim = best;
    }

    // findTarget for a unit the player steers: exactly what the crosshair points at
    target(t) {
      if (!this.active || !this.firing || !this.locked || this.actions.ko > 0) return null;
      const steering = t === this.ctrl;
      if (t === this.hero && this.ctrl) return null;
      if (!steering && t !== this.hero) return null;
      const s = t.stats;
      const e = this.aim && !this.aim.dead ? this.aim : null;
      if (s.attack === 'melee' && !steering) {
        const reach = Math.max(30, s.range * 0.6);
        const a = this.aimPoint ? Math.atan2(this.aimPoint.z - t.y, this.aimPoint.x - t.x) : this.yaw;
        this.dummy.x = t.x + Math.cos(a) * reach;
        this.dummy.y = t.y + Math.sin(a) * reach;
        return this.dummy;
      }
      // these need a real mutant (and stay within reach)
      if (s.attack === 'instant' || s.attack === 'chain' || s.attack === 'lob' || s.attack === 'melee') {
        if (!e) return null;
        if (s.attack !== 'instant' && Math.hypot(e.x - t.x, e.y - t.y) > s.range * 1.6) return null;
        return e;
      }
      if (e) return e;
      if (!this.aimPoint) return null;
      this.dummy.x = this.aimPoint.x;
      this.dummy.y = this.aimPoint.z;
      return this.dummy;
    }

    groundClick() {
      const g = this.g, p = this.ground;
      if (!(g.placing || g.moving || g.heroPick || g.powerPlacing || g.spotting)) return false;
      if (!p || !this.terrain.inMap(p.x, p.y)) return true;
      if (g.heroPick) MT.HeroTraits.pick(g, p.x, p.y);
      else if (g.powerPlacing) MT.Powers.drop(g, p.x, p.y);
      else if (g.spotting) g.setSpot(g.spotting, p.x, p.y);
      else if (g.moving) g.tryMove(p.x, p.y);
      else g.tryPlace(p.x, p.y);
      return true;
    }

    rightClick() {
      const g = this.g;
      if (g.spotting || g.powerPlacing || g.heroPick) return g.cancelSpecial();
      if (g.moving) return g.cancelMove();
      if (g.placing) return g.cancelPlacing();
      this.ray.setFromCamera(this.center, this.cam);
      const list = [...this.towerMesh.entries()].filter(([t, m]) => m.visible && t !== this.hero);
      const hit = this.ray.intersectObjects(list.map(([, m]) => m), false)[0];
      const t = hit ? list.find(([, m]) => m === hit.object)[0] : null;
      g.select(t && t !== g.selected ? t : null);
      if (t && g.selected === t) this.toast(`${t.def.name} selected: upgrade with , . / (Esc frees the mouse for the panel)`, 2400);
    }

    // ------------------------------------------------------------ HUD
    set(k, v) {
      if (this.last[k] === v) return;
      this.last[k] = v;
      this.el[k].textContent = v;
    }
    html(k, v) {
      if (this.last['h' + k] === v) return;
      this.last['h' + k] = v;
      this.el[k].innerHTML = v;
    }

    updateHud(dt) {
      const g = this.g, a = this.actions;
      this.set('lives', '❤ ' + Math.max(0, Math.ceil(g.lives)));
      this.set('cash', U.money(g.money));
      this.set('round', 'Round ' + Math.max(1, g.round + (g.roundActive ? 0 : 1)) + (g.roundActive ? '' : ' · ENTER'));
      this.set('level', 'Lv ' + (this.hero.level || 1));
      this.el.lock.style.display = this.locked ? 'none' : 'flex';
      const e = this.aim;
      if (e && e === this.lastAimE && e.hp < this.lastAimHp && !(this.hitT && this.hitT.t > 0)) {
        this.hitT = { t: 0.12, kill: false };
        if (this.critAim) a.progress('headshots');
      }
      this.lastAimE = e;
      this.lastAimHp = e ? e.hp : 0;
      if (this.hitT && this.hitT.t > 0) {
        this.hitT.t -= dt;
        this.el.hit.style.opacity = Math.min(1, this.hitT.t * 8);
        this.el.hit.classList.toggle('kill', this.hitT.kill);
      } else this.el.hit.style.opacity = 0;
      this.el.cross.classList.toggle('on', !!e && !this.critAim);
      this.el.cross.classList.toggle('crit', !!e && this.critAim);
      const tk = e ? e.id + '|' + Math.ceil((e.hp / e.maxHp) * 40) + (this.critAim ? 'c' : '') : '';
      if (this.last.tk !== tk) {
        this.last.tk = tk;
        if (!e) this.el.target.innerHTML = '';
        else {
          const bar = e.maxHp > 1 ? `<b><i style="width:${Math.max(2, (e.hp / e.maxHp) * 100)}%"></i></b>` : '';
          this.el.target.innerHTML = `${this.critAim ? '<span style="color:#ffd83a">HEAD · </span>' : ''}${e.hunter ? 'Hunter ' : ''}${(e.camo ? 'Camo ' : '') + (e.def.name || '')}${bar}`;
        }
      }
      // buffs, the biggest giant, quests, the next wave
      this.html('buffs', a.list().map((b) => `<span style="color:${b.css}">${b.name}${b.t != null ? ' ' + Math.ceil(b.t) + 's' : ''}</span>`).join(''));
      let boss = null;
      for (const x of g.enemies) if (!x.dead && x.boss && (!boss || x.maxHp > boss.maxHp)) boss = x;
      this.html('boss', boss ? `${boss.def.name}<b><i style="width:${Math.max(1, Math.round((boss.hp / boss.maxHp) * 100))}%"></i></b>` : '');
      const gold = a.golden || [];
      const gotGold = gold.filter((o) => o.got).length;
      this.html('quests', a.quests.map((q) => `<div class="${q.done ? 'done' : ''}">${q.text} <em>${q.have}/${q.need}</em></div>`).join('') + (gold.length ? `<div class="gold">Golden bananas on this map: <em>${gotGold}/${gold.length}</em></div>` : ''));
      const nw = this.nextWave;
      if (nw && nw.agg.length) {
        const parts = nw.agg.slice(0, 6).map((w) => `${w.count} ${MT.ENEMIES[w.type].name}${w.camo ? ' (Camo)' : ''}`);
        this.html('next', `<b>NEXT · ROUND ${nw.n}</b><br>${parts.join(' · ')}${nw.agg.length > 6 ? ' · ...' : ''}`);
      } else this.html('next', '');
      // health
      const hpK = a.hp / a.hpMax;
      this.el.hpBar.style.width = Math.max(0, hpK * 100) + '%';
      this.el.hp.classList.toggle('low', hpK < 0.35);
      this.set('hpTxt', `${this.g.heroDef.name}  ${Math.ceil(a.hp)} / ${a.hpMax}`);
      this.el.ko.style.display = a.ko > 0 ? 'flex' : 'none';
      if (a.ko > 0) this.set('koTxt', `Back in ${Math.ceil(a.ko)}s`);
      this.hurtFlash = Math.max(0, (this.hurtFlash || 0) - dt);
      this.el.hurt.style.opacity = Math.min(1, this.hurtFlash * 3 + (hpK < 0.3 ? 0.35 : 0));
      // grenade
      const gcd = a.grenadeCd;
      this.el.gren.classList.toggle('cd', gcd > 0);
      this.el.gren.firstChild.textContent = gcd > 0 ? Math.ceil(gcd) : 'G';
      // what E / F do here
      const pr = this.prompt;
      if (pr) {
        this.el.prompt.style.display = 'block';
        this.el.prompt.style.color = pr.color;
        if (this.el.promptTxt.textContent !== pr.text) this.el.promptTxt.textContent = pr.text;
        this.el.promptBar.parentNode.style.display = pr.charge != null ? 'block' : 'none';
        this.el.promptBar.style.width = Math.round((pr.charge || 0) * 100) + '%';
      } else this.el.prompt.style.display = 'none';
      this.abilT = (this.abilT || 0) - dt;
      if (this.abilT <= 0) {
        this.abilT = 0.1;
        this.updateAbilities();
      }
      this.drawMini();
      if (this.toastT > 0) {
        this.toastT -= dt;
        if (this.toastT <= 0) this.el.toast.style.opacity = 0;
      }
      if (this.bannerT > 0) {
        this.bannerT -= dt;
        if (this.bannerT <= 0) this.el.banner.style.opacity = 0;
      }
    }

    updateAbilities() {
      const btns = (this.g.hud.abilityBtns || []).slice(0, 9);
      const sig = btns.map((b) => b.ab.tower.id + b.ab.id).join(',');
      if (sig !== this.abilSig) {
        this.abilSig = sig;
        this.el.abil.innerHTML = btns.map((b, i) => `<div><img src="${this.icon(b.A.icon)}"><em>${i + 1}</em><u></u></div>`).join('');
      }
      btns.forEach((b, i) => {
        const div = this.el.abil.children[i];
        if (!div) return;
        const cd = b.ab.tower.abilityCd[b.ab.id] || 0;
        div.classList.toggle('cd', cd > 0);
        const txt = cd > 0 ? String(Math.ceil(cd)) : '';
        const u = div.lastChild;
        if (u.textContent !== txt) u.textContent = txt;
      });
    }

    icon(key) {
      if (!this.icons[key]) {
        try {
          this.icons[key] = this.g.textures.get(key).getSourceImage().toDataURL();
        } catch (e) {
          this.icons[key] = '';
        }
      }
      return this.icons[key];
    }

    drawMini() {
      const ctx = this.miniCtx, g = this.g, h = this.hero, T = this.terrain;
      const P = (x, y) => T.miniXY(x, y);
      ctx.drawImage(T.mini, 0, 0);
      for (const o of this.stationObjs) {
        const s = o.s;
        const [x, y] = P(s.x, s.y);
        ctx.fillStyle = s.cd > 0 ? '#6b7d99' : s.css;
        ctx.strokeStyle = '#1b335c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#ffd83a';
      for (const t of g.towers) {
        if (t === h) continue;
        const [x, y] = P(t.x, t.y);
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
      }
      for (const c of this.actions.crates) {
        const [x, y] = P(c.x, c.y);
        ctx.fillStyle = c.kind === 'weapon' ? '#ff5252' : '#c8955a';
        ctx.fillRect(x - 3, y - 3, 6, 6);
      }
      for (const c of this.actions.orbs) {
        const [x, y] = P(c.x, c.y);
        ctx.fillStyle = '#ff9100';
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, PI * 2);
        ctx.fill();
      }
      for (const e of g.enemies) {
        if (e.dead || e.burrowed) continue;
        const r = e.boss ? 3 : 1.6;
        const [x, y] = P(e.x, e.y);
        ctx.fillStyle = e === this.aim ? '#ff5a4a' : e.hunter ? '#ff1744' : e.boss ? '#ff2fd0' : e.camo ? '#9ad' : '#b05cff';
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      const [x, y] = P(h.x, h.y), a = this.yaw;
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, 26, a - 0.6, a + 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#1b335c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 7, y + Math.sin(a) * 7);
      ctx.lineTo(x + Math.cos(a + 2.5) * 5, y + Math.sin(a + 2.5) * 5);
      ctx.lineTo(x + Math.cos(a - 2.5) * 5, y + Math.sin(a - 2.5) * 5);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    }

    toast(msg, dur) {
      if (!this.built) return;
      this.el.toast.textContent = msg;
      this.el.toast.style.opacity = 1;
      this.toastT = (dur || 2200) / 1000;
    }

    banner(str, color, sub) {
      if (!this.built) return;
      this.el.banner.textContent = str;
      if (sub) {
        const s = document.createElement('small');
        s.textContent = sub;
        this.el.banner.appendChild(s);
      }
      this.el.banner.style.color = color || '#ffd83a';
      this.el.banner.style.opacity = 1;
      this.bannerT = 2;
    }
  }

  MT.View3D = View3D;
})();
