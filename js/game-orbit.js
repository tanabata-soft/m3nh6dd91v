/* ④ ORBIT ROLL — ころころアイランド: ドラッグで転がしてクリスタルを全部集める */
(function () {
  'use strict';
  var TOTAL = 7, LIMIT = 75;

  // プラットフォーム定義：円盤 {x,z,r} と橋 {x,z,w,d}
  var DISCS = [
    { x: 0, z: 0, r: 5.2 },
    { x: 8.6, z: -4.5, r: 3.4 },
    { x: -8.2, z: -5.5, r: 3.4 },
    { x: 1.5, z: -12.5, r: 4.0 }
  ];
  var BRIDGES = [
    { x: 4.6, z: -2.4, w: 4.4, d: 1.7, rot: -0.49 },
    { x: -4.4, z: -2.9, w: 4.4, d: 1.7, rot: 0.55 },
    { x: 4.9, z: -8.7, w: 5.6, d: 1.7, rot: 2.42 },
    { x: -3.4, z: -9.2, w: 5.6, d: 1.7, rot: -2.35 }
  ];
  var CRYSTALS = [
    [0, 3.6], [8.6, -4.5], [-8.2, -5.5], [1.5, -12.5], [4.6, -2.4], [-4.4, -2.9], [1.5, -10.2]
  ];

  function onPlatform(x, z) {
    for (var i = 0; i < DISCS.length; i++) {
      var d = DISCS[i], dx = x - d.x, dz = z - d.z;
      if (dx * dx + dz * dz <= d.r * d.r) return true;
    }
    for (var j = 0; j < BRIDGES.length; j++) {
      var b = BRIDGES[j];
      var lx = x - b.x, lz = z - b.z;
      var cos = Math.cos(-b.rot), sin = Math.sin(-b.rot);
      var rx = lx * cos - lz * sin, rz = lx * sin + lz * cos;
      if (Math.abs(rx) <= b.w / 2 && Math.abs(rz) <= b.d / 2) return true;
    }
    return false;
  }

  function OrbitGame(api) {
    GK.BaseGame.call(this, api, { top: '#2a2a63', bottom: '#e59ec2', fogNear: 20, fogFar: 52 });
    var self = this;
    this.vx = 0; this.vz = 0;
    this.collected = 0;
    this.timeLeft = LIMIT;
    this.falling = false;
    this.respawn = new THREE.Vector3(0, 0.55, 2.5);
    this.dragging = false; this.dragVec = { x: 0, y: 0 };

    // 島々
    var discGeoCache = {};
    DISCS.forEach(function (d, i) {
      var key = String(d.r);
      if (!discGeoCache[key]) discGeoCache[key] = new THREE.CylinderGeometry(d.r, d.r * 0.78, 1.1, 36);
      var mesh = new THREE.Mesh(discGeoCache[key], GK.glassMat(GK.pastel(140 + i * 38, 48, 62), 0.96));
      mesh.position.set(d.x, -0.55, d.z);
      mesh.receiveShadow = true; mesh.castShadow = true;
      self.scene.add(mesh);
      var rim = new THREE.Mesh(new THREE.TorusGeometry(d.r, 0.07, 8, 48), GK.stdMat(GK.pastel(48, 85, 74), 0.35));
      rim.rotation.x = Math.PI / 2; rim.position.set(d.x, 0.02, d.z);
      self.scene.add(rim);
    });
    BRIDGES.forEach(function (b) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, 0.5, b.d), GK.glassMat(GK.pastel(28, 65, 70), 0.95));
      mesh.position.set(b.x, -0.25, b.z);
      mesh.rotation.y = -b.rot;
      mesh.receiveShadow = true; mesh.castShadow = true;
      self.scene.add(mesh);
    });
    // 飾りの木
    var trunkGeo = new THREE.CylinderGeometry(0.09, 0.13, 0.6, 8);
    var leafGeo = new THREE.ConeGeometry(0.5, 1.1, 10);
    var trunkMat = GK.stdMat(new THREE.Color('#8a5a44'), 0.8);
    var leafMat = GK.stdMat(GK.pastel(130, 55, 55), 0.7);
    [[-3.4, 1.8], [3.2, -2.6], [8.6, -2.6], [-8.4, -7.4], [0.2, -14.6]].forEach(function (p) {
      var g = new THREE.Group();
      var tr = new THREE.Mesh(trunkGeo, trunkMat); tr.position.y = 0.3; tr.castShadow = true;
      var lf = new THREE.Mesh(leafGeo, leafMat); lf.position.y = 1.1; lf.castShadow = true;
      g.add(tr); g.add(lf); g.position.set(p[0], 0, p[1]);
      self.scene.add(g);
    });

    // ボール
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 18),
      new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#ffb3d9'), roughness: 0.12, metalness: 0.1, clearcoat: 1 }));
    this.ball.castShadow = true;
    this.ball.position.copy(this.respawn);
    this.scene.add(this.ball);

    // クリスタル
    this.crystals = [];
    var cryGeo = new THREE.OctahedronGeometry(0.34);
    CRYSTALS.forEach(function (p, i) {
      var m = new THREE.Mesh(cryGeo, new THREE.MeshStandardMaterial({
        color: GK.pastel(185 + i * 12, 90, 68), emissive: GK.pastel(185 + i * 12, 85, 38), emissiveIntensity: 0.8,
        roughness: 0.15, transparent: true, opacity: 0.95
      }));
      m.position.set(p[0], 0.62, p[1]);
      m.castShadow = true;
      self.scene.add(m);
      self.crystals.push({ mesh: m, taken: false });
    });

    this.camera.position.set(0, 10.4, 11.9);
    this.updateSub();

    // ドラッグ操作：ドラッグ方向へ加速（バーチャルスティック）
    var startX = 0, startY = 0;
    this.listen(this.canvas, 'pointerdown', function (e) {
      e.preventDefault(); self.dragging = true; startX = e.clientX; startY = e.clientY;
      self.canvas.setPointerCapture && e.pointerId != null && self.canvas.setPointerCapture(e.pointerId);
    }, { passive: false });
    this.listen(this.canvas, 'pointermove', function (e) {
      if (!self.dragging) return;
      var dx = (e.clientX - startX) / 60, dy = (e.clientY - startY) / 60;
      var len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      self.dragVec.x = dx; self.dragVec.y = dy;
    });
    function endDrag() { self.dragging = false; self.dragVec.x = 0; self.dragVec.y = 0; }
    this.listen(this.canvas, 'pointerup', endDrag);
    this.listen(this.canvas, 'pointercancel', endDrag);

    this.startLoop(function (dt, t) { self.update(dt, t); });
  }
  OrbitGame.prototype = Object.create(GK.BaseGame.prototype);
  OrbitGame.prototype.constructor = OrbitGame;

  OrbitGame.prototype.updateSub = function () {
    this.api.setSub('💎 ' + this.collected + ' / ' + TOTAL + '　⏱ ' + Math.max(0, Math.ceil(this.timeLeft)) + '秒　（ドラッグで転がす）');
  };

  OrbitGame.prototype.update = function (dt, t) {
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) { GK.SFX.play('over'); this.finish(this.collected * 100, 'タイムアップ'); return; }

    var ACC = 13, FRIC = Math.pow(0.12, dt), MAXV = 7;
    if (!this.falling) {
      this.vx += this.dragVec.x * ACC * dt;
      this.vz += this.dragVec.y * ACC * dt;
    }
    this.vx *= FRIC; this.vz *= FRIC;
    var sp = Math.hypot(this.vx, this.vz);
    if (sp > MAXV) { this.vx = this.vx / sp * MAXV; this.vz = this.vz / sp * MAXV; }

    var p = this.ball.position;
    p.x += this.vx * dt; p.z += this.vz * dt;

    if (!this.falling) {
      // 転がり回転
      if (sp > 0.1) {
        var axis = new THREE.Vector3(this.vz, 0, -this.vx).normalize();
        this.ball.rotateOnWorldAxis(axis, sp * dt / 0.42);
      }
      if (onPlatform(p.x, p.z)) {
        p.y = 0.42;
        if (Math.abs(this.vx) + Math.abs(this.vz) < 6) this.respawn.set(p.x, 0.42, p.z);
      } else {
        this.falling = true;
        GK.SFX.play('fall');
      }
    } else {
      p.y -= dt * 8;
      this.vx = 0; this.vz = 0;
      if (p.y < -6) {
        // リスポーン（5秒ペナルティ）
        this.timeLeft = Math.max(1, this.timeLeft - 5);
        p.copy(this.respawn); p.y = 0.42;
        this.falling = false;
        this.api.setSub('落ちちゃった… -5秒');
        var self = this;
        setTimeout(function () { self.updateSub(); }, 1200);
      }
    }

    // クリスタル収集
    for (var i = 0; i < this.crystals.length; i++) {
      var c = this.crystals[i];
      if (c.taken) continue;
      c.mesh.rotation.y = t * 2 + i;
      c.mesh.position.y = 0.62 + Math.sin(t * 2.6 + i * 1.3) * 0.09;
      var dx = p.x - c.mesh.position.x, dz = p.z - c.mesh.position.z;
      if (!this.falling && dx * dx + dz * dz < 0.75) {
        c.taken = true;
        this.scene.remove(c.mesh);
        this.collected++;
        GK.SFX.play('gem');
        this.addBurst(c.mesh.position.clone(), GK.pastel(185, 90, 70), 12, 2.8);
        this.api.setScore(this.collected * 100 + Math.max(0, Math.ceil(this.timeLeft)));
        if (this.collected >= TOTAL) {
          GK.SFX.play('clear');
          this.finish(this.collected * 100 + Math.max(0, Math.ceil(this.timeLeft)) + 300, '🎉 コンプリート！');
          return;
        }
      }
    }

    // カメラ追従（ボールを常に画面中央付近に保つ）
    var target = new THREE.Vector3(p.x, 10.4, p.z + 9.4);
    this.camera.position.lerp(target, Math.min(1, dt * 5.5));
    this.camera.lookAt(p.x, 0, p.z - 0.5);
    this.sun.position.set(p.x + 6, 12, p.z + 5);
    this.sun.target.position.set(p.x, 0, p.z);
    this.sun.target.updateMatrixWorld();
    this.updateSub();
  };

  window.GAMES.orbit = {
    title: 'ころころアイランド', emoji: '🏝️', desc: 'ドラッグでボールを転がして、浮島のクリスタルを全部集めよう',
    howto: 'ドラッグした方向にボールが転がる。全部で7個、75秒以内に集めてね！',
    create: function (api) { return new OrbitGame(api); }
  };
})();
