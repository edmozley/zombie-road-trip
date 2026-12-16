// Gradient sky dome + drifting wireframe clouds. Modes: dusk / day / night (K).
// The trick: fog fades distant geometry to the HORIZON colour, so the world
// melts into the sky instead of into black.
import * as THREE from 'three';

export const SKIES = {
  dusk: { top: 0x07123f, horizon: 0x3c64b0, glow: 0x8fb0ff, cloud: 0xe4ecff, cloudAlpha: 0.55 },
  day: { top: 0x1a5fd0, horizon: 0x8fc2ff, glow: 0xd8ecff, cloud: 0xffffff, cloudAlpha: 0.75 },
  night: { top: 0x000000, horizon: 0x000000, glow: 0x000000, cloud: 0x404060, cloudAlpha: 0.0 },
};

export class Sky {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;

    // ---- dome ----
    this.uniforms = {
      top: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      glow: { value: new THREE.Color() },
    };
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform vec3 top; uniform vec3 horizon; uniform vec3 glow;
          varying vec3 vDir;
          void main() {
            float h = max(vDir.y, 0.0);
            vec3 c = mix(horizon, top, pow(h, 0.55));
            c = mix(c, glow, exp(-h * 18.0) * 0.35);   // bright haze band at the horizon
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    dome.renderOrder = -1000;
    dome.frustumCulled = false;
    this.dome = dome;
    scene.add(dome);

    // ---- clouds: lumpy clusters of low-poly blobs, one draw call ----
    const pos = [], centre = [];
    const rnd = mulberry(4242);
    const FIELD = 2200;   // clouds tile a 2.2km square that wraps round the camera
    const blob = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1, 1), 1);
    const bp = blob.attributes.position.array;
    const m = new THREE.Matrix4(), v = new THREE.Vector3();
    for (let c = 0; c < 34; c++) {
      const cx = (rnd() - 0.5) * FIELD, cz = (rnd() - 0.5) * FIELD, cy = 120 + rnd() * 70;
      const puffs = 3 + Math.floor(rnd() * 5);
      const size = 25 + rnd() * 35;
      for (let p = 0; p < puffs; p++) {
        const s = size * (0.6 + rnd() * 0.6);
        m.compose(
          v.set(cx + (rnd() - 0.5) * size * 2.2, cy + (rnd() - 0.3) * size * 0.3, cz + (rnd() - 0.5) * size * 1.2),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28),
          new THREE.Vector3(s, s * 0.45, s),
        );
        for (let i = 0; i < bp.length; i += 3) {
          v.set(bp[i], bp[i + 1], bp[i + 2]).applyMatrix4(m);
          pos.push(v.x, v.y, v.z);
          centre.push(cx, cz);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('centre', new THREE.Float32BufferAttribute(centre, 2));
    this.cloudUniforms = {
      color: { value: new THREE.Color() }, alpha: { value: 0.5 }, fadeFar: { value: 600 },
      offset: { value: new THREE.Vector2() }, field: { value: FIELD },
    };
    this.clouds = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: this.cloudUniforms,
      transparent: true, depthWrite: false, fog: false,
      vertexShader: `
        attribute vec2 centre;
        uniform vec2 offset; uniform float field;
        varying float vDist;
        void main() {
          // wrap each whole cloud (by its centre) into the field around the camera
          vec2 c = centre + offset;
          vec2 wrapped = mod(c + field * 0.5, field) - field * 0.5;
          vec3 p = position;
          p.xz += wrapped - centre;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vDist = length(mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 color; uniform float alpha; uniform float fadeFar;
        varying float vDist;
        void main() {
          float a = alpha * (1.0 - smoothstep(fadeFar * 0.75, fadeFar, vDist));
          gl_FragColor = vec4(color, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = -999;
    scene.add(this.clouds);
    this.drift = 0;
    this.deck = null;        // the cloud deck an airliner cruises over: built the first time you fly
    this.deckY = null;
    this.deckFade = 0;
  }

  // The cloud deck (flights.js): flat, close-packed puffs in a layer at
  // height y, wrapping round the camera like the sky's clouds. Only drawn
  // while you're on a flight (setDeck(null) fades it away).
  buildDeck() {
    const pos = [], centre = [], rnd = mulberry(777), FIELD = 2400;
    const blob = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1, 0), 1).attributes.position.array;
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    for (let c = 0; c < 150; c++) {
      const cx = (rnd() - 0.5) * FIELD, cz = (rnd() - 0.5) * FIELD, size = 40 + rnd() * 50;
      for (let p = 0, n = 4 + Math.floor(rnd() * 4); p < n; p++) {
        const s = size * (0.5 + rnd() * 0.6);
        m.compose(v.set(cx + (rnd() - 0.5) * size * 2.4, (rnd() - 0.5) * 14, cz + (rnd() - 0.5) * size * 2.4), q.setFromAxisAngle(Y, rnd() * 6.28), new THREE.Vector3(s, s * 0.28, s));
        for (let i = 0; i < blob.length; i += 3) { v.set(blob[i], blob[i + 1], blob[i + 2]).applyMatrix4(m); pos.push(v.x, v.y, v.z); centre.push(cx, cz); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('centre', new THREE.Float32BufferAttribute(centre, 2));
    this.deckUniforms = { ...this.cloudUniforms, alpha: { value: 0 }, offset: { value: new THREE.Vector2() }, field: { value: FIELD } };
    this.deck = new THREE.LineSegments(g, this.clouds.material.clone());
    this.deck.material.uniforms = this.deckUniforms;
    this.deck.frustumCulled = false;
    this.deck.renderOrder = -998;
    this.scene.add(this.deck);
  }
  setDeck(y) {
    if (y !== null && !this.deck) this.buildDeck();
    this._deckOn = y !== null;
    if (y !== null) this.deckY = y;
  }

  setMode(name) {
    const s = SKIES[name] || SKIES.dusk;
    this.mode = name;
    this.uniforms.top.value.setHex(s.top);
    this.uniforms.horizon.value.setHex(s.horizon);
    this.uniforms.glow.value.setHex(s.glow);
    this.cloudUniforms.color.value.setHex(s.cloud);
    this.cloudUniforms.alpha.value = s.cloudAlpha;
    this.clouds.visible = s.cloudAlpha > 0;
    // fog + clear colour match the horizon so the world melts into the sky
    this.scene.fog.color.setHex(s.horizon);
    this.renderer.setClearColor(s.horizon);
  }

  update(dt, camera) {
    this.dome.position.copy(camera.position);
    this.dome.scale.setScalar(camera.far * 0.9);
    // clouds are fixed in the world (plus wind); the mesh sits on the camera and
    // the shader wraps clouds that fall off one edge of the field onto the other
    this.drift += dt * 4;
    const cx = camera.position.x, cz = camera.position.z;
    this.clouds.position.set(cx, 0, cz);
    this.cloudUniforms.offset.value.set(this.drift - cx, -cz);
    this.cloudUniforms.fadeFar.value = camera.far * 0.95;
    if (this.deck) {
      // fades in over a few seconds when a flight sets it, out when it's cleared
      this.deckFade = Math.max(0, Math.min(1, this.deckFade + (this.deckY !== null && this._deckOn ? dt : -dt) / 4));
      this.deck.visible = this.deckFade > 0 && this.clouds.visible;
      this.deck.position.set(cx, this.deckY ?? 0, cz);
      this.deckUniforms.offset.value.set(this.drift * 2 - cx, -cz);
      this.deckUniforms.alpha.value = this.cloudUniforms.alpha.value * 1.2 * this.deckFade;
    }
  }
}

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
