/* ① STACK — ゆらゆらタワー: 動くブロックをタップで落として積み上げる */
(function () {
  'use strict';
  var H = 0.62; // ブロックの厚み

  function StackGame(api) {
    GK.BaseGame.call(this, api, { top: '#1d2450', bottom: '#8a6bb8', fogNear: 22, fogFar: 55 });
    var self = this;
    this.camera.position.set(7.5, 6.5, 7.5);
    this.camTargetY = 0;

    // 土台
    var baseGeo = new THREE.BoxGeometry(4.6, 0.5, 4.6);
    var base = new THREE.Mesh(baseGeo, GK.glassMat(GK.pastel(258, 40, 42), 0.9));
    base.position.y = -0.85; base.receiveShadow = true;
    this.scene.add(base);
    // 雲のような足場の飾り
    this.decor = new THREE.Group();
    var cloudGeo = new THREE.SphereGeometry(0.7, 12, 10);
    var cloudMat = GK.stdMat(new THREE.Color('#cfd4ff'), 0.9);
    for (var i = 0; i < 10; i++) {
      var c = new THREE.Mesh(cloudGeo, cloudMat);
      var a = i / 10 * Math.PI * 2;
      c.position.set(Math.cos(a) * (5.5 + Math.random() * 3), -2.5 - Math.random() * 3, Math.sin(a) * (5.5 + Math.random() * 3));
      c.scale.set(1.6, 0.55, 1.1);
      this.decor.add(c);
    }
    this.scene.add(this.decor);

    this.layers = [];
    this.falling = [];
    this.scoreVal = 0;
    this.speed = 2.2;
    this.dirSign = 1;
    this.moving = null;
    this.axis = 'x';

    this.addLayer(0, 0, 3, 3, 0); // 最初の土台ブロック
    this.spawnMoving();

    this.listen(this.canvas, 'pointerdown', function (e) { e.preventDefault(); self.drop(); }, { passive: false });
    this.startLoop(function (dt, t) { self.update(dt, t); });
  }
  StackGame.prototype = Object.create(GK.BaseGame.prototype);
  StackGame.prototype.constructor = StackGame;

  StackGame.prototype.addLayer = function (x, z, w, d, hueShift) {
    var idx = this.layers.length;
    var geo = new THREE.BoxGeometry(w, H, d);
    var color = GK.pastel(265 - idx * 7 + (hueShift || 0), 65, 66);
    var mesh = new THREE.Mesh(geo, GK.glassMat(color, 0.95));
    mesh.position.set(x, idx * H + H / 2, z);
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.scene.add(mesh);
    var layer = { mesh: mesh, x: x, z: z, w: w, d: d };
    this.layers.push(layer);
    return layer;
  };

  StackGame.prototype.spawnMoving = function () {
    var prev = this.layers[this.layers.length - 1];
    this.axis = this.layers.length % 2 === 1 ? 'x' : 'z';
    var layer = this.addLayer(prev.x, prev.z, prev.w, prev.d, 0);
    var range = 4.6;
    if (this.axis === 'x') layer.mesh.position.x = prev.x - range * this.dirSign;
    else layer.mesh.position.z = prev.z - range * this.dirSign;
    this.moving = layer;
  };

  StackGame.prototype.drop = function () {
    if (!this.moving || this.over) return;
    var cur = this.moving;
    var prev = this.layers[this.layers.length - 2];
    var axis = this.axis;
    var curPos = axis === 'x' ? cur.mesh.position.x : cur.mesh.position.z;
    var prevPos = axis === 'x' ? prev.x : prev.z;
    var size = axis === 'x' ? cur.w : cur.d;
    var delta = curPos - prevPos;
    var overlap = size - Math.abs(delta);

    if (overlap <= 0.02) {
      // 完全に外れた → そのまま落下して終了
      this.falling.push({ mesh: cur.mesh, vy: 0, spin: (Math.random() - 0.5) * 3 });
      this.layers.pop();
      this.moving = null;
      GK.SFX.play('fall');
      var self = this;
      setTimeout(function () { self.finish(self.scoreVal); }, 650);
      return;
    }

    var perfect = Math.abs(delta) < 0.14;
    var keepCenter = prevPos + delta / 2;
    var fallSize = size - overlap;
    var fallCenter = keepCenter + (delta > 0 ? 1 : -1) * (overlap / 2 + fallSize / 2);

    // はみ出し部分を切り離して落とす
    if (!perfect && fallSize > 0.01) {
      var fGeo = axis === 'x' ? new THREE.BoxGeometry(fallSize, H, cur.d) : new THREE.BoxGeometry(cur.w, H, fallSize);
      var fMesh = new THREE.Mesh(fGeo, cur.mesh.material);
      fMesh.position.copy(cur.mesh.position);
      if (axis === 'x') fMesh.position.x = fallCenter; else fMesh.position.z = fallCenter;
      fMesh.castShadow = true;
      this.scene.add(fMesh);
      this.falling.push({ mesh: fMesh, vy: 0, spin: (delta > 0 ? 1 : -1) * 2.2 });
    }
    if (perfect) {
      // ピッタリ: 位置を揃えて少し光らせる
      if (axis === 'x') cur.mesh.position.x = prevPos; else cur.mesh.position.z = prevPos;
      cur.x = cur.mesh.position.x; cur.z = cur.mesh.position.z;
      GK.SFX.play('perfect');
      this.addBurst(new THREE.Vector3(cur.x, cur.mesh.position.y + H / 2, cur.z), GK.pastel(50, 90, 75), 12, 2.6);
    } else {
      if (axis === 'x') { cur.mesh.position.x = keepCenter; cur.w = overlap; }
      else { cur.mesh.position.z = keepCenter; cur.d = overlap; }
      cur.x = cur.mesh.position.x; cur.z = cur.mesh.position.z;
      cur.mesh.geometry.dispose();
      cur.mesh.geometry = new THREE.BoxGeometry(cur.w, H, cur.d);
      GK.SFX.play('place');
    }

    this.scoreVal = this.layers.length - 1;
    this.api.setScore(this.scoreVal);
    this.api.setSub(perfect ? '✨ PERFECT!' : '');
    this.speed = Math.min(6.5, 2.2 + this.scoreVal * 0.16);
    this.dirSign = Math.random() < 0.5 ? 1 : -1;
    this.spawnMoving();
  };

  StackGame.prototype.update = function (dt, t) {
    if (this.moving && !this.over) {
      var m = this.moving, range = 4.8;
      if (this.axis === 'x') {
        m.mesh.position.x += this.dirSign * this.speed * dt;
        if (m.mesh.position.x > range) { m.mesh.position.x = range; this.dirSign = -1; }
        if (m.mesh.position.x < -range) { m.mesh.position.x = -range; this.dirSign = 1; }
      } else {
        m.mesh.position.z += this.dirSign * this.speed * dt;
        if (m.mesh.position.z > range) { m.mesh.position.z = range; this.dirSign = -1; }
        if (m.mesh.position.z < -range) { m.mesh.position.z = -range; this.dirSign = 1; }
      }
    }
    for (var i = this.falling.length - 1; i >= 0; i--) {
      var f = this.falling[i];
      f.vy -= 16 * dt;
      f.mesh.position.y += f.vy * dt;
      f.mesh.rotation.z += f.spin * dt;
      if (f.mesh.position.y < -14) { this.scene.remove(f.mesh); this.falling.splice(i, 1); }
    }
    // カメラはタワーの高さに合わせてゆっくり上昇
    var targetY = Math.max(0, (this.layers.length - 4) * H);
    this.camTargetY += (targetY - this.camTargetY) * Math.min(1, dt * 3);
    this.camera.position.y = 6.5 + this.camTargetY;
    this.camera.lookAt(0, this.camTargetY + 0.4, 0);
    this.decor.rotation.y = t * 0.02;
  };

  window.GAMES.stack = {
    title: 'ゆらゆらタワー', emoji: '🗼', desc: '動くブロックをタップで落として、空高く積み上げよう',
    howto: 'タイミングよくタップ！ はみ出た分は落ちちゃうよ',
    create: function (api) { return new StackGame(api); }
  };
})();
