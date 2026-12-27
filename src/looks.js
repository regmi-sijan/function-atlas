// The three looks: glass, solid and frame.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';

export const LOOKS = { glass: { name: 'Glass', floor: 0.26, rim: 0.85, line: 1.3 }, solid: { name: 'Solid', floor: 0.8, rim: 0.45, line: 0 }, frame: { name: 'Frame', floor: 0.05, rim: 0.95, line: 2 } };
const rooms = new WeakMap(), reflections = r => { if (!rooms.has(r)) { const g = new THREE.PMREMGenerator(r); rooms.set(r, g.fromScene(new RoomEnvironment(), 0.03).texture); g.dispose(); } return rooms.get(r); }; // one per view: saving a video draws in a second one

export function skin(look, renderer, c) { // what blocks and balls are made of
  if (look === 'solid') return new THREE.MeshStandardMaterial({ roughness: 0.55 });
  if (look === 'frame') return new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.07, depthWrite: false });
  const m = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 1, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMap: reflections(renderer), envMapIntensity: 0.55, depthWrite: false });
  // clear when you look straight through it, bright and solid where the surface curves away, as real glass is
  const tint = new THREE.Color(c.glint).toArray().map(v => v.toFixed(3)).join(', '); m.customProgramCacheKey = () => tint + c.body;
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\nfloat rimGlow = pow( 1.0 - abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 2.2 );\nvec3 lit = gl_FragColor.rgb;\nfloat shine = max( 0.0, max( lit.r, max( lit.g, lit.b ) ) - 1.05 * max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) );\ngl_FragColor.rgb = mix( lit * 0.92, vec3( ' + tint + ' ), min( 1.0, rimGlow * ' + c.glintBy.toFixed(2) + ' ) );\ngl_FragColor.a = clamp( ' + c.body.toFixed(2) + ' + rimGlow * 0.62 + shine * 0.45, 0.0, 0.92 );'); };
  return m;
}
export const boxLines = () => new THREE.EdgesGeometry(new THREE.BoxGeometry(2, 1, 2)).attributes.position.array;
export const drumLines = () => { const o = [], n = 28; for (let i = 0; i < n; i++) { const p = a => [Math.cos(a / n * Math.PI * 2) * 1.3, Math.sin(a / n * Math.PI * 2) * 1.3], [x, z] = p(i), [u, w] = p(i + 1); for (const y of [-0.5, 0.5]) o.push(x, y, z, u, y, w); if (i % 7 === 0) o.push(x, -0.5, z, x, 0.5, z); } return o; };
export const ballLines = () => { const o = [], n = 28, ring = (c, r, at) => { for (let i = 0; i < n; i++) for (const k of [i, i + 1]) { const a = k / n * Math.PI * 2; o.push(...at(Math.cos(a) * r, Math.sin(a) * r, c)); } }; ring(0, 1, (x, y, z) => [x, z, y]); for (const h of [-0.6, 0.6]) ring(h, 0.8, (x, y, z) => [x, z, y]); for (const t of [0, Math.PI / 3, Math.PI * 2 / 3]) ring(0, 1, (x, y) => [x * Math.cos(t), y, x * Math.sin(t)]); o.smooth = true; return o; };

export function outline(look, items, use) { // items: [matrix, colour, line template]
  const pos = [], tint = [], v = new THREE.Vector3(), edge = new THREE.Color(use.edge), c = new THREE.Color();
  for (const [m, colour, t] of items) { if (look === 'glass' && t.smooth) continue; // a glass ball has no edges, only its bright rim
    c.copy(colour); if (look === 'glass') c.lerp(edge, use.edgeBy); else c.lerp(edge, use.edgeBy * 0.35); for (let i = 0; i < t.length; i += 3) { v.set(t[i], t[i + 1], t[i + 2]).applyMatrix4(m); pos.push(v.x, v.y, v.z); tint.push(c.r, c.g, c.b); } }
  if (!pos.length) return null; const g = new LineSegmentsGeometry(); g.setPositions(pos); g.setColors(tint);
  const l = new LineSegments2(g, new LineMaterial({ vertexColors: true, linewidth: LOOKS[look].line, transparent: look === 'glass', opacity: look === 'glass' ? 0.8 : 1 })); l.raycast = () => {}; l.frustumCulled = false; return l;
}
