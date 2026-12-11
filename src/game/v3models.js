// Procedural low-poly 3D models for the 3D hero mode: minions, purple
// mutants, giants, villains, heroes, towers, stations and map scenery.
// Every model is built from simple shapes (capsules, spheres, cylinders...)
// and merged into ONE vertex-coloured geometry per kind, so a whole wave of
// one mutant type is a single instanced draw call.
// Convention: y is up, the model stands on y = 0 and looks along +z.
(function () {
  const PI = Math.PI;
  const C = {
    yellow: 0xffd83a, denim: 0x3a6fb7, black: 0x2b2b30, metal: 0xc5ccd3, steel: 0x8a96a3, white: 0xffffff,
    eye: 0xf7f7f2, brown: 0x6d4c41, wood: 0xa0703f, darkwood: 0x6b4426, purple: 0x8e44c9, gold: 0xffc93c,
    red: 0xe53935, skin: 0xf2c9a0, green: 0x4caf50, leaf: 0x43a047, leaf2: 0x66bb6a, stone: 0x9e9e9e,
  };

  let G = null; // unit shapes, created on first use
  const geoCache = new Map();
  function shapes() {
    if (G) return G;
    const T = THREE;
    G = {
      sphere: new T.SphereGeometry(1, 10, 7),
      hemi: new T.SphereGeometry(1, 10, 4, 0, PI * 2, 0, PI / 2),
      box: new T.BoxGeometry(1, 1, 1),
      cyl: new T.CylinderGeometry(1, 1, 1, 10),
      dodeca: new T.DodecahedronGeometry(1, 0),
    };
    return G;
  }
  function cached(key, make) {
    let g = geoCache.get(key);
    if (!g) {
      g = make();
      geoCache.set(key, g);
    }
    return g;
  }

  class Builder {
    constructor() {
      shapes();
      this.parts = [];
    }
    put(geo, color, x, y, z, rx, ry, rz, sx, sy, sz) {
      const T = THREE;
      const m = new T.Matrix4().compose(
        new T.Vector3(x || 0, y || 0, z || 0),
        new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0)),
        new T.Vector3(sx, sy, sz),
      );
      this.parts.push({ geo, color, m });
      return this;
    }
    sphere(r, c, x, y, z, sx = 1, sy = 1, sz = 1, rx, ry, rz) {
      return this.put(G.sphere, c, x, y, z, rx, ry, rz, r * sx, r * sy, r * sz);
    }
    // upper half sphere (flip = lower half)
    hemi(r, c, x, y, z, sy = 1, flip, sx = 1, sz = 1) {
      return this.put(G.hemi, c, x, y, z, flip ? PI : 0, 0, 0, r * sx, r * sy, r * sz);
    }
    box(w, h, d, c, x, y, z, rx, ry, rz) {
      return this.put(G.box, c, x, y, z, rx, ry, rz, w, h, d);
    }
    // cylinder along y; rTop for a tapered one
    cyl(r, h, c, x, y, z, rx, ry, rz, rTop, seg = 10) {
      const k = rTop != null ? Math.round((rTop / r) * 100) / 100 : 1;
      const geo = k === 1 && seg === 10 ? G.cyl : cached('cyl' + k + '_' + seg, () => new THREE.CylinderGeometry(k, 1, 1, seg));
      return this.put(geo, c, x, y, z, rx, ry, rz, r, h, r);
    }
    cone(r, h, c, x, y, z, rx, ry, rz, seg = 10) {
      const geo = cached('cone' + seg, () => new THREE.ConeGeometry(1, 1, seg));
      return this.put(geo, c, x, y, z, rx, ry, rz, r, h, r);
    }
    capsule(r, len, c, x, y, z, rx, ry, rz) {
      const k = Math.max(0.01, Math.round((len / r) * 20) / 20);
      const geo = cached('cap' + k, () => new THREE.CapsuleGeometry(1, k, 3, 10));
      return this.put(geo, c, x, y, z, rx, ry, rz, r, r, r);
    }
    torus(R, tube, c, x, y, z, rx, ry, rz, arc = PI * 2) {
      const k = Math.round((tube / R) * 100) / 100, a = Math.round(arc * 100) / 100;
      const geo = cached('tor' + k + '_' + a, () => new THREE.TorusGeometry(1, k, 5, 14, a));
      return this.put(geo, c, x, y, z, rx, ry, rz, R, R, R);
    }
    rock(r, c, x, y, z, sx = 1, sy = 0.7, sz = 1, ry = 0) {
      return this.put(G.dodeca, c, x, y, z, 0.3, ry, 0.2, r * sx, r * sy, r * sz);
    }
    build() {
      const T = THREE;
      const list = [];
      let n = 0;
      for (const p of this.parts) {
        const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
        g.applyMatrix4(p.m);
        list.push([g, p.color]);
        n += g.attributes.position.count;
      }
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
      const c = new T.Color();
      let o = 0;
      for (const [g, color] of list) {
        const cnt = g.attributes.position.count;
        pos.set(g.attributes.position.array, o * 3);
        nor.set(g.attributes.normal.array, o * 3);
        c.setHex(color);
        for (let i = 0; i < cnt; i++) {
          col[(o + i) * 3] = c.r;
          col[(o + i) * 3 + 1] = c.g;
          col[(o + i) * 3 + 2] = c.b;
        }
        o += cnt;
        g.dispose();
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
      geo.setAttribute('color', new T.BufferAttribute(col, 3));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      geo.userData.h = geo.boundingBox.max.y;
      return geo;
    }
  }

  const shade = (hex, k) => {
    const c = new THREE.Color(hex);
    c.multiplyScalar(k);
    return c.getHex();
  };

  // ------------------------------------------------------------ characters
  // A minion: one capsule body, overalls, goggles, little arms and shoes.
  // Returns anchor points (hand, head top...) for props.
  function minion(B, o) {
    const h = o.h, R = h * (o.fat || 0.29);
    const foot = h * 0.08;
    const len = Math.max(0.01, h - foot - 2 * R);
    const by = foot + R; // centre of the bottom of the body
    const top = foot + 2 * R + len;
    const skin = o.skin != null ? o.skin : C.yellow;
    const cloth = o.cloth != null ? o.cloth : C.denim;
    B.capsule(R, len, skin, 0, by + len / 2, 0);
    // overalls
    const oh = len * 0.3 + R * 0.05;
    if (cloth !== -1) {
      B.hemi(R * 1.035, cloth, 0, by, 0, 1, true);
      B.cyl(R * 1.035, oh, cloth, 0, by + oh / 2, 0);
      B.box(R * 0.95, R * 0.72, R * 0.22, cloth, 0, by + oh + R * 0.3, R * 0.92);
      for (const s of [-1, 1]) {
        B.box(R * 0.15, R * 0.9, R * 0.12, cloth, s * R * 0.4, by + oh + R * 0.62, R * 0.85, -0.3, 0, 0);
        B.sphere(R * 0.08, C.black, s * R * 0.36, by + oh + R * 0.6, R * 1.04);
      }
      B.box(R * 0.36, R * 0.24, R * 0.05, shade(cloth, 0.8), 0, by + oh + R * 0.25, R * 1.04);
    }
    // legs and shoes
    for (const s of [-1, 1]) {
      B.cyl(R * 0.2, foot * 1.5, cloth === -1 ? skin : cloth, s * R * 0.42, foot * 0.75, 0);
      B.sphere(R * 0.27, o.shoes || C.black, s * R * 0.42, foot * 0.35, R * 0.14, 1, 0.6, 1.4);
    }
    // goggle strap and goggles
    const ey = by + len * (o.eyeAt || 0.85);
    B.cyl(R * 1.045, h * 0.065, o.band != null ? o.band : C.black, 0, ey, 0);
    const n = o.eyes || 2;
    const gr = n === 1 ? R * 0.5 : R * 0.37;
    const xs = n === 1 ? [0] : [-R * 0.42, R * 0.42];
    for (const x of xs) {
      const z = Math.sqrt(Math.max(0, R * R - x * x)) * 0.96;
      const ry = Math.atan2(x, z);
      const fx = Math.sin(ry), fz = Math.cos(ry);
      B.torus(gr, gr * 0.28, o.goggle || C.metal, x, ey, z, 0, ry, 0);
      B.sphere(gr * 0.9, C.eye, x, ey, z - gr * 0.08, 1, 1, 0.5, 0, ry, 0);
      B.sphere(gr * 0.42, o.iris || 0x7b5530, x + fx * gr * 0.32, ey, z + fz * gr * 0.32, 1, 1, 0.5, 0, ry, 0);
      B.sphere(gr * 0.2, C.black, x + fx * gr * 0.42, ey, z + fz * gr * 0.42, 1, 1, 0.5, 0, ry, 0);
    }
    // mouth
    const my = ey - R * 0.88;
    if (o.mouth === 'teeth') {
      B.box(R * 0.8, R * 0.34, R * 0.12, 0x3a0d0d, 0, my, R * 0.95);
      for (let i = 0; i < 4; i++) B.box(R * 0.15, R * 0.16, R * 0.06, C.white, -R * 0.27 + i * R * 0.18, my + R * 0.09, R * 1.01);
      for (const s of [-1, 1]) B.cone(R * 0.07, R * 0.22, C.white, s * R * 0.3, my - R * 0.08, R * 1.0, PI, 0, 0, 5);
    } else B.torus(R * 0.26, R * 0.055, 0x4a2410, 0, my + R * 0.1, R * 0.97, 0, 0, PI, PI);
    // arms: the left one hangs, the right one holds the tool forward
    const ay = by + len * 0.42;
    const arm = o.arm || 1;
    B.capsule(R * 0.16 * arm, h * 0.2, skin, -R * 1.07, ay - h * 0.06, 0, 0, 0, -0.45);
    B.sphere(R * 0.22 * arm, C.black, -R * 1.2, ay - h * 0.17, R * 0.04);
    const hand = { x: R * 1.02, y: ay, z: R * 0.45 + h * 0.14 };
    if (o.armOut === false) {
      B.capsule(R * 0.16 * arm, h * 0.2, skin, R * 1.07, ay - h * 0.06, 0, 0, 0, 0.45);
      B.sphere(R * 0.22 * arm, C.black, R * 1.2, ay - h * 0.17, R * 0.04);
    } else {
      B.capsule(R * 0.16 * arm, h * 0.16, skin, R * 1.02, ay, R * 0.45, PI / 2, 0, 0);
      B.sphere(R * 0.22 * arm, C.black, hand.x, hand.y, hand.z);
    }
    // hair
    if (o.hair === 'sprout') {
      for (let i = 0; i < 5; i++) B.cyl(R * 0.03, R * 0.45, C.black, (i - 2) * R * 0.08, top + R * 0.12, 0, 0, 0, (i - 2) * 0.32);
    } else if (o.hair === 'wild') {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * PI * 2, t = 0.5 + (i % 3) * 0.18;
        B.cone(R * 0.11, R * 0.8, C.black, Math.sin(a) * R * 0.42, top - R * 0.12, Math.cos(a) * R * 0.42, t * Math.cos(a), 0, -t * Math.sin(a), 5);
      }
      B.cone(R * 0.12, R * 0.9, C.black, 0, top + R * 0.15, 0, 0, 0, 0, 5);
    } else if (o.hair === 'slick') {
      B.hemi(R * 1.03, C.black, 0, top - R, 0, 0.55);
      B.cone(R * 0.25, R * 0.5, C.black, 0, top - R * 0.1, R * 0.6, 1.2, 0, 0, 4);
    }
    return { R, h, by, len, top, ey, ay, hand, oh, foot };
  }

  // A cartoon human (heroes and villains)
  function human(B, o) {
    const h = o.h, w = h * (o.w || 0.14);
    const legH = h * (o.legs || 0.4);
    const skin = o.skin || C.skin;
    for (const s of [-1, 1]) {
      B.cyl(w * 0.32, legH, o.bottom, s * w * 0.45, legH / 2, 0, 0, 0, 0, w * 0.36);
      B.sphere(w * 0.42, o.shoes || C.black, s * w * 0.45, w * 0.2, w * 0.3, 1, 0.55, 1.6);
    }
    const tH = h * (o.torso || 0.34);
    const ty = legH + tH / 2;
    if (o.coat) B.cyl(w * 1.2, tH + legH * 0.55, o.top, 0, legH * 0.45 + (tH + legH * 0.55) / 2, 0, 0, 0, 0, w * 0.92);
    else if (o.dress) B.cone(w * 1.6, legH * 1.1, o.top, 0, legH * 0.55 + legH * 0.1, 0, 0, 0, 0, 14);
    B.cyl(w, tH, o.top, 0, ty, 0, 0, 0, 0, w * (o.chest || 1.15));
    if (o.belly) B.sphere(w * 1.05, o.top, 0, ty - tH * 0.1, w * 0.25, 1, 0.95, 0.9);
    B.sphere(w * (o.chest || 1.15), o.top, 0, legH + tH, 0, 1, 0.45, 0.9);
    if (o.pads) for (const s of [-1, 1]) B.box(w * 0.9, w * 0.35, w * 1.1, o.pads, s * w * 1.05, legH + tH * 1.02, 0);
    // head
    const hr = h * (o.head || 0.115);
    const hy = legH + tH + hr * 1.05;
    B.cyl(w * 0.35, hr * 0.6, skin, 0, legH + tH + hr * 0.2, 0);
    B.sphere(hr, skin, 0, hy, 0, 1, o.headY || 1.08, 1);
    if (o.nose === 'long') B.cone(hr * 0.24, hr * 1.0, skin, 0, hy - hr * 0.08, hr * 1.35, PI / 2, 0, 0, 8);
    else B.sphere(hr * 0.17, shade(skin, 0.9), 0, hy - hr * 0.1, hr * 0.98);
    for (const s of [-1, 1]) {
      B.sphere(hr * 0.17, C.white, s * hr * 0.36, hy + hr * 0.18, hr * 0.86, 1, 1.1, 0.6);
      B.sphere(hr * 0.09, o.iris || C.black, s * hr * 0.36, hy + hr * 0.16, hr * 0.96);
      if (o.glasses) B.torus(hr * 0.24, hr * 0.05, o.glasses, s * hr * 0.38, hy + hr * 0.17, hr * 0.92);
      if (o.goggles) B.torus(hr * 0.27, hr * 0.09, o.goggles, s * hr * 0.38, hy + hr * 0.3, hr * 0.85);
    }
    B.torus(hr * 0.25, hr * 0.05, 0x5a2a18, 0, hy - hr * 0.42, hr * 0.92, 0, 0, PI, PI);
    if (o.mustache) B.box(hr * 0.85, hr * 0.17, hr * 0.22, o.hairC || C.black, 0, hy - hr * 0.33, hr * 0.94);
    const hc = o.hairC || C.black;
    switch (o.hair) {
      case 'bowl':
        B.hemi(hr * 1.1, hc, 0, hy + hr * 0.12, 0, 0.9);
        B.box(hr * 1.8, hr * 0.35, hr * 0.3, hc, 0, hy + hr * 0.52, hr * 0.78);
        break;
      case 'long':
        B.hemi(hr * 1.1, hc, 0, hy + hr * 0.1, 0, 0.95);
        B.box(hr * 2.1, hr * 2.0, hr * 0.7, hc, 0, hy - hr * 0.6, -hr * 0.55);
        break;
      case 'ponytail':
        B.hemi(hr * 1.08, hc, 0, hy + hr * 0.1, 0, 0.9);
        B.sphere(hr * 0.45, hc, 0, hy + hr * 0.5, -hr * 1.05);
        B.cone(hr * 0.35, hr * 1.3, hc, 0, hy - hr * 0.3, -hr * 1.2, PI, 0, 0, 8);
        break;
      case 'bun':
        B.hemi(hr * 1.08, hc, 0, hy + hr * 0.1, 0, 0.9);
        B.sphere(hr * 0.5, hc, 0, hy + hr * 1.1, -hr * 0.2);
        break;
      case 'mullet':
        B.hemi(hr * 1.12, hc, 0, hy + hr * 0.1, 0, 1.0);
        B.box(hr * 1.6, hr * 1.4, hr * 0.6, hc, 0, hy - hr * 0.5, -hr * 0.65);
        break;
      case 'slick':
        B.hemi(hr * 1.06, hc, 0, hy + hr * 0.15, 0, 0.75);
        break;
      case 'side':
        for (const s of [-1, 1]) B.sphere(hr * 0.38, hc, s * hr * 0.92, hy + hr * 0.1, -hr * 0.1, 0.7, 1, 1);
        break;
      default:
        break;
    }
    if (o.scarf) {
      B.torus(w * 0.62, w * 0.3, o.scarf, 0, legH + tH + hr * 0.05, 0, PI / 2, 0, 0);
      B.torus(w * 0.6, w * 0.22, 0x5d5d66, 0, legH + tH - hr * 0.18, 0, PI / 2, 0, 0);
      B.box(w * 0.45, tH * 0.7, w * 0.25, o.scarf, w * 0.35, legH + tH * 0.6, w * 0.95);
    }
    const ay = legH + tH * 0.78;
    const armC = o.sleeve || o.top;
    B.capsule(w * 0.3, h * 0.2, armC, -w * 1.32, ay - h * 0.09, 0, 0, 0, -0.18);
    B.sphere(w * 0.32, o.gloves || skin, -w * 1.45, ay - h * 0.22, 0);
    B.capsule(w * 0.3, h * 0.17, armC, w * 1.25, ay, w * 0.55, PI / 2, 0, 0);
    const hand = { x: w * 1.25, y: ay, z: w * 0.55 + h * 0.14 };
    B.sphere(w * 0.32, o.gloves || skin, hand.x, hand.y, hand.z);
    return { hand, top: hy + hr, hy, hr, w, legH, tH };
  }

  // a gun held forward in the right hand
  function gun(B, a, len, r, col, tip) {
    B.cyl(r, len, col, a.x, a.y + r * 0.3, a.z + len / 2 - r, PI / 2, 0, 0);
    if (tip != null) B.sphere(r * 1.3, tip, a.x, a.y + r * 0.3, a.z + len - r * 0.4);
    B.box(r * 0.9, r * 2.2, r * 1.3, C.black, a.x, a.y - r * 1.2, a.z + r * 0.2);
  }

  function crown(B, x, y, z, r, c = C.gold) {
    B.cyl(r, r * 0.55, c, x, y + r * 0.27, z, 0, 0, 0, r * 1.12);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2;
      B.cone(r * 0.22, r * 0.6, c, x + Math.sin(a) * r * 0.95, y + r * 0.8, z + Math.cos(a) * r * 0.95, 0, 0, 0, 5);
      B.sphere(r * 0.12, C.red, x + Math.sin(a) * r * 1.08, y + r * 0.3, z + Math.cos(a) * r * 1.08);
    }
  }

  // ------------------------------------------------------------ mutants
  const MUT = {
    pip: { eyes: 1 }, grumble: {}, chomper: { teethBig: true }, dasher: { shoes: 0xe53935 }, zoomer: { eyes: 1, skates: true },
    rascal: { cap: 0xff7043 }, jailbird: { stripes: true }, hulk: { fat: 0.36, arm: 1.7 }, brute: { barrel: true },
    tincan: { armor: true }, glider: { wings: true }, jetpack: { jetpack: true }, mole: { helmet: 0xffc107, skin: 0x8e5a8f },
    shield: { shieldDisc: true }, rubber: { skin: 0x3b3f4a, cloth: 0x263238 }, magma: { skin: 0xff6d00, cloth: 0x5d1a00 },
    healer: { cloth: 0xf5f5f5, cross: true }, rage: { skin: 0xd32f2f },
    mega: { fat: 0.38, spikes: true, arm: 1.6 }, titan: { fat: 0.4, armor: true, arm: 1.8 }, phantom: { skin: 0xd8c8f0, cloth: 0x9fa8da, eyes: 1 },
    macho: { fat: 0.42, cloth: 0xc62828, mustache: true, arm: 2 },
  };

  function mutantGeo(type, r) {
    const B = new Builder();
    const sp = MUT[type] || {};
    const h = r * 2.9;
    if (type === 'zeppelin') return zeppelin(B, r);
    if (type === 'mecha') return mecha(B, r);
    if (type === 'goo') return goo(B, r);
    if (HUMANS[type]) {
      HUMANS[type](B, h);
      return B.build();
    }
    const m = minion(B, {
      h, fat: sp.fat, skin: sp.skin || C.purple, cloth: sp.cloth, eyes: sp.eyes || 2, hair: 'wild', mouth: 'teeth',
      iris: 0xe53935, goggle: 0x9e9e9e, shoes: sp.shoes, arm: sp.arm, armOut: false,
    });
    const R = m.R;
    if (sp.teethBig) for (let i = 0; i < 3; i++) B.cone(R * 0.1, R * 0.35, C.white, -R * 0.2 + i * R * 0.2, m.ey - R * 1.05, R * 1.0, PI, 0, 0, 5);
    if (sp.skates) for (const s of [-1, 1]) for (const z of [-1, 1]) B.sphere(R * 0.12, C.red, s * R * 0.42, R * 0.05, z * R * 0.25);
    if (sp.cap) {
      B.hemi(R * 1.05, sp.cap, 0, m.top - R * 0.75, 0, 0.6);
      B.box(R * 1.2, R * 0.08, R * 0.8, sp.cap, 0, m.top - R * 0.72, R * 0.85);
    }
    if (sp.stripes) for (let i = 0; i < 3; i++) B.cyl(R * 1.04, m.len * 0.08, C.white, 0, m.by + m.oh + m.len * (0.12 + i * 0.16), 0);
    if (sp.barrel) {
      B.cyl(R * 1.25, h * 0.6, 0x8d5a2b, 0, h * 0.3, 0, 0, 0, 0, R * 1.15);
      for (const y of [0.08, 0.3, 0.52]) B.cyl(R * 1.28, h * 0.04, 0x4e342e, 0, h * y, 0);
    }
    if (sp.armor) {
      B.hemi(R * 1.12, C.steel, 0, m.top - R * 0.9, 0, 0.75);
      B.box(R * 1.3, R * 0.9, R * 0.3, C.steel, 0, m.by + m.oh + R * 0.3, R * 0.98);
      for (const s of [-1, 1]) B.sphere(R * 0.45, C.steel, s * R * 1.0, m.ay + R * 0.25, 0, 1, 0.7, 1);
    }
    if (sp.wings) {
      for (const s of [-1, 1]) {
        B.box(R * 2.4, R * 0.08, R * 1.1, 0x4a148c, s * R * 1.9, m.ay + R * 0.4, -R * 0.2, 0, 0, s * 0.35);
        B.box(R * 0.12, R * 0.12, R * 1.2, C.black, s * R * 3.0, m.ay + R * 0.75, -R * 0.2, 0, 0, s * 0.35);
      }
    }
    if (sp.jetpack) {
      B.box(R * 1.2, R * 1.3, R * 0.6, C.steel, 0, m.ay, -R * 1.15);
      for (const s of [-1, 1]) {
        B.cyl(R * 0.28, R * 1.3, 0x607d8b, s * R * 0.45, m.ay - R * 0.2, -R * 1.45);
        B.cone(R * 0.25, R * 0.8, 0xff9100, s * R * 0.45, m.ay - R * 1.2, -R * 1.45, PI, 0, 0, 6);
      }
    }
    if (sp.helmet) {
      B.hemi(R * 1.1, sp.helmet, 0, m.top - R * 0.85, 0, 0.7);
      B.cyl(R * 0.2, R * 0.2, 0xfff59d, 0, m.top - R * 0.4, R * 0.95, PI / 2, 0, 0);
    }
    if (sp.shieldDisc) {
      B.cyl(R * 1.0, R * 0.15, 0x4fc3f7, R * 1.25, m.ay, R * 0.6, PI / 2, 0, 0);
      B.cyl(R * 0.4, R * 0.2, C.white, R * 1.25, m.ay, R * 0.7, PI / 2, 0, 0);
    }
    if (sp.cross) {
      B.box(R * 0.5, R * 0.16, R * 0.06, C.red, 0, m.by + m.oh + R * 0.3, R * 1.06);
      B.box(R * 0.16, R * 0.5, R * 0.06, C.red, 0, m.by + m.oh + R * 0.3, R * 1.06);
    }
    if (sp.spikes) for (let i = 0; i < 5; i++) B.cone(R * 0.16, R * 0.7, 0x4a148c, 0, m.by + R * 0.4 + i * m.len * 0.22, -R * 0.95, -1.2, 0, 0, 5);
    if (sp.mustache) B.box(R * 0.9, R * 0.16, R * 0.18, C.black, 0, m.ey - R * 0.55, R * 0.97);
    return B.build();
  }

  function zeppelin(B, r) {
    const L = r * 2.8, R = r * 0.8, y = r * 1.2;
    B.sphere(R, 0x7e57c2, 0, y, 0, 1, 0.9, L / R / 2);
    for (let i = -1; i <= 1; i++) B.cyl(R * 1.01, R * 0.06, 0x512da8, 0, y, i * L * 0.18, PI / 2, 0, 0);
    for (const a of [0, PI / 2, PI, PI * 1.5]) B.box(R * 0.08, R * 0.75, R * 0.9, 0x4527a0, Math.sin(a) * R * 0.45, y + Math.cos(a) * R * 0.45, -L * 0.42, 0, 0, a);
    B.box(R * 0.55, R * 0.4, L * 0.35, 0x37474f, 0, y - R * 0.95, 0);
    for (let i = 0; i < 3; i++) B.sphere(R * 0.09, 0xffeb3b, R * 0.28, y - R * 0.95, -L * 0.1 + i * L * 0.1);
    B.cone(R * 0.2, R * 0.35, C.steel, 0, y, -L * 0.52, -PI / 2, 0, 0, 8);
    // a big mutant face painted on the nose
    B.sphere(R * 0.22, C.eye, -R * 0.3, y + R * 0.2, L * 0.47);
    B.sphere(R * 0.22, C.eye, R * 0.3, y + R * 0.2, L * 0.47);
    B.box(R * 0.6, R * 0.15, R * 0.1, 0x3a0d0d, 0, y - R * 0.2, L * 0.49);
    return B.build();
  }

  function mecha(B, r) {
    const s = r / 50;
    for (const x of [-1, 1]) {
      B.box(18 * s, 50 * s, 22 * s, C.steel, x * 22 * s, 25 * s, 0);
      B.box(24 * s, 10 * s, 34 * s, 0x546e7a, x * 22 * s, 5 * s, 4 * s);
    }
    B.box(70 * s, 46 * s, 50 * s, 0x78909c, 0, 72 * s, 0);
    B.hemi(22 * s, 0x80deea, 0, 95 * s, 8 * s, 1);
    B.sphere(13 * s, C.purple, 0, 98 * s, 8 * s);
    B.sphere(4 * s, C.eye, 0, 102 * s, 20 * s);
    for (const x of [-1, 1]) {
      B.box(16 * s, 16 * s, 16 * s, 0x546e7a, x * 44 * s, 82 * s, 0);
      B.cyl(7 * s, 46 * s, 0x37474f, x * 46 * s, 74 * s, 22 * s, PI / 2, 0, 0);
      B.cyl(9 * s, 6 * s, 0xff5252, x * 46 * s, 74 * s, 46 * s, PI / 2, 0, 0);
    }
    B.cyl(2 * s, 24 * s, C.black, 20 * s, 104 * s, -10 * s);
    B.sphere(4 * s, C.red, 20 * s, 117 * s, -10 * s);
    return B.build();
  }

  function goo(B, r) {
    const g = 0x76c043;
    B.sphere(r * 1.1, g, 0, r * 0.9, 0, 1, 0.85, 1);
    B.sphere(r * 0.75, 0x8bd45c, -r * 0.5, r * 1.5, 0.1 * r);
    B.sphere(r * 0.7, 0x5fa832, r * 0.55, r * 1.35, -0.1 * r);
    B.sphere(r * 0.55, 0x9ae06b, 0, r * 2.0, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      B.sphere(r * 0.3, 0x5fa832, Math.sin(a) * r * 1.05, r * 0.2, Math.cos(a) * r * 1.05, 1, 0.6, 1);
    }
    for (const s of [-1, 1]) {
      B.sphere(r * 0.25, C.eye, s * r * 0.35, r * 1.75, r * 0.5);
      B.sphere(r * 0.12, C.red, s * r * 0.35, r * 1.75, r * 0.7);
    }
    B.box(r * 0.8, r * 0.2, r * 0.1, 0x1b5e20, 0, r * 1.35, r * 0.88);
    return B.build();
  }

  // villains (the Boss Battle mutants)
  const HUMANS = {
    vector: (B, h) => {
      const m = human(B, { h, top: 0xff8a3a, bottom: 0xff8a3a, skin: 0xc9b3e6, hair: 'bowl', glasses: C.black, w: 0.13 });
      gun(B, m.hand, h * 0.3, h * 0.04, 0x7b1fa2, 0xce93d8);
    },
    bratt: (B, h) => {
      const m = human(B, { h, top: 0x7e57c2, bottom: 0x4527a0, skin: 0xc9b3e6, hair: 'mullet', hairC: 0x6d4c41, pads: 0xec407a, w: 0.15 });
      B.box(h * 0.08, h * 0.32, h * 0.04, 0xec407a, m.hand.x, m.hand.y, m.hand.z, 0.4, 0, 0.9);
    },
    scarlet: (B, h) => {
      const m = human(B, { h, top: 0xd32f2f, bottom: 0xd32f2f, dress: true, skin: 0xd1b3e8, hair: 'bun', hairC: 0x2b1b17, w: 0.12 });
      for (const s of [-1, 1]) {
        B.cyl(h * 0.035, h * 0.12, C.steel, s * h * 0.07, h * 0.14, -h * 0.05);
        B.cone(h * 0.035, h * 0.12, 0xff9100, s * h * 0.07, h * 0.03, -h * 0.05, PI, 0, 0, 6);
      }
      B.sphere(h * 0.05, 0xffeb3b, m.hand.x, m.hand.y, m.hand.z);
    },
    elmacho: (B, h) => {
      human(B, { h, top: 0xd32f2f, bottom: 0x283593, skin: 0xb88fd8, hair: 'slick', mustache: true, w: 0.2, belly: true, chest: 1.3 });
    },
    maxime: (B, h) => {
      const m = human(B, { h, top: 0x37474f, bottom: 0x263238, skin: 0xc9b3e6, hair: 'slick', mustache: true, w: 0.12 });
      gun(B, m.hand, h * 0.28, h * 0.035, 0x5d4037, 0x76ff03);
    },
  };

  // ------------------------------------------------------------ heroes
  const HEROES = {
    gru: (B) => {
      const m = human(B, { h: 76, top: 0x2b2b33, bottom: 0x2b2b33, coat: true, hair: 'none', nose: 'long', scarf: 0x8a8a94, w: 0.15, legs: 0.36, chest: 1.25 });
      gun(B, m.hand, 22, 3.2, 0x90caf9, 0x4fc3f7);
      return m;
    },
    lucy: (B) => {
      const m = human(B, { h: 66, top: 0x26a6b5, bottom: 0x1e6f7a, coat: true, hair: 'long', hairC: 0xe8642c, w: 0.13 });
      gun(B, m.hand, 12, 2.2, 0xec407a, 0xff80ab);
      return m;
    },
    nefario: (B) => {
      const m = human(B, { h: 62, top: 0xeceff1, bottom: 0x546e7a, coat: true, hair: 'side', hairC: 0xbdbdbd, goggles: 0x5d4037, w: 0.15 });
      gun(B, m.hand, 18, 3.4, 0x689f38, 0x9be15d);
      return m;
    },
    kevin: (B) => {
      const m = minion(B, { h: 58, eyes: 2, hair: 'sprout', fat: 0.25 });
      gun(B, m.hand, 18, 3, 0xffb300, 0xffe082);
      return { hand: m.hand, top: m.top };
    },
    vector: (B) => {
      const m = human(B, { h: 66, top: 0xff8a3a, bottom: 0xff8a3a, hair: 'bowl', glasses: C.black, w: 0.13 });
      gun(B, m.hand, 22, 3.4, 0x7b1fa2, 0xce93d8);
      return m;
    },
    dru: (B) => {
      const m = human(B, { h: 74, top: 0xf5f5f5, bottom: 0xf5f5f5, coat: true, hair: 'long', hairC: 0xf6d36b, nose: 'long', w: 0.15 });
      gun(B, m.hand, 18, 3, C.gold, 0xfff176);
      return m;
    },
    agnes: (B) => {
      const m = human(B, { h: 48, top: 0xff9ce6, bottom: 0x3a6fb7, hair: 'ponytail', hairC: 0x2b1b17, w: 0.14, head: 0.15 });
      B.cyl(1.2, 16, 0xfff59d, m.hand.x, m.hand.y + 5, m.hand.z + 4, 0.6, 0, 0);
      B.sphere(4, 0xff80ab, m.hand.x, m.hand.y + 11, m.hand.z + 9);
      return m;
    },
    elmacho: (B) => {
      const m = human(B, { h: 86, top: 0xd32f2f, bottom: 0x283593, hair: 'slick', mustache: true, w: 0.2, belly: true, chest: 1.35 });
      B.sphere(7, C.skin, m.hand.x, m.hand.y, m.hand.z + 2);
      return m;
    },
  };

  // ------------------------------------------------------------ towers
  const TOWER_H = 40;
  function platform(B, lvl, mode, r = 17) {
    const c = mode === 'u' ? C.gold : mode === 'f' ? 0xffd54f : lvl >= 4 ? 0xffc93c : lvl >= 3 ? 0x90a4ae : 0x8d6e63;
    B.cyl(r, 3, c, 0, 1.5, 0, 0, 0, 0, r * 0.92, 16);
    if (lvl >= 4 || mode !== 'n') B.torus(r * 0.96, 0.9, 0xfff59d, 0, 3, 0, PI / 2, 0, 0);
  }
  // lift a minion onto its platform
  function lifted(B, fn) {
    const start = B.parts.length;
    const m = fn();
    for (let i = start; i < B.parts.length; i++) B.parts[i].m.elements[13] += 3;
    return m;
  }

  const TOWERS = {
    banana: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'sprout' }));
      B.torus(7, 2.3, 0xffe135, m.hand.x, m.hand.y + 6, m.hand.z, 0, PI / 2, 0.6, PI * 0.8);
      if (lvl >= 3) B.torus(9, 2.8, 0xffc107, -m.R * 1.2, m.ay + 4, -2, 0, PI / 2, 0, PI * 0.8);
    },
    fart: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 1, hair: 'sprout' }));
      gun(B, { x: m.hand.x, y: m.hand.y + 3, z: m.hand.z }, 16, 3, 0x689f38);
      B.cone(6, 7, 0x9be15d, m.hand.x, m.hand.y + 4, m.hand.z + 16, -PI / 2, 0, 0, 12);
      if (lvl >= 3) B.sphere(7, 0x76d13a, 0, m.ay, -m.R * 1.2);
    },
    rocket: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'sprout', armOut: false }));
      const y = m.ey + 3;
      B.cyl(4.8, 30, 0x556b2f, m.R * 1.05, y, 0, PI / 2, 0, 0);
      B.cone(4.2, 8, C.red, m.R * 1.05, y, 18, PI / 2, 0, 0, 10);
      B.torus(5, 1, C.black, m.R * 1.05, y, -14, 0, 0, 0);
      if (lvl >= 3) B.cyl(4.2, 26, 0x33691e, -m.R * 1.05, y, 0, PI / 2, 0, 0);
    },
    freeze: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'sprout' }));
      gun(B, m.hand, 16, 3.2, 0x90caf9, 0x4fc3f7);
      for (let i = 0; i < (lvl >= 3 ? 5 : 3); i++) B.cone(1.6, 7, 0xe1f5fe, m.hand.x + Math.cos(i * 2) * 3, m.hand.y + 4, m.hand.z + 14, 0.5 * Math.sin(i), 0, 0.5 * Math.cos(i), 5);
    },
    jelly: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'sprout' }));
      gun(B, m.hand, 15, 3.4, 0xec407a, 0xf48fb1);
      B.sphere(lvl >= 3 ? 9 : 7, 0xf48fb1, 0, m.ay + 3, -m.R * 1.25);
    },
    sniper: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 1, hair: 'none' }));
      B.hemi(m.R * 1.1, 0x556b2f, 0, m.top - m.R * 0.85, 0, 0.75);
      gun(B, m.hand, 34, 1.8, 0x37474f);
      B.cyl(1.6, 9, C.black, m.hand.x, m.hand.y + 4, m.hand.z + 8, PI / 2, 0, 0);
      if (lvl >= 3) B.box(10, 2, 10, 0x8d6e63, 0, 4, 0);
    },
    tesla: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'none' }));
      B.cyl(3, 12, 0xb87333, 0, m.top + 5, 0);
      for (let i = 0; i < 3; i++) B.torus(4.5 - i, 1, 0xd08b4a, 0, m.top + 2 + i * 4, 0, PI / 2, 0, 0);
      B.sphere(lvl >= 3 ? 5.5 : 4.5, 0x80deea, 0, m.top + 13, 0);
      gun(B, m.hand, 12, 2.4, 0x607d8b, 0x80deea);
    },
    pilot: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'none', armOut: false }));
      B.hemi(m.R * 1.08, 0x795548, 0, m.top - m.R * 0.8, 0, 0.7);
      for (const s of [-1, 1]) B.torus(3, 1.2, 0x5d4037, s * 4, m.top - 3, m.R * 0.6, 0.6, 0, 0);
      B.box(30, 1.5, 6, 0xb0bec5, 0, 2.5, -20);
      B.capsule(3, 14, 0xffd83a, 0, 5, -20, PI / 2, 0, 0);
      B.box(26, 1.2, 5, C.red, 0, 6, -19);
      if (lvl >= 3) B.box(10, 1, 3, C.red, 0, 7, -28);
    },
    rockstar: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'wild', goggle: C.black }));
      B.box(12, 15, 3.5, lvl >= 3 ? C.black : C.red, m.hand.x - 6, m.hand.y - 3, m.hand.z - 2, 0, 0, 0.9);
      B.box(2.5, 22, 2, C.darkwood, m.hand.x + 4, m.hand.y + 6, m.hand.z - 2, 0, 0, 0.9);
    },
    nails: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'sprout' }));
      B.cyl(1.4, 16, C.wood, m.hand.x, m.hand.y + 6, m.hand.z);
      B.box(9, 5, 5, C.steel, m.hand.x, m.hand.y + 14, m.hand.z);
      B.box(8, 8, 5, 0x8d6e63, -m.R * 0.9, m.by, m.R * 0.5);
      if (lvl >= 3) for (let i = 0; i < 4; i++) B.cone(1, 6, C.steel, -12 + i * 6, 6, 14, 0, 0, 0, 4);
    },
    sub: (B, lvl) => {
      const y = 7;
      B.capsule(10, 26, lvl >= 3 ? 0x455a64 : C.yellow, 0, y, 0, PI / 2, 0, 0);
      B.box(10, 10, 14, lvl >= 3 ? 0x37474f : 0xffc107, 0, y + 11, -2);
      B.cyl(1.2, 12, C.steel, 2, y + 20, 2);
      B.cyl(1.2, 4, C.steel, 2, y + 26, 4, PI / 2, 0, 0);
      for (let i = 0; i < 3; i++) B.sphere(2.4, 0x80deea, 9.5, y + 2, -8 + i * 8, 0.5, 1, 1);
      B.cone(4, 6, C.steel, 0, y, -24, -PI / 2, 0, 0, 6);
      B.sphere(5, C.yellow, 0, y + 19, 6, 1, 1, 1);
      B.torus(2.4, 0.8, C.metal, 0, y + 20, 10);
    },
    farm: (B, lvl) => {
      platform(B, lvl, 'n', 22);
      B.box(30, 20, 24, lvl >= 3 ? 0xffc107 : 0xc0392b, -6, 13, -4);
      B.cone(23, 14, 0x6d4c41, -6, 30, -4, 0, PI / 4, 0, 4);
      B.box(9, 12, 1, C.white, -6, 9, 8.5);
      B.cyl(2.2, 24, C.wood, 15, 15, 8);
      for (let i = 0; i < 5; i++) B.cone(3, 16, C.leaf, 15 + Math.cos(i * 1.3) * 6, 26, 8 + Math.sin(i * 1.3) * 6, Math.sin(i * 1.3) * 1.2, 0, -Math.cos(i * 1.3) * 1.2, 4);
      for (let i = 0; i < 3; i++) B.torus(3, 1.2, 0xffe135, 17, 20 - i * 2.5, 10 + i, 0, PI / 2, 0, PI * 0.8);
    },
    lab: (B, lvl) => {
      platform(B, lvl, 'n', 22);
      B.box(30, 22, 28, 0xeceff1, 0, 14, 0);
      B.hemi(12, lvl >= 3 ? 0xe040fb : 0x4fc3f7, 0, 25, 0, 0.8);
      B.cyl(0.8, 16, C.steel, 9, 31, -8);
      B.sphere(2, C.red, 9, 40, -8);
      B.box(8, 12, 1, 0x546e7a, 0, 9, 14.2);
      for (const s of [-1, 1]) B.box(6, 5, 1, 0x80deea, s * 9, 17, 14.2);
    },
    super: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H + 2, eyes: 2, hair: 'sprout', band: lvl >= 3 ? 0x6a1b9a : C.black }));
      B.box(m.R * 2, TOWER_H * 0.6, 1.5, C.red, 0, m.by + m.len * 0.35 + 3, -m.R * 1.05, -0.12, 0, 0);
      B.sphere(3, C.gold, 0, m.by + m.oh + m.R * 0.3 + 3, m.R * 1.06, 1, 1, 0.4);
      gun(B, { x: m.hand.x, y: m.hand.y + 3, z: m.hand.z }, 8, 2.5, C.white, 0xfff176);
    },
    ninja: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 1, hair: 'none', cloth: 0x212121, band: C.red }));
      B.box(m.R * 1.6, m.R * 0.5, m.R * 0.3, 0x212121, 0, m.ey - m.R * 0.85 + 3, m.R * 0.9);
      B.box(1.5, 28, 1.5, 0xcfd8dc, 3, m.by + m.len * 0.6 + 3, -m.R * 1.05, 0, 0, 0.5);
      B.box(4, 1, 4, lvl >= 3 ? C.gold : C.steel, m.hand.x, m.hand.y + 3, m.hand.z, 0, 0.785, 0);
    },
    catapult: (B, lvl) => {
      platform(B, lvl, 'n', 22);
      for (const s of [-1, 1]) B.box(3, 18, 26, C.wood, s * 9, 12, 0);
      B.cyl(1.5, 20, C.darkwood, 0, 16, 2, 0, 0, PI / 2);
      B.box(3, 3, 30, C.darkwood, 0, 22, -6, -0.6, 0, 0);
      B.hemi(6, C.darkwood, 0, 32, -17, 0.7, true);
      B.rock(5, lvl >= 3 ? 0xff7043 : C.stone, 0, 33, -17, 1, 1, 1);
      lifted(B, () => {
        const start = B.parts.length;
        const m = minion(B, { h: 30, eyes: 1, hair: 'sprout', armOut: false });
        for (let i = start; i < B.parts.length; i++) B.parts[i].m.elements[12] += 20;
        return m;
      });
    },
    potion: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'sprout', cloth: 0x4e342e }));
      B.sphere(5, lvl >= 3 ? C.gold : 0x76ff03, m.hand.x, m.hand.y + 5, m.hand.z);
      B.cyl(1.8, 5, 0xe0f2f1, m.hand.x, m.hand.y + 11, m.hand.z);
      B.cyl(1.9, 2, C.wood, m.hand.x, m.hand.y + 14, m.hand.z);
      for (let i = 0; i < 3; i++) B.sphere(2.2, [0xff4081, 0x40c4ff, 0xffeb3b][i], -m.R * 0.6 + i * m.R * 0.6, m.by + m.oh * 0.6 + 3, m.R * 1.08);
    },
    fireman: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'none' }));
      B.hemi(m.R * 1.08, C.red, 0, m.top - m.R * 0.85, 0, 0.75);
      B.cyl(m.R * 1.4, 1.2, C.red, 0, m.top - m.R * 0.85, -1);
      B.box(4, 5, 1, C.gold, 0, m.top - 3, m.R * 0.95);
      gun(B, m.hand, 16, 2.4, C.steel, 0x4fc3f7);
      B.cyl(4.5, 16, lvl >= 3 ? 0x1565c0 : C.red, 0, m.ay + 4, -m.R * 1.2);
    },
    vampire: (B, lvl) => {
      const m = lifted(B, () => minion(B, { h: TOWER_H, eyes: 2, hair: 'slick', cloth: 0x212121, skin: 0xf3e5ab }));
      B.box(m.R * 2.3, TOWER_H * 0.72, 1.2, 0x1a1a1a, 0, m.by + m.len * 0.42 + 3, -m.R * 1.06, -0.1, 0, 0);
      B.box(m.R * 2.1, TOWER_H * 0.66, 1.2, lvl >= 3 ? 0x6a1b9a : 0xb71c1c, 0, m.by + m.len * 0.42 + 3, -m.R * 0.98, -0.1, 0, 0);
      for (const s of [-1, 1]) B.box(m.R * 0.7, m.R * 0.9, 1, 0x1a1a1a, s * m.R * 0.75, m.ey + 1, -m.R * 0.6, 0.3, s * 0.6, 0);
    },
    omega: (B) => {
      for (const x of [-1, 1]) {
        B.box(10, 26, 12, C.steel, x * 12, 13, 0);
        B.box(14, 6, 18, 0x546e7a, x * 12, 3, 3);
      }
      B.box(40, 26, 28, C.white, 0, 38, 0);
      B.box(30, 6, 1, 0x40c4ff, 0, 44, 14.5);
      B.sphere(8, C.gold, 0, 38, 14.2, 1, 1, 0.4);
      for (const x of [-1, 1]) {
        B.box(10, 10, 10, 0x90a4ae, x * 25, 46, 0);
        B.cyl(4, 26, 0x37474f, x * 27, 40, 13, PI / 2, 0, 0);
      }
      B.box(14, 10, 12, 0xeceff1, 0, 56, 0);
      B.box(12, 3, 1, 0xff1744, 0, 57, 6.2);
    },
  };

  function towerGeo(type, lvl, mode) {
    const key = 't|' + type + '|' + lvl + '|' + mode;
    return cached(key, () => {
      const B = new Builder();
      const fn = TOWERS[type] || TOWERS.banana;
      if (!['sub', 'farm', 'lab', 'catapult', 'omega'].includes(type)) platform(B, lvl, mode);
      fn(B, lvl);
      if (mode !== 'n' && type !== 'omega') {
        const top = B.build().userData.h;
        crown(B, 0, top + 1, 0, mode === 'u' ? 7 : 5);
      }
      return B.build();
    });
  }

  function heroGeo(id) {
    return cached('h|' + id, () => {
      const B = new Builder();
      (HEROES[id] || HEROES.gru)(B);
      return B.build();
    });
  }

  function enemyGeo(type, r) {
    return cached('e|' + type, () => mutantGeo(type, r));
  }

  // ------------------------------------------------------------ scenery
  // Built at radius 30 and scaled by the decor's own radius.
  const DECOR = {
    tree: (B) => {
      B.cyl(4.5, 30, C.darkwood, 0, 15, 0, 0, 0, 0, 3.5);
      B.sphere(20, C.leaf, 0, 40, 0);
      B.sphere(15, C.leaf2, -11, 34, 6);
      B.sphere(14, 0x388e3c, 10, 36, -6);
      B.sphere(11, C.leaf2, 2, 52, 2);
    },
    pine: (B) => {
      B.cyl(3.5, 14, C.darkwood, 0, 7, 0);
      for (let i = 0; i < 3; i++) B.cone(20 - i * 5, 22, 0x2e7d32, 0, 22 + i * 13, 0, 0, 0, 0, 9);
      B.cone(6, 6, C.white, 0, 58, 0, 0, 0, 0, 9);
    },
    palm: (B) => {
      for (let i = 0; i < 6; i++) B.cyl(3.4 - i * 0.25, 9, i % 2 ? 0x8d6e63 : 0xa1887f, i * 1.6, 4.5 + i * 8.6, 0, 0, 0, -0.12);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * PI * 2;
        B.box(5, 1.2, 26, i % 2 ? 0x43a047 : 0x2e7d32, 10 + Math.sin(a) * 11, 50, Math.cos(a) * 11, 0.45 * Math.cos(a) + 0.2, a, 0);
      }
      for (let i = 0; i < 3; i++) B.sphere(2.6, 0x6d4c41, 10 + Math.cos(i * 2) * 3, 46, Math.sin(i * 2) * 3);
    },
    bananatree: (B) => {
      B.cyl(3.6, 34, 0x9e7e5a, 0, 17, 0, 0, 0, 0, 2.8);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * PI * 2;
        B.box(8, 1, 22, i % 2 ? 0x66bb6a : 0x43a047, Math.sin(a) * 9, 36, Math.cos(a) * 9, 0.5 * Math.cos(a) + 0.15, a, 0);
      }
      for (let i = 0; i < 4; i++) B.torus(3, 1.3, 0xffe135, 3, 29 - i * 2.2, 2 + i * 0.6, 0, PI / 2, 0.3, PI * 0.8);
    },
    deadtree: (B) => {
      B.cyl(4, 34, 0x5d4037, 0, 17, 0, 0, 0, 0, 2.5);
      B.cyl(1.8, 16, 0x5d4037, 6, 30, 0, 0, 0, -0.9);
      B.cyl(1.6, 14, 0x5d4037, -5, 26, 2, 0.3, 0, 0.9);
      B.cyl(1.2, 10, 0x5d4037, 1, 38, -3, -0.6, 0, 0.2);
    },
    bush: (B) => {
      B.sphere(13, C.leaf, 0, 8, 0, 1, 0.8, 1);
      B.sphere(10, C.leaf2, -9, 6, 4, 1, 0.8, 1);
      B.sphere(9, 0x388e3c, 9, 6, -3, 1, 0.8, 1);
    },
    cactus: (B) => {
      B.capsule(5, 30, 0x43a047, 0, 20, 0);
      B.capsule(3, 8, 0x43a047, 8, 22, 0, 0, 0, 0);
      B.capsule(3, 5, 0x43a047, 6, 16, 0, 0, 0, PI / 2);
      B.capsule(3, 7, 0x43a047, -8, 26, 0);
      B.capsule(3, 5, 0x43a047, -6, 20, 0, 0, 0, PI / 2);
    },
    rock: (B) => B.rock(12, 0x9e9e9e, 0, 4, 0, 1, 0.7, 0.9),
    bigrock: (B) => {
      B.rock(22, 0x8d6e63, 0, 8, 0, 1, 0.75, 0.9);
      B.rock(12, 0x795548, 14, 4, 8);
    },
    moonrock: (B) => B.rock(12, 0xb0b0b8, 0, 4, 0),
    beachrock: (B) => B.rock(12, 0xbcaaa4, 0, 3, 0),
    desertrock: (B) => B.rock(13, 0xd7a86e, 0, 4, 0),
    snowrock: (B) => {
      B.rock(12, 0x90a4ae, 0, 4, 0);
      B.hemi(9, C.white, 0, 8, 0, 0.5);
    },
    seastone: (B) => B.rock(12, 0x607d8b, 0, 4, 0),
    icecrystal: (B) => {
      for (let i = 0; i < 5; i++) B.cone(4 + (i % 2) * 2, 18 + i * 3, 0xb3e5fc, Math.cos(i * 1.4) * 6, 9 + i, Math.sin(i * 1.4) * 6, Math.sin(i) * 0.3, 0, Math.cos(i) * 0.3, 6);
    },
    house: (B) => {
      B.box(150, 60, 90, 0xffe0b2, 0, 30, 0);
      B.cone(100, 46, 0xb5523b, 0, 83, 0, 0, PI / 4, 0, 4);
      B.box(24, 38, 2, 0x6d4c41, 0, 19, 46);
      for (const x of [-48, 48]) {
        B.box(26, 22, 2, 0x81d4fa, x, 36, 46);
        B.box(28, 3, 3, C.white, x, 24, 46);
      }
      B.box(14, 30, 14, 0x8d6e63, 40, 98, -10);
    },
    doghouse: (B) => {
      B.box(40, 28, 40, 0xc0392b, 0, 14, 0);
      B.cone(32, 20, 0x6d4c41, 0, 38, 0, 0, PI / 4, 0, 4);
      B.box(16, 18, 1, 0x1a1a1a, 0, 9, 20.2);
    },
    building: (B) => {
      B.box(56, 110, 56, 0x78909c, 0, 55, 0);
      for (let y = 0; y < 5; y++) for (let x = -1; x <= 1; x++) B.box(10, 12, 1, 0xfff59d, x * 16, 20 + y * 20, 28.3);
      B.box(60, 4, 60, 0x546e7a, 0, 112, 0);
    },
    pyramid: (B) => B.cone(42, 60, 0xe0c27a, 0, 30, 0, 0, PI / 4, 0, 4),
    crate: (B) => {
      B.box(30, 30, 30, C.wood, 0, 15, 0);
      for (const y of [1, 29]) B.box(32, 3, 32, C.darkwood, 0, y, 0);
    },
    labcrate: (B) => {
      B.box(28, 24, 28, 0x546e7a, 0, 12, 0);
      B.box(30, 3, 30, 0xffc107, 0, 22, 0);
    },
    bananacrates: (B) => {
      B.box(28, 20, 28, C.wood, -10, 10, 0);
      B.box(26, 18, 26, C.wood, 14, 9, 6);
      B.box(24, 18, 24, C.wood, 0, 29, 0);
      for (let i = 0; i < 4; i++) B.torus(4, 1.6, 0xffe135, -6 + i * 4, 40, 0, 0, PI / 2, 0.3, PI * 0.8);
    },
    pxbarrel: (B) => {
      B.cyl(12, 30, 0x7b1fa2, 0, 15, 0);
      for (const y of [4, 15, 26]) B.cyl(12.6, 2, 0x4a148c, 0, y, 0);
      B.sphere(5, 0xe1bee7, 0, 15, 11.5, 1, 1, 0.3);
    },
    barrel: (B) => {
      B.cyl(11, 26, 0x8d5a2b, 0, 13, 0);
      for (const y of [4, 22]) B.cyl(11.6, 2, 0x4e342e, 0, y, 0);
    },
    igloo: (B) => {
      B.hemi(30, 0xf5f9ff, 0, 0, 0);
      B.cyl(11, 22, 0xe3f2fd, 0, 8, 28, PI / 2, 0, 0);
      B.box(12, 14, 1, 0x37474f, 0, 7, 39);
    },
    snowman: (B) => {
      B.sphere(14, C.white, 0, 13, 0);
      B.sphere(10, C.white, 0, 33, 0);
      B.sphere(7, C.white, 0, 47, 0);
      B.cone(1.6, 8, 0xff7043, 0, 47, 10, PI / 2, 0, 0, 6);
      B.cyl(5, 8, C.black, 0, 57, 0);
      B.cyl(8, 1.5, C.black, 0, 53, 0);
    },
    rocket: (B) => {
      B.cyl(13, 70, 0xf5f5f5, 0, 45, 0);
      B.cone(13, 24, C.red, 0, 92, 0, 0, 0, 0, 12);
      for (const a of [0, 2.09, 4.19]) B.box(2, 22, 16, C.red, Math.sin(a) * 15, 14, Math.cos(a) * 15, 0, a, 0);
      B.cyl(6, 2, 0x4fc3f7, 0, 62, 12.5, PI / 2, 0, 0);
      B.cyl(9, 8, 0x424242, 0, 6, 0);
    },
    column: (B) => {
      B.cyl(8, 60, 0xd7ccc8, 0, 32, 0);
      B.box(22, 5, 22, 0xbcaaa4, 0, 2.5, 0);
      B.box(22, 5, 22, 0xbcaaa4, 0, 63, 0);
    },
    tank: (B) => {
      B.cyl(22, 40, 0x90a4ae, 0, 20, 0);
      B.hemi(22, 0x90a4ae, 0, 40, 0, 0.4);
      B.cyl(3, 30, 0x607d8b, 20, 15, 0, 0, 0, PI / 2);
    },
    machine: (B) => {
      B.box(40, 30, 30, 0x607d8b, 0, 15, 0);
      B.cyl(3, 30, 0xb0bec5, 15, 35, 0);
      B.cyl(6, 2, 0xffeb3b, 0, 22, 15.5, PI / 2, 0, 0);
      B.box(10, 6, 2, 0x76ff03, -10, 22, 15.5);
    },
    umbrella: (B) => {
      B.cyl(1.2, 40, C.white, 0, 20, 0);
      B.cone(28, 10, 0xff7043, 0, 42, 0, 0, 0, 0, 8);
    },
    radar: (B) => {
      B.cyl(2.5, 40, C.steel, 0, 20, 0);
      B.hemi(18, 0xeceff1, 0, 42, 4, 0.35, false);
      B.cyl(1, 12, C.steel, 0, 48, 4);
    },
    sandcastle: (B) => {
      B.box(40, 16, 30, 0xe6c07b, 0, 8, 0);
      for (const x of [-16, 16]) {
        B.cyl(8, 26, 0xe6c07b, x, 13, 0);
        B.cone(9, 10, 0xd7a86e, x, 31, 0, 0, 0, 0, 8);
      }
    },
    skullrock: (B) => {
      B.sphere(30, 0x9e9e9e, 0, 26, 0, 1, 0.9, 1);
      for (const s of [-1, 1]) B.sphere(8, 0x212121, s * 11, 30, 25);
      B.box(14, 5, 6, 0x212121, 0, 14, 27);
    },
    avldome: (B) => {
      B.hemi(30, 0x80deea, 0, 0, 0, 0.8);
      B.torus(30, 2.5, 0xb0bec5, 0, 1, 0, PI / 2, 0, 0);
    },
    goldstack: (B) => {
      for (let i = 0; i < 6; i++) B.box(14, 6, 7, C.gold, -8 + (i % 3) * 8, 3 + Math.floor(i / 3) * 6, (i % 2) * 2);
    },
    moneybag: (B) => {
      B.sphere(11, 0x689f38, 0, 10, 0);
      B.cyl(4, 6, 0x558b2f, 0, 21, 0, 0, 0, 0, 6);
    },
    lamp: (B) => {
      B.cyl(1.5, 44, 0x37474f, 0, 22, 0);
      B.sphere(4.5, 0xfff59d, 0, 46, 0);
    },
    planter: (B) => {
      B.box(26, 10, 26, 0x8d6e63, 0, 5, 0);
      B.sphere(12, C.leaf, 0, 14, 0, 1, 0.8, 1);
    },
    toolbox: (B) => {
      B.box(24, 12, 12, C.red, 0, 6, 0);
      B.torus(5, 1, C.steel, 0, 12, 0, 0, 0, 0, PI);
    },
    kelp: (B) => {
      for (let i = 0; i < 4; i++) B.cyl(1.6, 34 + i * 6, 0x2e7d32, Math.cos(i * 1.7) * 4, 17 + i * 3, Math.sin(i * 1.7) * 4, Math.sin(i) * 0.15, 0, Math.cos(i) * 0.15);
    },
    coral: (B) => {
      for (let i = 0; i < 5; i++) B.cone(3, 16 + (i % 3) * 5, i % 2 ? 0xff7043 : 0xf06292, Math.cos(i * 1.3) * 6, 8, Math.sin(i * 1.3) * 6, Math.sin(i) * 0.4, 0, Math.cos(i) * 0.4, 6);
    },
    fairlight: (B) => {
      B.cyl(1.4, 36, 0x37474f, 0, 18, 0);
      for (let i = 0; i < 4; i++) B.sphere(3, [0xff5252, 0xffeb3b, 0x40c4ff, 0x76ff03][i], Math.cos(i * 1.57) * 5, 38, Math.sin(i * 1.57) * 5);
    },
    treasure: (B) => {
      B.box(30, 16, 20, 0x8d5a2b, 0, 8, 0);
      B.box(30, 6, 20, C.gold, 0, 19, -2, -0.4, 0, 0);
    },
  };
  DECOR.moneybags = DECOR.moneybag;
  DECOR.plantpot = DECOR.planter;

  function decorGeo(type) {
    if (!DECOR[type]) return null;
    return cached('d|' + type, () => {
      const B = new Builder();
      DECOR[type](B);
      return B.build();
    });
  }

  // ------------------------------------------------------------ stations
  const STATIONS = {
    turbo: (B) => {
      B.box(30, 8, 30, 0x546e7a, 0, 4, 0);
      B.box(20, 24, 20, 0xffb300, 0, 20, 0);
      for (const s of [-1, 1]) {
        B.cyl(3, 20, 0xb87333, s * 13, 30, 0);
        for (let i = 0; i < 3; i++) B.torus(4, 1, 0xd08b4a, s * 13, 24 + i * 5, 0, PI / 2, 0, 0);
      }
      B.sphere(7, 0xfff176, 0, 40, 0);
    },
    radar: (B) => {
      B.box(24, 6, 24, 0x546e7a, 0, 3, 0);
      B.cyl(3, 34, C.steel, 0, 20, 0);
      B.hemi(18, 0xeceff1, 0, 38, 6, 0.4, false);
      B.cyl(1.2, 14, C.steel, 0, 44, 6);
      B.sphere(2.6, 0x40c4ff, 0, 52, 6);
    },
    cryo: (B) => {
      B.box(30, 6, 22, 0x546e7a, 0, 3, 0);
      for (const s of [-1, 1]) {
        B.cyl(7, 30, 0x80deea, s * 8, 21, 0);
        B.hemi(7, 0x80deea, s * 8, 36, 0, 1);
      }
      B.cyl(2, 26, C.steel, 0, 20, 8, 0, 0, PI / 2);
      for (let i = 0; i < 4; i++) B.cone(2, 9, C.white, -6 + i * 4, 44, 0, 0, 0, (i - 1.5) * 0.3, 5);
    },
    cash: (B) => {
      DECOR.bananatree(B);
      B.box(22, 8, 22, C.wood, 0, 4, 0);
      for (let i = 0; i < 6; i++) B.torus(3.5, 1.5, 0xffe135, -8 + i * 3, 10, 6, 0, PI / 2, 0.4, PI * 0.8);
    },
    armory: (B) => {
      B.box(32, 6, 20, 0x546e7a, 0, 3, 0);
      B.box(28, 30, 4, C.darkwood, 0, 21, -6);
      for (let i = 0; i < 3; i++) {
        B.cyl(1.8, 22, [0x90caf9, 0xec407a, 0x9be15d][i], -9 + i * 9, 22, -2);
        B.sphere(3, [0x4fc3f7, 0xff80ab, 0x76ff03][i], -9 + i * 9, 34, -2);
      }
      B.box(14, 8, 10, 0x37474f, 0, 10, 6);
    },
  };
  function stationGeo(id) {
    return cached('s|' + id, () => {
      const B = new Builder();
      STATIONS[id](B);
      return B.build();
    });
  }

  function crateGeo() {
    return cached('crate', () => {
      const B = new Builder();
      B.box(18, 14, 18, C.wood, 0, 7, 0);
      for (const y of [1, 13]) B.box(19, 2, 19, C.darkwood, 0, y, 0);
      B.box(19, 2, 2, C.darkwood, 0, 7, 9.3, 0, 0, 0.6);
      for (let i = 0; i < 3; i++) B.torus(3.5, 1.5, 0xffe135, -4 + i * 4, 16, 0, 0, PI / 2, 0.3, PI * 0.8);
      return B.build();
    });
  }

  let toonGrad = null;
  function material(o = {}) {
    if (!toonGrad) {
      const d = new Uint8Array([90, 170, 235, 255]);
      toonGrad = new THREE.DataTexture(d, 4, 1, THREE.RedFormat);
      toonGrad.minFilter = toonGrad.magFilter = THREE.NearestFilter;
      toonGrad.needsUpdate = true;
    }
    return new THREE.MeshToonMaterial(Object.assign({ vertexColors: true, gradientMap: toonGrad }, o));
  }

  // Cartoon outline: the model drawn again from behind, pushed out along its
  // normals in a dark colour (the 2D art has the same ink lines).
  const olCache = new Map();
  function outlineMaterial(h) {
    const th = Math.round(Math.min(2.6, Math.max(0.45, (h || 40) * 0.016)) * 20) / 20;
    let m = olCache.get(th);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: 0x1d1424, side: THREE.BackSide });
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3( position ) + normalize( normal ) * ' + th.toFixed(2) + ';');
      };
      m.customProgramCacheKey = () => 'outline' + th;
      olCache.set(th, m);
    }
    return m;
  }
  // a mesh plus its outline as a child
  function withOutline(geo, mat) {
    const m = new THREE.Mesh(geo, mat);
    const ol = new THREE.Mesh(geo, outlineMaterial(geo.userData.h));
    m.add(ol);
    m.userData.ol = ol;
    return m;
  }

  MT.V3Models = {
    Builder, C, enemyGeo, towerGeo, heroGeo, decorGeo, stationGeo, crateGeo, material, outlineMaterial, withOutline,
    hasDecor: (type) => !!DECOR[type],
    decorTypes: () => Object.keys(DECOR),
    // which kind of model a tower gets right now (geometry changes on upgrades)
    towerKey(t) {
      if (t.hero) return 'h|' + t.type;
      const lvl = Math.max(t.tiers[0], t.tiers[1], t.tiers[2]);
      const mode = t.ultimate ? 'u' : t.fused ? 'f' : 'n';
      return t.type + '|' + lvl + '|' + mode;
    },
    towerGeoFor(t) {
      if (t.hero) return heroGeo(t.type);
      if (t.omega) return towerGeo('omega', 4, 'u');
      const lvl = Math.max(t.tiers[0], t.tiers[1], t.tiers[2]);
      return towerGeo(t.type, lvl, t.ultimate ? 'u' : t.fused ? 'f' : 'n');
    },
    towerScale(t) {
      if (t.hero) return t.growth || 1;
      const sum = t.tiers[0] + t.tiers[1] + t.tiers[2];
      let k = 1 + sum * 0.03;
      if (t.omega) k = 1.9;
      else if (t.ultimate) k = 2.1;
      else if (t.fused) k = 1.4;
      return k * (t.growth || 1);
    },
  };
})();
