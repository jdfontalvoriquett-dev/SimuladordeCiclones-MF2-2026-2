/* Cámara orbital simple para el Modo Web: arrastrar = girar, rueda / pellizco = zoom. */
AFRAME.registerComponent('orbit-cam', {
  schema: { target: { type: 'vec3', default: { x: 0, y: 0.85, z: 0 } }, dist: { default: 3.4 }, min: { default: 1.2 }, max: { default: 7 } },
  init: function () {
    var self = this, THREE = AFRAME.THREE;
    this.theta = 0.9; this.phi = 1.25; this.dist = this.data.dist;
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.up = new THREE.Vector3(0, 1, 0);
    this.tg = new THREE.Vector3(this.data.target.x, this.data.target.y, this.data.target.z);
    this.pointers = {}; this.pinch = 0;
    var canvasReady = function () {
      var cv = self.el.sceneEl.canvas; if (!cv) return false;
      cv.style.touchAction = 'none';
      cv.addEventListener('pointerdown', function (e) { cv.setPointerCapture(e.pointerId); self.pointers[e.pointerId] = { x: e.clientX, y: e.clientY }; self.pinch = 0; });
      cv.addEventListener('pointerup', function (e) { delete self.pointers[e.pointerId]; self.pinch = 0; });
      cv.addEventListener('pointercancel', function (e) { delete self.pointers[e.pointerId]; self.pinch = 0; });
      cv.addEventListener('pointermove', function (e) {
        var p = self.pointers[e.pointerId]; if (!p) return;
        var ids = Object.keys(self.pointers);
        if (ids.length === 1) {
          self.theta -= (e.clientX - p.x) * 0.0065;
          self.phi = Math.min(Math.max(self.phi - (e.clientY - p.y) * 0.0065, 0.15), 1.52);
        } else if (ids.length === 2) {
          p.x = e.clientX; p.y = e.clientY;
          var a = self.pointers[ids[0]], b = self.pointers[ids[1]];
          var d = Math.hypot(a.x - b.x, a.y - b.y);
          if (self.pinch) self.dist = Math.min(Math.max(self.dist * self.pinch / d, self.data.min), self.data.max);
          self.pinch = d;
        }
        p.x = e.clientX; p.y = e.clientY;
      });
      cv.addEventListener('wheel', function (e) {
        e.preventDefault();
        self.dist = Math.min(Math.max(self.dist * (1 + Math.sign(e.deltaY) * 0.08), self.data.min), self.data.max);
      }, { passive: false });
      return true;
    };
    if (!canvasReady()) this.el.sceneEl.addEventListener('render-target-loaded', canvasReady);
  },
  tick: function () {
    var t = this.tg, s = Math.sin(this.phi), o = this.el.object3D;
    o.position.set(t.x + this.dist * s * Math.cos(this.theta), t.y + this.dist * Math.cos(this.phi), t.z + this.dist * s * Math.sin(this.theta));
    this.m.lookAt(o.position, t, this.up);
    this.q.setFromRotationMatrix(this.m);
    o.quaternion.copy(this.q);
  }
});
