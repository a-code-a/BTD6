// Terrain for the 3D hero mode. The painted map becomes a height field (flat
// track, hills beside it, sunken water / lava / goo pools) with its scenery
// as 3D models. Around it lies open land to explore (OUT px on every side,
// tiled with the map's own ground so the edge is seamless): rolling hills or
// factory floors, more scenery, the track running out to a Wave Gate (where
// the next wave waits) and to the exit portal, and beyond that mountains,
// walls or a city skyline depending on the theme.
(function () {
  const CFG = MT.CFG;
  const W = CFG.MAP_W, H = CFG.H;
  const COLS = 129, ROWS = 91; // height samples across the map (~8 px apart)
  const WATER_Y = -2.5;
  const OUT = 420; // explorable land around the map
  const GATE = 250; // how far out the Wave Gate stands

  // amp: hill height beside the track; mtn: height of the land around the map
  const THEME = {
    yard: { amp: 22, freq: 1 / 190, outer: 'hills', mtn: 200, rock: 0x7d8a6a },
    jungle: { amp: 32, freq: 1 / 160, outer: 'hills', mtn: 240, rock: 0x4f7a45 },
    lab: { amp: 0, outer: 'walls', wall: 0x3b4654, trim: 0xffc107 },
    moon: { amp: 12, freq: 1 / 120, outer: 'hills', mtn: 140, rock: 0x9a9aa3 },
    volcano: { amp: 34, freq: 1 / 150, ridge: true, outer: 'hills', mtn: 330, rock: 0x5a3a33, lava: true },
    beach: { amp: 12, freq: 1 / 200, outer: 'hills', mtn: 120, rock: 0xd9b98a },
    desert: { amp: 24, freq: 1 / 170, ridge: true, outer: 'hills', mtn: 160, rock: 0xd79f62 },
    snow: { amp: 26, freq: 1 / 170, outer: 'hills', mtn: 280, rock: 0xbfcad6, snow: true },
    city: { amp: 0, outer: 'city' },
    factory: { amp: 0, outer: 'walls', wall: 0x4e4a42, trim: 0xff7043 },
    funpark: { amp: 10, freq: 1 / 200, outer: 'hills', mtn: 130, rock: 0x7a9e62 },
    fortress: { amp: 16, freq: 1 / 170, outer: 'hills', mtn: 220, rock: 0x8a8a8a },
    undersea: { amp: 18, freq: 1 / 150, outer: 'hills', mtn: 180, rock: 0x2d6f80 },
    bank: { amp: 0, outer: 'walls', wall: 0x3e3420, trim: 0xffd54f },
  };
  // scenery scattered over the land around the map
  const OUTER_DECOR = {
    yard: ['tree', 'tree', 'bush', 'bush', 'rock', 'bigrock'], jungle: ['palm', 'bananatree', 'bush', 'bigrock', 'tree'],
    lab: ['labcrate', 'pxbarrel', 'machine', 'tank', 'crate'], moon: ['moonrock', 'moonrock', 'bigrock'],
    volcano: ['bigrock', 'rock', 'deadtree'], beach: ['palm', 'beachrock', 'umbrella'], desert: ['cactus', 'desertrock', 'pyramid'],
    snow: ['pine', 'pine', 'snowrock', 'icecrystal', 'snowman'], city: ['lamp', 'planter', 'crate'], factory: ['barrel', 'toolbox', 'machine', 'crate'],
    funpark: ['tree', 'fairlight', 'bush', 'balloons'], fortress: ['tree', 'rock', 'column', 'bigrock'], undersea: ['kelp', 'coral', 'seastone'],
    bank: ['goldstack', 'moneybag', 'planter', 'column'],
  };
  const GRASS = {
    yard: [0x4f9a2c, 0x7cc44a], jungle: [0x2e7d32, 0x5fae3a], funpark: [0x4f9a2c, 0x86c94f], fortress: [0x5a8040, 0x7fa65a],
  };
  const LIQUID = { river: 'water', pond: 'water', sea: 'water', moat: 'water', fountain: 'water', lava: 'lava', goo: 'goo', icelake: 'ice' };

  const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

  function noise(seed) {
    const hash = (x, y) => {
      let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    };
    const n = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
      const u = smooth(xf), v = smooth(yf);
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    return (x, y) => n(x, y) * 0.55 + n(x * 2.1 + 17, y * 2.1 + 3) * 0.3 + n(x * 4.3 + 5, y * 4.3 + 11) * 0.15;
  }

  function pixel(src, x, y) {
    try {
      const d = src.getContext('2d').getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
      return (d[0] << 16) | (d[1] << 8) | d[2];
    } catch (e) {
      return 0x8b6a42;
    }
  }

  class Terrain {
    constructor(g) {
      this.g = g;
      const map = g.mapDef;
      this.map = map;
      this.th = THEME[map.theme] || THEME.yard;
      this.n = noise((map.seed || 1) * 13 + 7);
      this.L = MT.MapArt.layout(map, g.paths);
      this.h = new Float32Array(COLS * ROWS);
      this.dp = new Float32Array(COLS * ROWS); // distance to the track
      this.wd = new Float32Array(COLS * ROWS); // distance to water
      this.OUT = OUT;
      // where the hero may walk
      this.bounds = { x0: -OUT + 30, x1: W + OUT - 30, y0: -OUT + 30, y1: H + OUT - 30 };
      this.platforms = []; // { x, y, r, top }: things to stand on
      this.blockers = this.L.blockers.slice(); // circles the hero can't walk through
      this.compute();
      this.findGates();
    }

    hill(x, y) {
      const th = this.th;
      if (!th.amp) return 0;
      let v = this.n(x * th.freq, y * th.freq);
      if (th.ridge) v = 1 - Math.abs(v * 2 - 1);
      const mask = smooth(this.n(x / 420 + 40, y / 420 + 9) * 1.6 - 0.25);
      return th.amp * v * (0.35 + 0.65 * mask);
    }

    waterDist(x, y) {
      let wd = Infinity;
      for (const wa of this.L.pools) wd = Math.min(wd, MT.MapArt.waterDist(wa, x, y));
      return wd;
    }

    compute() {
      const g = this.g;
      const pw = this.map.pathWidth / 2;
      for (let j = 0; j < ROWS; j++) {
        for (let i = 0; i < COLS; i++) {
          const x = (i / (COLS - 1)) * W, y = (j / (ROWS - 1)) * H;
          let dp = Infinity;
          for (const p of g.paths) dp = Math.min(dp, p.distTo(x, y));
          const edge = Math.min(x, W - x, y, H - y);
          let h = this.hill(x, y) * smooth((dp - pw - 10) / 80) * smooth((edge - 4) / 60);
          const wd = this.waterDist(x, y);
          if (wd < 34) h *= smooth(wd / 34);
          if (wd < 0) h -= 10 * smooth(-wd / 16);
          const k = j * COLS + i;
          this.h[k] = h;
          this.dp[k] = dp;
          this.wd[k] = wd;
        }
      }
    }

    // where the tracks leave the map: starts (mutants come in) and ends (they escape)
    findGates() {
      const ex = [];
      for (const p of this.g.paths) {
        const pts = p.pts;
        const mk = (a, b, start) => {
          const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          return { x: b.x, y: b.y, dx: (b.x - a.x) / d, dy: (b.y - a.y) / d, start };
        };
        ex.push(mk(pts[Math.min(8, pts.length - 1)], pts[0], true));
        ex.push(mk(pts[Math.max(0, pts.length - 9)], pts[pts.length - 1], false));
      }
      this.exitList = ex;
      // one gate per track start (tracks that start together share it)
      this.gates = [];
      this.portals = [];
      for (const e of ex) {
        const list = e.start ? this.gates : this.portals;
        const dist = e.start ? GATE : 150;
        const x = e.x + e.dx * dist, y = e.y + e.dy * dist;
        if (list.some((o) => Math.hypot(o.x - x, o.y - y) < 90)) continue;
        list.push({ x, y, dx: e.dx, dy: e.dy, ex: e.x, ey: e.y });
      }
    }

    corridor(x, y) {
      let best = Infinity;
      for (const e of this.exitList) {
        const t = Math.max(0, (x - e.x) * e.dx + (y - e.y) * e.dy);
        const px = e.x + e.dx * t, py = e.y + e.dy * t;
        best = Math.min(best, Math.hypot(x - px, y - py));
      }
      return best;
    }

    // nearest sample of a grid (track / water distance)
    near(arr, x, y) {
      const i = Math.round(Math.max(0, Math.min(COLS - 1, (x / W) * (COLS - 1))));
      const j = Math.round(Math.max(0, Math.min(ROWS - 1, (y / H) * (ROWS - 1))));
      return arr[j * COLS + i];
    }

    // the land outside the map
    outerH(x, y) {
      const th = this.th;
      const d = Math.hypot(Math.max(0, -x, x - W), Math.max(0, -y, y - H));
      if (th.outer !== 'hills') return 0;
      const n = this.n(x / 240 + 3, y / 240 + 8);
      let h = (th.amp * 0.9 + 10) * n * smooth(d / 160);
      const ridge = 1 - Math.abs(this.n(x / 150, y / 150) * 2 - 1);
      h += th.mtn * Math.pow(smooth((d - OUT + 70) / 480), 1.25) * (0.45 + 0.35 * n + 0.3 * ridge);
      h *= smooth((this.corridor(x, y) - 36) / 90);
      return h;
    }

    // ground height anywhere (map px)
    height(x, y) {
      if (x < 0 || x > W || y < 0 || y > H) return this.outerH(x, y);
      const fx = Math.min(COLS - 1.001, (x / W) * (COLS - 1));
      const fy = Math.min(ROWS - 1.001, (y / H) * (ROWS - 1));
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
      const h = this.h, k = j * COLS + i;
      return h[k] * (1 - u) * (1 - v) + h[k + 1] * u * (1 - v) + h[k + COLS] * (1 - u) * v + h[k + COLS + 1] * u * v;
    }

    inMap(x, y) {
      return x >= 0 && x <= W && y >= 0 && y <= H;
    }

    // a free spot on open ground (for stations, crates, golden bananas...)
    free(x, y, r) {
      const b = this.bounds;
      if (x < b.x0 + r || x > b.x1 - r || y < b.y0 + r || y > b.y1 - r) return false;
      const pw = this.map.pathWidth / 2;
      if (this.inMap(x, y)) {
        if (this.near(this.dp, x, y) < pw + r + 8) return false;
        if (!this.map.allWater && this.near(this.wd, x, y) < r + 6) return false;
      } else if (this.corridor(x, y) < pw + r + 30) return false;
      if (this.blockers.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r)) return false;
      if (this.gates.concat(this.portals).some((o) => Math.hypot(o.x - x, o.y - y) < 110 + r)) return false;
      if (this.outerH(x, y) > 70 && !this.inMap(x, y)) return false;
      return true;
    }

    // ------------------------------------------------------------ meshes
    build(scene, renderer) {
      const T = THREE;
      this.scene = scene;
      this.renderer = renderer;
      const skip = {};
      MT.V3Models.decorTypes().forEach((t) => (skip[t] = 1));
      const { c, ctx } = MT.Draw.canvas(W, H, 2);
      MT.MapArt.paint(ctx, this.map, this.g.paths, skip);
      this.canvas = c;
      const tex = new T.CanvasTexture(c);
      tex.colorSpace = T.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      const pos = new Float32Array(COLS * ROWS * 3), uv = new Float32Array(COLS * ROWS * 2);
      for (let j = 0; j < ROWS; j++) {
        for (let i = 0; i < COLS; i++) {
          const k = j * COLS + i;
          pos[k * 3] = (i / (COLS - 1)) * W;
          pos[k * 3 + 1] = this.h[k];
          pos[k * 3 + 2] = (j / (ROWS - 1)) * H;
          uv[k * 2] = i / (COLS - 1);
          uv[k * 2 + 1] = 1 - j / (ROWS - 1);
        }
      }
      const idx = [];
      for (let j = 0; j < ROWS - 1; j++) {
        for (let i = 0; i < COLS - 1; i++) {
          const a = j * COLS + i, b = a + 1, d = a + COLS, e = d + 1;
          idx.push(a, d, b, b, d, e);
        }
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      this.ground = new T.Mesh(geo, new T.MeshLambertMaterial({ map: tex }));
      this.ground.receiveShadow = true;
      scene.add(this.ground);
      // the theme's plain ground, tiled (mirrored) over the land around the map
      const gc = MT.Draw.canvas(W, H, 0.6);
      MT.MapArt.paintGround(gc.ctx, this.map);
      this.groundTex = new T.CanvasTexture(gc.c);
      this.groundTex.colorSpace = T.SRGBColorSpace;
      this.groundTex.wrapS = this.groundTex.wrapT = T.MirroredRepeatWrapping;
      this.groundTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      this.edge = pixel(gc.c, 6, 6);
      this.buildLiquid();
      this.buildOuter();
      const th = this.th;
      if (th.outer === 'walls') this.buildWalls();
      else if (th.outer === 'city') this.buildCity();
      this.buildTrackOut(pixel(c, this.g.paths[0].pts[Math.floor(this.g.paths[0].pts.length / 2)].x * 2, this.g.paths[0].pts[Math.floor(this.g.paths[0].pts.length / 2)].y * 2));
      this.buildGates();
      this.buildDecor();
      this.buildGrass();
      this.buildMini();
    }

    buildLiquid() {
      const T = THREE;
      const pools = this.L.pools;
      if (!pools.length || this.map.allWater) return;
      const kind = LIQUID[pools[0].type] || 'water';
      const tex = liquidTexture(kind);
      this.liquidTex = tex;
      let mat;
      if (kind === 'lava') mat = new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.95 });
      else if (kind === 'goo') mat = new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.85 });
      else if (kind === 'ice') mat = new T.MeshLambertMaterial({ map: tex, transparent: true, opacity: 0.88 });
      else mat = new T.MeshPhongMaterial({ map: tex, transparent: true, opacity: 0.72, shininess: 110, specular: 0xffffff });
      const m = new T.Mesh(new T.PlaneGeometry(W, H), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(W / 2, WATER_Y, H / 2);
      m.renderOrder = 2;
      this.liquid = m;
      this.liquidKind = kind;
      this.scene.add(m);
    }

    // the land around the map, tiled with the map's ground; mountains at its edge
    buildOuter() {
      const T = THREE;
      const th = this.th;
      const SIZE = 3600, N = 120; // 30 px cells lined up with the map edges
      const geo = new T.PlaneGeometry(SIZE, SIZE, N, N);
      geo.rotateX(-Math.PI / 2);
      geo.translate(W / 2, 0, H / 2);
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      const col = new Float32Array(pos.count * 3);
      const rock = new T.Color(th.rock || 0x888888), white = new T.Color(1, 1, 1), snow = new T.Color(1.15, 1.15, 1.2), c = new T.Color();
      const glow = new T.Color(1.4, 0.7, 0.4);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getZ(i);
        const inside = x > 0.5 && x < W - 0.5 && y > 0.5 && y < H - 0.5;
        const h = inside ? -14 : this.outerH(x, y) - 0.4;
        pos.setY(i, h);
        uv.setXY(i, x / W, 1 - y / H);
        const k = th.mtn ? Math.min(1, Math.max(0, (h - 25) / (th.mtn * 0.5))) : 0;
        c.copy(white).lerp(rock, k * 0.85);
        if (th.snow && h > th.mtn * 0.45) c.copy(snow);
        if (th.lava && h > th.mtn * 0.75) c.lerp(glow, 0.4);
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new T.BufferAttribute(col, 3));
      geo.computeVertexNormals();
      this.groundTex.repeat.set(1, 1);
      const m = new T.Mesh(geo, new T.MeshLambertMaterial({ map: this.groundTex, vertexColors: true }));
      m.receiveShadow = true;
      this.scene.add(m);
    }

    // indoor maps: the walls stand at the edge of the explorable floor, with gates for the tracks
    buildWalls() {
      const T = THREE;
      const th = this.th;
      const B = new MT.V3Models.Builder();
      const HT = 170, TH = 24, seg = 40;
      const x0 = -OUT, x1 = W + OUT, y0 = -OUT, y1 = H + OUT;
      const edges = [
        [(t) => [t, y0 - TH / 2], x0, x1, 0], [(t) => [t, y1 + TH / 2], x0, x1, 0],
        [(t) => [x0 - TH / 2, t], y0, y1, 1], [(t) => [x1 + TH / 2, t], y0, y1, 1],
      ];
      for (const [fn, a, b, vert] of edges) {
        let n = 0;
        for (let t = a - TH; t < b + TH; t += seg, n++) {
          const [x, y] = fn(t + seg / 2);
          if (this.corridor(x, y) < 70) continue;
          if (vert) {
            B.box(TH, HT, seg + 1, th.wall, x, HT / 2 - 5, y);
            B.box(TH + 4, 8, seg + 1, th.trim, x, HT - 5, y);
            if (n % 3 === 0) B.box(TH + 2, 26, 18, 0xfff59d, x, 80, y);
          } else {
            B.box(seg + 1, HT, TH, th.wall, x, HT / 2 - 5, y);
            B.box(seg + 1, 8, TH + 4, th.trim, x, HT - 5, y);
            if (n % 3 === 0) B.box(18, 26, TH + 2, 0xfff59d, x, 80, y);
          }
        }
      }
      // warning stripes round the floor of the map itself
      for (let i = 0; i < 4; i++) {
        const [x, y, w, d] = [[W / 2, -6, W + 12, 6], [W / 2, H + 6, W + 12, 6], [-6, H / 2, 6, H], [W + 6, H / 2, 6, H]][i];
        B.box(w, 1, d, th.trim, x, 0.3, y);
      }
      const walls = new T.Mesh(B.build(), MT.V3Models.material());
      walls.castShadow = walls.receiveShadow = true;
      this.scene.add(walls);
    }

    // city maps: blocks of buildings beyond the explorable streets
    buildCity() {
      const T = THREE;
      const B = new MT.V3Models.Builder();
      const rnd = MT.Draw.rng(this.map.seed * 3 + 1);
      const colors = [0x78909c, 0x8d6e63, 0x90a4ae, 0xa1887f, 0x5c6bc0, 0x607d8b];
      for (let gx = -OUT - 700; gx < W + OUT + 700; gx += 90) {
        for (let gy = -OUT - 600; gy < H + OUT + 600; gy += 90) {
          const cx = gx + 45, cy = gy + 45;
          if (cx > -OUT - 40 && cx < W + OUT + 40 && cy > -OUT - 40 && cy < H + OUT + 40) continue;
          if (this.corridor(cx, cy) < 110) continue;
          if (rnd() < 0.15) continue;
          const d = Math.hypot(Math.max(0, -OUT - cx, cx - W - OUT), Math.max(0, -OUT - cy, cy - H - OUT));
          const h = 80 + rnd() * 140 + d * 0.3;
          const w = 50 + rnd() * 25, dd = 50 + rnd() * 25;
          const col = colors[Math.floor(rnd() * colors.length)];
          B.box(w, h, dd, col, cx, h / 2, cy);
          for (let y = 18; y < h - 12; y += 22) B.box(w + 1, 7, dd + 1, 0xfff3b0, cx, y, cy);
          B.box(w + 4, 4, dd + 4, 0x37474f, cx, h + 2, cy);
        }
      }
      const city = new T.Mesh(B.build(), MT.V3Models.material());
      city.castShadow = city.receiveShadow = true;
      this.scene.add(city);
    }

    // the tracks run on out of the map: to the Wave Gates and the exit portals
    buildTrackOut(color) {
      const T = THREE;
      const pw = this.map.pathWidth;
      const B = new MT.V3Models.Builder();
      for (const e of this.exitList) {
        const len = e.start ? GATE + 90 : 190;
        const n = Math.ceil(len / 20);
        for (let i = 0; i < n; i++) {
          const t0 = -30 + i * 20, t1 = t0 + 21;
          const x = e.x + e.dx * (t0 + t1) / 2, y = e.y + e.dy * (t0 + t1) / 2;
          if (this.inMap(x, y)) continue;
          const ang = Math.atan2(e.dx, e.dy);
          const h = this.outerH(x, y);
          B.box(pw + 10, 1.2, 21, MT.V3Models.C.brown, x, h + 0.2, y, 0, ang, 0);
          B.box(pw, 1.2, 21, color, x, h + 0.6, y, 0, ang, 0);
        }
      }
      const m = new T.Mesh(B.build(), MT.V3Models.material());
      m.receiveShadow = true;
      this.scene.add(m);
    }

    buildGates() {
      const T = THREE;
      const pw = this.map.pathWidth;
      const B = new MT.V3Models.Builder();
      for (const gt of this.gates) {
        const px = -gt.dy, py = gt.dx; // across the track
        const w = pw / 2 + 16, h0 = this.outerH(gt.x, gt.y);
        const ang = Math.atan2(gt.dx, gt.dy);
        for (const s of [-1, 1]) {
          const x = gt.x + px * w * s, y = gt.y + py * w * s;
          B.box(16, 90, 16, 0x4a148c, x, h0 + 45, y, 0, ang, 0);
          B.box(20, 8, 20, 0xffd83a, x, h0 + 92, y, 0, ang, 0);
          this.blockers.push({ x, y, r: 12 });
        }
        B.box(w * 2 + 24, 14, 14, 0x6a1b9a, gt.x, h0 + 84, gt.y, 0, ang, 0);
        for (let i = -2; i <= 2; i++) B.box(10, 14.5, 14.5, i % 2 ? 0x212121 : 0xffd83a, gt.x + px * i * 14, h0 + 84, gt.y + py * i * 14, 0, ang, 0);
        // the waiting pen behind it: a fence of posts
        const bx = gt.x + gt.dx * 95, by = gt.y + gt.dy * 95;
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2;
          const x = bx + Math.cos(a) * 80, y = by + Math.sin(a) * 80;
          if (Math.hypot(x - gt.x, y - gt.y) < 60) continue;
          B.cyl(2.5, 26, MT.V3Models.C.darkwood, x, this.outerH(x, y) + 13, y);
        }
        gt.pen = { x: bx, y: by };
      }
      for (const pt of this.portals) {
        const h0 = this.outerH(pt.x, pt.y) + 60;
        const ang = Math.atan2(pt.dx, pt.dy);
        B.torus(52, 8, 0x7b1fa2, pt.x, h0, pt.y, 0, ang, 0);
        B.torus(44, 3, 0xe040fb, pt.x, h0, pt.y, 0, ang, 0);
      }
      const m = new T.Mesh(B.build(), MT.V3Models.material());
      m.castShadow = true;
      this.scene.add(m);
      // the swirl inside the exit portals
      this.portalDiscs = this.portals.map((pt) => {
        const d = new T.Mesh(new T.CircleGeometry(44, 32), new T.MeshBasicMaterial({ color: 0x9c27b0, transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false }));
        d.position.set(pt.x, this.outerH(pt.x, pt.y) + 60, pt.y);
        d.rotation.y = Math.atan2(pt.dx, pt.dy);
        this.scene.add(d);
        return d;
      });
    }

    addDecor(d, mat, outer) {
      const T = THREE;
      const geo = MT.V3Models.decorGeo(d.type);
      if (!geo) return null;
      const m = MT.V3Models.withOutline(geo, mat);
      m.castShadow = m.receiveShadow = true;
      const k = (d.r ? d.r / 30 : 1) * (d.s || 1);
      m.scale.setScalar(k);
      const y = this.height(d.x, d.y) - 0.5;
      m.position.set(d.x, y, d.y);
      m.rotation.y = ((d.seed || d.x * 7 + d.y * 13) % 628) / 100;
      if (d.type === 'house' || d.type === 'building') m.rotation.y = 0;
      this.scene.add(m);
      // flat-topped things can be climbed (jump on them)
      const top = geo.userData.h * k;
      const r = (d.r || 30) * (d.type === 'house' ? 2.2 : 0.75);
      if (PLATFORM[d.type] && top < 130) this.platforms.push({ x: d.x, y: d.y, r: r * PLATFORM[d.type], top: y + top });
      if (outer) this.blockers.push({ x: d.x, y: d.y, r: (d.r || 20) * 0.6 });
      return m;
    }

    buildDecor() {
      const mat = MT.V3Models.material();
      this.decorKeys = {};
      const tops = this.L.decor.filter((d) => d.top);
      this.L.decor.forEach((d) => {
        if (!this.addDecor(d, mat, false)) return;
        if (d.top) this.decorKeys['mapov_' + this.map.id + '_' + tops.indexOf(d)] = 1;
      });
      // the land around the map
      const types = (OUTER_DECOR[this.map.theme] || OUTER_DECOR.yard).filter((t) => MT.V3Models.hasDecor(t));
      const rnd = MT.Draw.rng((this.map.seed || 1) * 17 + 2);
      let placed = 0;
      for (let i = 0; i < 900 && placed < 56; i++) {
        const x = -OUT + 40 + rnd() * (W + OUT * 2 - 80), y = -OUT + 40 + rnd() * (H + OUT * 2 - 80);
        if (this.inMap(x, y) || Math.hypot(Math.max(0, -x, x - W), Math.max(0, -y, y - H)) < 40) continue;
        const r = 24 + rnd() * 14;
        if (!this.free(x, y, r)) continue;
        this.addDecor({ type: types[Math.floor(rnd() * types.length)], x, y, r, s: 0.8 + rnd() * 0.5, seed: Math.floor(rnd() * 1e6) }, mat, true);
        placed++;
      }
    }

    // tufts of grass on green maps, everywhere away from the track and the water
    buildGrass() {
      const T = THREE;
      const cols = GRASS[this.map.theme];
      if (!cols) return;
      const B = new MT.V3Models.Builder();
      B.cone(1.1, 9, cols[0], -1.4, 4.5, 0, 0, 0, 0.3, 4);
      B.cone(1.1, 12, cols[1], 0, 6, 0.6, 0.2, 0, 0, 4);
      B.cone(1.1, 8, cols[0], 1.5, 4, -0.4, -0.25, 0, -0.35, 4);
      B.cone(1, 10, cols[1], 0.2, 5, -1.4, -0.3, 0, 0.1, 4);
      const geo = B.build();
      const N = this.map.theme === 'jungle' ? 6000 : 4800;
      const mesh = new T.InstancedMesh(geo, MT.V3Models.material(), N);
      mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(N * 3).fill(1), 3);
      const rnd = MT.Draw.rng((this.map.seed || 1) * 5 + 3);
      const M = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), s = new T.Vector3(), c = new T.Color();
      const b = this.bounds;
      let n = 0;
      for (let tries = 0; tries < N * 4 && n < N; tries++) {
        // half on the map, half on the land around it
        const out = tries % 2;
        const x = out ? b.x0 + rnd() * (b.x1 - b.x0) : 4 + rnd() * (W - 8);
        const y = out ? b.y0 + rnd() * (b.y1 - b.y0) : 4 + rnd() * (H - 8);
        if (out && this.inMap(x, y)) continue;
        if (!out && (this.near(this.dp, x, y) < this.map.pathWidth / 2 + 10 || this.near(this.wd, x, y) < 6)) continue;
        if (out && this.corridor(x, y) < this.map.pathWidth / 2 + 12) continue;
        if (this.blockers.some((o) => Math.hypot(o.x - x, o.y - y) < o.r * 0.7)) continue;
        const k = 0.45 + rnd() * 0.55;
        p.set(x, this.height(x, y) - 0.5, y);
        e.set((rnd() - 0.5) * 0.3, rnd() * 6.28, (rnd() - 0.5) * 0.3);
        q.setFromEuler(e);
        s.set(k, k * (0.8 + rnd() * 0.5), k);
        M.compose(p, q, s);
        mesh.setMatrixAt(n, M);
        const br = 0.75 + rnd() * 0.45;
        c.setRGB(br, br * (0.95 + rnd() * 0.1), br);
        mesh.setColorAt(n, c);
        n++;
      }
      mesh.count = n;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }

    // overview of the whole explorable world for the minimap
    buildMini() {
      const MW = 210, k = MW / (W + OUT * 2), MH = Math.round((H + OUT * 2) * k);
      const mc = (this.mini = document.createElement('canvas'));
      mc.width = MW;
      mc.height = MH;
      this.miniK = k;
      const ctx = mc.getContext('2d');
      ctx.drawImage(this.groundTex.image, 0, 0, MW, MH);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, 0, MW, MH);
      ctx.strokeStyle = '#8b6a42';
      ctx.lineWidth = this.map.pathWidth * k;
      for (const e of this.exitList) {
        ctx.beginPath();
        ctx.moveTo((e.x + OUT) * k, (e.y + OUT) * k);
        const len = e.start ? GATE + 80 : 170;
        ctx.lineTo((e.x + e.dx * len + OUT) * k, (e.y + e.dy * len + OUT) * k);
        ctx.stroke();
      }
      ctx.drawImage(this.canvas, OUT * k, OUT * k, W * k, H * k);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1;
      ctx.strokeRect(OUT * k, OUT * k, W * k, H * k);
      ctx.fillStyle = '#e040fb';
      for (const g of this.gates) ctx.fillRect((g.x + OUT) * k - 4, (g.y + OUT) * k - 4, 8, 8);
    }

    // world point -> minimap pixel
    miniXY(x, y) {
      return [(x + OUT) * this.miniK, (y + OUT) * this.miniK];
    }

    update(time) {
      if (this.liquidTex) {
        const sp = this.liquidKind === 'lava' ? 0.000008 : this.liquidKind === 'ice' ? 0 : 0.000022;
        this.liquidTex.offset.set(time * sp, time * sp * 0.6);
      }
      if (this.portalDiscs) for (const d of this.portalDiscs) d.material.opacity = 0.45 + Math.sin(time * 0.004) * 0.15;
      if (!this.liquid) return;
      const m = this.liquid.material;
      if (this.liquidKind === 'lava') m.color.setHSL(0.06 + Math.sin(time * 0.0016) * 0.015, 1, 0.52 + Math.sin(time * 0.003) * 0.04);
      else if (this.liquidKind === 'water') m.opacity = 0.68 + Math.sin(time * 0.002) * 0.05;
    }
  }

  // things with a flat enough top to stand on (share of the radius)
  const PLATFORM = {
    house: 0.55, doghouse: 0.9, crate: 1.1, labcrate: 1.1, bananacrates: 1, pxbarrel: 1, barrel: 1, rock: 0.9, bigrock: 0.9,
    moonrock: 0.9, beachrock: 0.9, desertrock: 0.9, snowrock: 0.9, seastone: 0.9, tank: 0.9, machine: 1, igloo: 0.6,
    sandcastle: 0.8, skullrock: 0.6, column: 0.5, goldstack: 1, treasure: 1, toolbox: 1, planter: 1, tree: 0.55, pine: 0.3,
    bush: 0.7, pyramid: 0.2, avldome: 0.6, building: 0.8,
  };

  // tiling, slowly drifting surface for water, lava, goo and ice
  function liquidTexture(kind) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    const rnd = MT.Draw.rng(77);
    const base = { water: '#3d9fe8', lava: '#ff6a00', goo: '#9c45d1', ice: '#d6f0ff' }[kind];
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    const wrap = (fn) => {
      for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) {
        ctx.save();
        ctx.translate(dx, dy);
        fn();
        ctx.restore();
      }
    };
    if (kind === 'water') {
      for (let i = 0; i < 70; i++) {
        const x = rnd() * 256, y = rnd() * 256, w = 10 + rnd() * 26;
        const a = 0.18 + rnd() * 0.3, lw = 1.5 + rnd() * 2;
        wrap(() => {
          ctx.strokeStyle = 'rgba(255,255,255,' + a + ')';
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(x - w, y);
          ctx.quadraticCurveTo(x, y - 5, x + w, y);
          ctx.stroke();
        });
      }
    } else if (kind === 'lava') {
      for (let i = 0; i < 40; i++) {
        const x = rnd() * 256, y = rnd() * 256, r = 6 + rnd() * 22;
        wrap(() => {
          const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
          gr.addColorStop(0, 'rgba(255,240,120,0.9)');
          gr.addColorStop(1, 'rgba(255,160,0,0)');
          ctx.fillStyle = gr;
          ctx.fillRect(x - r, y - r, r * 2, r * 2);
        });
      }
      for (let i = 0; i < 26; i++) {
        const x = rnd() * 256, y = rnd() * 256, lw = 2 + rnd() * 2;
        const pts = [];
        for (let k = 0; k < 4; k++) pts.push([(rnd() - 0.5) * 50, (rnd() - 0.5) * 50]);
        wrap(() => {
          ctx.strokeStyle = 'rgba(70,20,0,0.55)';
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(x, y);
          for (const [dx, dy] of pts) ctx.lineTo(x + dx, y + dy);
          ctx.stroke();
        });
      }
    } else if (kind === 'goo') {
      for (let i = 0; i < 50; i++) {
        const x = rnd() * 256, y = rnd() * 256, r = 3 + rnd() * 10;
        wrap(() => {
          ctx.strokeStyle = 'rgba(240,200,255,0.6)';
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      }
    } else {
      for (let i = 0; i < 30; i++) {
        const x = rnd() * 256, y = rnd() * 256, dx = (rnd() - 0.5) * 60, dy = (rnd() - 0.5) * 60;
        wrap(() => {
          ctx.strokeStyle = 'rgba(255,255,255,0.8)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + dx, y + dy);
          ctx.stroke();
        });
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(W / 150, H / 150);
    return t;
  }

  MT.V3Terrain = Terrain;
  MT.V3Terrain.WATER_Y = WATER_Y;
  MT.V3Terrain.OUT = OUT;
})();
