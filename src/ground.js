// Procedural ground "textures": no image files, just maths in the shader.
// Every face carries surface weights [sand, rock, snow, w]:
//   w = 0   -> plain black (buildings, the car)
//   w > 0   -> natural ground: grass / sand / rock / snow blended by the weights
//   w < 0   -> paved town ground: tarmac stays black, pavements get paving
//   x = -1  -> a lit window
// Patterns are computed from world position, so they tile seamlessly across
// chunks, and fine detail fades with distance so it never shimmers.
import * as THREE from 'three';

// decal: true -> no polygon offset, so runways/pads drawn 10cm above the
// ground always win against the (pushed-back) ground faces underneath.
// Pass `shareUniforms` to keep time/texOn in sync with the main material.
// fade: the close-up detail layer (detail.js). Its faces dissolve in with
// distance (fadeFar: none, fadeNear: all) through an ordered dither - no
// transparency, so nothing to sort and nothing pops.
export function createGroundMaterial({ decal = false, shareUniforms = null, fade = false } = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: shareUniforms || THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { texOn: { value: 1 }, time: { value: 0 }, fadeNear: { value: 110 }, fadeFar: { value: 170 } }]),
    fog: true,
    side: THREE.DoubleSide,
    polygonOffset: !decal, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    vertexShader: /* glsl */`
      attribute vec4 surf;
      attribute float surf2;
      varying vec4 vSurf;
      varying float vSurf2;
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vSurf = surf;
        vSurf2 = surf2;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float texOn;
      uniform float time;
      uniform float fadeNear;
      uniform float fadeFar;
      // 4x4 ordered dither threshold, 0..1
      float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
      float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
      varying vec4 vSurf;
      varying float vSurf2;
      varying vec3 vWorld;
      #include <fog_pars_fragment>

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }

      // distance to the nearest highway centre line (highways every 800m)
      float highwayDist(vec2 w) {
        vec2 d = abs(w - 800.0 * floor(w / 800.0 + 0.5));
        return min(d.x, d.y);
      }

      // ---------------------------------------------------------------
      // Pavements. Streets run along every 50m grid line in towns (6m half
      // width for highways, 4m for streets) with a 3m pavement each side.
      // Each 50m stretch of street rolls one of four paving styles.
      // ---------------------------------------------------------------
      float lineD(float v, float s) { return abs(v - s * floor(v / s + 0.5)); }

      // anti-aliased joints: 1 on a joint line, 0 on the slab
      float grout(vec2 q, vec2 s, float hw, float aa) {
        vec2 d = abs(q - s * floor(q / s + 0.5));
        vec2 m = 1.0 - smoothstep(vec2(hw - aa), vec2(hw + aa), d);
        return max(m.x, m.y);
      }

      vec3 pavement(vec2 w, float dist, float aa) {
        float dx = lineD(w.x, 50.0), dz = lineD(w.y, 50.0);
        float hx = lineD(w.x, 800.0) < 25.0 ? 6.0 : 4.0;
        float hz = lineD(w.y, 800.0) < 25.0 ? 6.0 : 4.0;
        if (dx < hx || dz < hz) return vec3(0.0);          // tarmac stays black
        float px = dx - hx, pz = dz - hz;
        // rounded kerb at junctions: same radius rule as the kerb lines
        float R = (hx > 5.0 && hz > 5.0) ? 8.0 : (hx > 5.0 || hz > 5.0) ? 5.0 : 3.0;
        if (px < R && pz < R && length(vec2(R - px, R - pz)) > R) return vec3(0.0);
        if (px >= 3.0 && pz >= 3.0) return vec3(0.0);       // inside a plot

        // pattern space: q.x runs along the street, q.y is distance from the kerb
        vec2 q; float street;
        if (px <= pz) { q = vec2(w.y, px); street = floor(w.x / 50.0 + 0.5); }
        else          { q = vec2(w.x, pz); street = floor(w.y / 50.0 + 0.5) + 7919.0; }
        // inside a junction corner the kerb is the arc, so measure from that
        if (px < R && pz < R) q.y = R - length(vec2(R - px, R - pz));
        float style = floor(hash(vec2(street, floor(q.x / 50.0)) + 0.37) * 4.0);
        q.x = mod(q.x, 600.0);                              // keep numbers small
        float fine = 1.0 - smoothstep(20.0, 70.0, dist);

        vec3 base; float g; float v;
        if (style < 0.5) {            // square slabs
          base = vec3(0.030, 0.032, 0.040);
          g = grout(q, vec2(1.5), 0.03, aa);
          v = hash(floor(q / 1.5) + street);
        } else if (style < 1.5) {     // brick paving, running bond
          base = vec3(0.048, 0.017, 0.011);
          vec2 qq = vec2(q.x + mod(floor(q.y / 0.25), 2.0) * 0.25, q.y);
          g = grout(qq, vec2(0.5, 0.25), 0.015, aa);
          v = hash(floor(qq / vec2(0.5, 0.25)));
        } else if (style < 2.5) {     // cobbles
          base = vec3(0.040, 0.034, 0.026);
          vec2 cell = floor(q / 0.5);
          vec2 f = fract(q / 0.5) - 0.5;
          vec2 jit = vec2(hash(cell), hash(cell + 3.1)) - 0.5;
          g = smoothstep(0.32, 0.48, length(f - jit * 0.15));
          v = hash(cell + 9.7);
        } else {                      // concrete with expansion joints
          base = vec3(0.036, 0.036, 0.036);
          g = grout(q, vec2(3.0), 0.02, aa) * 0.8;
          v = vnoise(q * 1.7) * 0.6 + 0.2;
        }
        vec3 col = base * (0.85 + 0.3 * v * fine);
        col *= 1.0 - g * 0.6 * fine;
        // kerb stones: a lighter strip along the road edge, jointed every metre
        if (q.y < 0.3) col = vec3(0.06, 0.06, 0.066) * (1.0 - grout(vec2(q.x, 0.5), vec2(1.0, 100.0), 0.02, aa) * 0.5 * fine);
        // grime, and the odd dark stain (it IS the apocalypse)
        col = mix(col, vec3(0.022, 0.002, 0.002), smoothstep(0.8, 0.92, vnoise(w * 0.35)) * 0.7);
        col *= 0.85 + 0.3 * vnoise(w * 0.08);
        return col;
      }

      // Industrial concrete: big 6m slabs, each a slightly different shade,
      // dark expansion joints and oil stains
      vec3 concrete(vec2 w, float dist, float aa) {
        vec2 q = mod(w, 600.0);
        float fine = 1.0 - smoothstep(25.0, 100.0, dist);
        float g = grout(q, vec2(6.0), 0.04, aa);
        vec3 c = vec3(0.018, 0.018, 0.021) * (0.8 + 0.4 * hash(floor(q / 6.0)) * fine);
        c *= 1.0 - g * 0.55 * fine;
        c = mix(c, vec3(0.010, 0.009, 0.008), smoothstep(0.72, 0.92, vnoise(w * 0.12)) * 0.65);
        return c * (0.85 + 0.3 * vnoise(w * 0.05));
      }

      void main() {
        vec3 col = vec3(0.0);
        // derivatives taken once, up front (not inside branches)
        float aa = length(fwidth(vWorld.xz)) * 0.6;
        // natural ground stops exactly at the highway's white edge line (6m) -
        // except where there's no road: w > 1 marks ground at the coast, where
        // the highway has ended (otherwise its black band runs down a cliff)
        float noRoad = smoothstep(1.2, 1.8, vSurf.w);
        float natural = min(max(vSurf.w, 0.0), 1.0) * mix(smoothstep(6.0, 6.4, highwayDist(vWorld.xz)), 1.0, noRoad);
        {
          // rounded corners where two highways cross (8m kerb radius)
          float px = lineD(vWorld.x, 800.0) - 6.0, pz = lineD(vWorld.z, 800.0) - 6.0;
          if (px < 8.0 && pz < 8.0) natural *= mix(1.0 - smoothstep(8.0, 8.3, length(vec2(8.0 - px, 8.0 - pz))), 1.0, noRoad);
        }
        float paved = max(-vSurf.w, 0.0);
        if (vSurf.x < -1.5) {
          // river: two layers of drifting ripples, sparkles up close, and a
          // sky-coloured sheen at grazing angles (a cheap fresnel)
          vec2 p = mod(vWorld.xz, 4096.0);
          float dist = length(vWorld - cameraPosition);
          float fine = 1.0 - smoothstep(30.0, 140.0, dist);
          float r1 = vnoise(p * 0.12 + vec2(time * 0.22, time * 0.09));
          float r2 = vnoise(p * 0.55 - vec2(time * 0.35, time * 0.18));
          col = vec3(0.004, 0.022, 0.06) * (0.7 + 0.6 * r1);
          col += vec3(0.05, 0.12, 0.2) * smoothstep(0.72, 0.95, r2) * fine;
          vec3 view = normalize(cameraPosition - vWorld);
          float fres = pow(1.0 - clamp(view.y, 0.0, 1.0), 4.0);
          col = mix(col, vec3(0.05, 0.11, 0.22), fres * 0.6);
        } else if (vSurf.x < -0.5) {
          // lit window: warm glow
          col = vec3(1.0, 0.55, 0.16) * 0.6;
        } else if (paved > 0.001 && texOn > 0.5) {
          vec2 w = mod(vWorld.xz, 4000.0);    // 4000 = multiple of 50 and 800
          col = pavement(w, length(vWorld - cameraPosition), aa) * paved;
        } else if (natural > 0.001 && texOn > 0.5) {
          // keep coordinates small for float precision far from the origin
          vec2 p = mod(vWorld.xz, 4096.0);
          float dist = length(vWorld - cameraPosition);
          float fine = 1.0 - smoothstep(18.0, 60.0, dist);
          float mid  = 1.0 - smoothstep(70.0, 260.0, dist);

          float big = vnoise(p * 0.045);         // ~20m patches
          float m1  = vnoise(p * 0.4);           // ~2m clumps
          float m2  = vnoise(p * 2.7);           // fine grain

          // grass: patchy dark/light greens with clumps and speckle
          vec3 grass = mix(vec3(0.004, 0.018, 0.006), vec3(0.014, 0.05, 0.010), big);
          grass *= 0.8 + (m1 - 0.5) * 0.9 * mid + (m2 - 0.5) * 1.1 * fine;

          // sand: warm, with wind ripples that wander a little
          vec3 sandCol = mix(vec3(0.05, 0.028, 0.010), vec3(0.085, 0.05, 0.018), big);
          float rip = sin(p.x * 0.8 + p.y * 0.3 + m1 * 4.0) * 0.5 + 0.5;
          vec3 sand = sandCol * (0.75 + 0.45 * rip * rip * mid + (m2 - 0.5) * 0.5 * fine);

          // rock: cold grey blotches with cracks of darker grain
          vec3 rock = vec3(0.018, 0.018, 0.026) * (0.6 + 0.9 * m1 * mid + 0.6 * (m2 - 0.5) * fine) * (0.8 + 0.4 * big);

          // snow
          vec3 snow = vec3(0.22, 0.25, 0.32) * (0.9 + 0.2 * (m1 - 0.5));

          float ws = vSurf.x, wr = vSurf.y, wn = vSurf.z;
          float wg = max(0.0, 1.0 - ws - wr - wn);
          col = (grass * wg + sand * ws + rock * wr + snow * wn) * natural;
        }
        // industrial concrete (site aprons, launch pads) blended on top
        if (vSurf2 > 0.001 && vSurf.x > -0.5 && texOn > 0.5) {
          col = mix(col, concrete(mod(vWorld.xz, 4096.0), length(vWorld - cameraPosition), aa), vSurf2);
        }
        ${fade ? 'if (1.0 - smoothstep(fadeNear, fadeFar, length(vWorld - cameraPosition)) <= bayer4(gl_FragCoord.xy) + 0.001) discard;' : ''}
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  return mat;
}

// The detail layer's lines: vertex colours like every other line, faded by
// distance per pixel (so a tall tower's mullion fades along its length),
// sharing the fade distances with the detail faces.
export function createDetailLineMaterial(shared) {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), fadeNear: shared.fadeNear, fadeFar: shared.fadeFar },
    fog: true, vertexColors: true, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      #include <color_pars_vertex>
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        #include <color_vertex>
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float fadeNear;
      uniform float fadeFar;
      #include <color_pars_fragment>
      #include <fog_pars_fragment>
      varying vec3 vWorld;
      void main() {
        float a = 1.0 - smoothstep(fadeNear, fadeFar, length(vWorld - cameraPosition));
        if (a <= 0.004) discard;
        gl_FragColor = vec4(vColor, a);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}
