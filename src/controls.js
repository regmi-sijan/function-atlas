// Moves the camera. Turning has no limits: over the top, underneath, all the way round, and tilted.
import * as THREE from 'three';

export class FreeControls {
  constructor(camera, el, changed) {
    Object.assign(this, { camera, el, changed, target: new THREE.Vector3(), q: new THREE.Quaternion(), dist: 50, minDistance: 8, maxDistance: 400, drag: 'turn', flat: false, glide: true, ground: true, multi: false, spin: [0, 0], touches: new Map() });
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => { if (e.button > 2) return; el.setPointerCapture(e.pointerId); this.spin = [0, 0]; if (!this.touches.size) this.multi = false; this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, other: e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey, tilt: e.altKey }); if (this.touches.size > 1) this.multi = true; this.start?.(); });
    el.addEventListener('pointermove', e => this.moved(e));
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, e => { const p = this.touches.get(e.pointerId); this.touches.delete(e.pointerId); if (!p || this.touches.size || !this.glide || !p.v || performance.now() - p.at > 60) return; this.spin = p.v; this.changed(); });
    el.addEventListener('wheel', e => { e.preventDefault(); this.start?.(); const px = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode ? 300 : 1); this.zoom(Math.exp(Math.max(-120, Math.min(120, px)) * (e.ctrlKey ? 0.009 : 0.0022)), e.clientX, e.clientY); }, { passive: false });
  }
  axis(x, y, z) { return new THREE.Vector3(x, y, z).applyQuaternion(this.q); }
  get up() { return this.axis(0, 1, 0); }
  turn(dx, dy, roll = 0) { // sideways spins the map on its post, up and down tips it over, roll leans it
    const k = q => new THREE.Quaternion().setFromAxisAngle(...q); this.q.premultiply(k([new THREE.Vector3(0, 1, 0), this.up.y < -0.02 ? dx : -dx])).multiply(k([new THREE.Vector3(1, 0, 0), -dy])).multiply(k([new THREE.Vector3(0, 0, 1), roll])).normalize(); this.turned?.();
  }
  slide(dx, dy) { // pixels
    this.took?.(); const k = 2 * this.dist * Math.tan(this.camera.fov * Math.PI / 360) / this.el.clientHeight, side = this.axis(1, 0, 0), up = this.up, tip = Math.abs(this.axis(0, 0, 1).y); if (this.ground && tip > 0.3) { up.y = 0; up.normalize().divideScalar(tip); side.y = 0; side.normalize(); } this.target.addScaledVector(side, -dx * k).addScaledVector(up, dy * k);
  }
  zoom(f, x, y) {
    this.took?.(); const d = Math.min(this.maxDistance, Math.max(this.minDistance, this.dist * f)), r = this.el.getBoundingClientRect(); f = d / this.dist;
    if (x !== undefined) { const k = 2 * this.dist * Math.tan(this.camera.fov * Math.PI / 360) / r.height * (1 - f); this.target.addScaledVector(this.axis(1, 0, 0), (x - r.left - r.width / 2) * k).addScaledVector(this.up, -(y - r.top - r.height / 2) * k); }
    this.dist = d; this.changed();
  }
  moved(e) {
    const p = this.touches.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; if (!dx && !dy) return;
    if (this.touches.size > 1) { // two fingers: pinch to zoom, twist to lean, move together to do the other thing
      const o = [...this.touches].find(([id]) => id !== e.pointerId)[1], a = [p.x - o.x, p.y - o.y], b = [a[0] + dx, a[1] + dy]; if (Math.hypot(...a) > 10) { this.zoom(Math.hypot(...a) / Math.max(10, Math.hypot(...b)), (p.x + o.x) / 2, (p.y + o.y) / 2); if (!this.flat) this.turn(0, 0, Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0])); }
      this.drag === 'turn' || this.flat ? this.slide(dx / 2, dy / 2) : this.turn(dx * 0.003, dy * 0.003);
    } else if (p.tilt && !this.flat) this.turn(0, 0, dx * 0.006);
    else if (this.flat || (this.drag === 'move') !== p.other) { this.slide(dx, dy); p.v = null; }
    else { const v = [dx * 0.0065, dy * 0.0065]; this.turn(...v); p.v = v; p.at = performance.now(); }
    p.x = e.clientX; p.y = e.clientY; this.changed();
  }
  update() { // returns true while still gliding
    let on = false; if (Math.abs(this.spin[0]) + Math.abs(this.spin[1]) > 0.0006) { this.turn(...this.spin); this.spin = this.spin.map(v => v * 0.93); on = true; }
    this.camera.quaternion.copy(this.q); this.camera.position.copy(this.target).add(this.axis(0, 0, this.dist)); this.camera.updateMatrixWorld(); return on;
  }
}
