/* ⑤ CRYSTAL BREAK — クリスタルブレイク: 3Dブロック崩し＋落ちてくるパワーアップアイテム */
(function () {
  'use strict';
  var W = 7.2;         // フィールド幅（x: -W/2..W/2）
  var TOP = 7.6, BOT = -5.2;
  var COLS = 6, ROWS = 4;
  var DROP_RATE = 0.36;
  var LONG_TIME = 20, LASER_TIME = 15, LONG_W = 3.0, BASE_W = 1.9;
  var ITEM_DEFS = {
    multi: { color: '#ffd166', label: '✖3 マルチボール' },
    long: { color: '#6bf178', label: '↔ ロングバー' },
    laser: { color: '#ff5d8f', label: '🔫 レーザー' }
  };
  var ITEM_TYPES = ['multi', 'long', 'laser'];

  function BreakGame(api) {
    GK.BaseGame.call(this, api, { top: '#1a1440', bottom: '#5a3a78', fogNear: 20, fogFar: 48 });
    var self = this;
    window.__break = this; // 検証用フック
    this.scoreVal = 0; this.lives = 3; this.wave = 1;
    this.blocks = [];
    this.balls = [];       // {mesh, vx, vy}
    this.items = [];       // {mesh, type}
    this.bullets = [];     // {mesh}
    this.serving = true;
    this.paddleX = 0; this.targetX = 0;
    this.paddleW = BASE_W;
    this.longT = 0; this.laserT = 0;
    this.shotCd = 0;

    // 壁と床（ガラス）
    var wallMat = GK.glassMat(GK.pastel(255, 45, 55), 0.5);
    var wallGeo = new THREE.BoxGeometry(0.3, TOP - BOT + 1, 0.8);
    [-W / 2 - 0.15, W / 2 + 0.15].forEach(function (x) {
      var w = new THREE.Mesh(wallGeo, wallMat);
      w.position.set(x, (TOP + BOT) / 2, 0);
      self.scene.add(w);
    });
    var topWall = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, 0.3, 0.8), wallMat);
    topWall.position.set(0, TOP + 0.15, 0);
    this.scene.add(topWall);
    var floor = new THREE.Mesh(new THREE.BoxGeometry(W + 2, 0.3, 6), GK.glassMat(GK.pastel(230, 40, 40), 0.55));
    floor.position.set(0, BOT - 1.2, 0.8);
    floor.receiveShadow = true;
    this.scene.add(floor);
    var starGeo = new THREE.SphereGeometry(0.06, 6, 6);
    var starMat = GK.stdMat(new THREE.Color('#cfd8ff'), 0.6);
    for (var i = 0; i < 40; i++) {
      var s = new THREE.Mesh(starGeo, starMat);
      s.position.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 16 + 1, -3 - Math.random() * 5);
      this.scene.add(s);
    }

    // パドル
    this.paddle = new THREE.Mesh(new THREE.BoxGeometry(BASE_W, 0.34, 0.7),
      new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#a8e6ff'), roughness: 0.15, clearcoat: 1 }));
    this.paddle.position.set(0, BOT + 0.4, 0);
    this.paddle.castShadow = true;
    this.scene.add(this.paddle);
    // レーザー砲（レーザー時のみ表示）
    this.cannons = [];
    var cannonGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.42, 10);
    var cannonMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#ff5d8f'), emissive: new THREE.Color('#ff2e63'), emissiveIntensity: 0.6, roughness: 0.3 });
    [-1, 1].forEach(function (sgn) {
      var cn = new THREE.Mesh(cannonGeo, cannonMat);
      cn.visible = false;
      self.scene.add(cn);
      self.cannons.push({ mesh: cn, sgn: sgn });
    });

    this.ballGeo = new THREE.SphereGeometry(0.27, 20, 14);
    this.ballMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#fff3b0'), emissive: new THREE.Color('#ffca3a'), emissiveIntensity: 0.55, roughness: 0.25 });
    this.spawnBall(true);
    this.buildWave();
    this.camera.position.set(0, 0.8, 17.5);
    this.camera.lookAt(0, 1.0, 0);
    this.updateSub();

    function moveTo(clientX) {
      var rect = self.canvas.getBoundingClientRect();
      var nx = (clientX - rect.left) / rect.width;
      self.targetX = (nx - 0.5) * 8.6;
    }
    this.listen(this.canvas, 'pointerdown', function (e) {
      e.preventDefault(); moveTo(e.clientX);
      if (self.serving) self.launch();        // 待機中ボールがある時だけ発射
      else if (self.laserT > 0) self.shoot();  // それ以外でレーザー中なら射撃
    }, { passive: false });
    this.listen(this.canvas, 'pointermove', function (e) { if (e.buttons || e.pointerType === 'touch') moveTo(e.clientX); });

    this.startLoop(function (dt, t) { self.update(dt, t); });
  }
  BreakGame.prototype = Object.create(GK.BaseGame.prototype);
  BreakGame.prototype.constructor = BreakGame;

  BreakGame.prototype.updateSub = function () {
    var parts = ['❤ '.repeat(Math.max(0, this.lives)) + '　WAVE ' + this.wave];
    if (this.longT > 0) parts.push('↔ロング ' + Math.ceil(this.longT) + 's');
    if (this.laserT > 0) parts.push('🔫レーザー ' + Math.ceil(this.laserT) + 's（タップで発射）');
    if (this.serving) parts.push('タップで発射');
    this.api.setSub(parts.join('　'));
  };

  /* ---------- ボール ---------- */
  BreakGame.prototype.spawnBall = function (serving) {
    var mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
    mesh.castShadow = true;
    mesh.position.set(this.paddle.position.x, BOT + 0.95, 0);
    this.scene.add(mesh);
    var b = { mesh: mesh, vx: 0, vy: 0 };
    this.balls.push(b);
    if (serving) this.serving = true;
    return b;
  };
  BreakGame.prototype.removeBall = function (b) {
    this.scene.remove(b.mesh);
    this.balls.splice(this.balls.indexOf(b), 1);
  };
  BreakGame.prototype.resetServe = function () {
    while (this.balls.length) this.removeBall(this.balls[0]);
    this.longT = 0; this.laserT = 0;
    this.setPaddleW(BASE_W);
    this.spawnBall(true);
    this.updateSub();
  };
  BreakGame.prototype.launch = function () {
    if (!this.serving || !this.balls.length) return;
    this.serving = false;
    var sp = 6.4 + this.wave * 0.5;
    var ang = (Math.random() * 0.5 - 0.25);
    this.balls[0].vx = Math.sin(ang) * sp;
    this.balls[0].vy = Math.cos(ang) * sp;
    GK.SFX.play('start');
    this.updateSub();
  };

  /* ---------- パドル幅 ---------- */
  BreakGame.prototype.setPaddleW = function (w) {
    this.paddleW = w;
    this.paddle.scale.x = w / BASE_W;
  };

  /* ---------- アイテム ---------- */
  BreakGame.prototype.spawnItem = function (type, x, y) {
    var def = ITEM_DEFS[type];
    var grp = new THREE.Group();
    var cap = new THREE.Mesh(new THREE.CapsuleGeometry(0.23, 0.34, 4, 12),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(def.color), emissive: new THREE.Color(def.color), emissiveIntensity: 0.45, roughness: 0.25 }));
    cap.castShadow = true;
    grp.add(cap);
    // アイコン風の白い目印
    var markMat = GK.stdMat(new THREE.Color('#ffffff'), 0.3);
    if (type === 'multi') {
      [-0.16, 0.16].forEach(function (dx) {
        var dot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), markMat);
        dot.position.set(dx, 0, 0.22);
        grp.add(dot);
      });
    } else if (type === 'long') {
      var bar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.06), markMat);
      bar.position.set(0, 0, 0.24);
      grp.add(bar);
    } else {
      var tri = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.3, 4), markMat);
      tri.position.set(0, 0.02, 0.24);
      grp.add(tri);
    }
    grp.position.set(x, y, 0);
    this.scene.add(grp);
    this.items.push({ mesh: grp, type: type });
  };
  BreakGame.prototype.maybeDrop = function (pos) {
    if (Math.random() >= DROP_RATE) return;
    var type = ITEM_TYPES[Math.floor(Math.random() * ITEM_TYPES.length)];
    this.spawnItem(type, pos.x, pos.y);
  };
  BreakGame.prototype.activateItem = function (type) {
    GK.SFX.play('power');
    if (type === 'multi') {
      var src = this.balls.slice();
      if (this.serving || !src.length) {
        // 待機中ならパドルから2球を直接打ち出す
        for (var i = 0; i < 2; i++) {
          var nb = this.spawnBall(false);
          nb.mesh.position.set(this.paddle.position.x, BOT + 0.95, 0);
          var a = i === 0 ? -0.55 : 0.55;
          nb.vx = Math.sin(a) * 7; nb.vy = Math.cos(a) * 7;
        }
        if (this.serving && this.balls.length > 2) { /* 待機ボールは残す */ }
      } else {
        for (var j = 0; j < src.length; j++) {
          if (this.balls.length >= 6) break;
          var s = src[j];
          var sp = Math.max(5, Math.hypot(s.vx, s.vy));
          for (var k = 0; k < 2; k++) {
            if (this.balls.length >= 6) break;
            var baseAng = Math.atan2(s.vx, s.vy);
            var na = baseAng + (k === 0 ? 0.55 : -0.55);
            var cb = this.spawnBall(false);
            cb.mesh.position.copy(s.mesh.position);
            cb.vx = Math.sin(na) * sp; cb.vy = Math.cos(na) * sp;
          }
        }
      }
    } else if (type === 'long') {
      this.longT = LONG_TIME;
      this.setPaddleW(LONG_W);
    } else if (type === 'laser') {
      this.laserT = LASER_TIME;
    }
    this.api.setSub('🎁 ' + ITEM_DEFS[type].label + '！');
    var self = this;
    setTimeout(function () { self.updateSub(); }, 900);
    this.updateSubSoon = true;
  };

  /* ---------- レーザー ---------- */
  BreakGame.prototype.shoot = function () {
    if (this.laserT <= 0 || this.shotCd > 0) return;
    this.shotCd = 0.16;
    var self = this;
    [-1, 1].forEach(function (sgn) {
      var mesh = new THREE.Mesh(self.bulletGeo(), new THREE.MeshStandardMaterial({
        color: new THREE.Color('#ffe66d'), emissive: new THREE.Color('#ff9f1c'), emissiveIntensity: 1.4, roughness: 0.2
      }));
      mesh.position.set(self.paddle.position.x + sgn * self.paddleW * 0.42, BOT + 0.85, 0);
      self.scene.add(mesh);
      self.bullets.push({ mesh: mesh });
    });
    GK.SFX.play('laser');
  };
  BreakGame.prototype._bulletGeo = null;
  BreakGame.prototype.bulletGeo = function () {
    if (!this._bulletGeo) this._bulletGeo = new THREE.BoxGeometry(0.11, 0.5, 0.11);
    return this._bulletGeo;
  };

  /* ---------- ウェーブ ---------- */
  BreakGame.prototype.buildWave = function () {
    var self = this;
    this.blocks.forEach(function (b) { self.scene.remove(b.mesh); });
    this.blocks = [];
    var bw = W / COLS - 0.22, bh = 0.72;
    var geo = new THREE.BoxGeometry(bw, bh, 0.85);
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        var hue = 300 - r * 32 + c * 6;
        var mesh = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({
          color: GK.pastel(hue, 72, 64), roughness: 0.12, clearcoat: 0.9,
          transparent: true, opacity: 0.94, emissive: GK.pastel(hue, 80, 30), emissiveIntensity: 0.35
        }));
        mesh.position.set(-W / 2 + (c + 0.5) * (W / COLS), TOP - 1.1 - r * (bh + 0.28), 0);
        mesh.castShadow = true;
        this.scene.add(mesh);
        this.blocks.push({ mesh: mesh, alive: true, w: bw, h: bh });
      }
    }
  };

  BreakGame.prototype.killBlock = function (b) {
    if (!b.alive) return;
    b.alive = false;
    var pos = b.mesh.position.clone();
    this.scene.remove(b.mesh);
    this.scoreVal += 10;
    this.api.setScore(this.scoreVal);
    GK.SFX.play('break');
    this.addBurst(pos, GK.pastel(300, 70, 65), 8, 2.2);
    this.maybeDrop(pos);
    if (this.blocks.every(function (x) { return !x.alive; })) {
      this.wave++;
      this.scoreVal += 100;
      this.api.setScore(this.scoreVal);
      GK.SFX.play('clear');
      this.buildWave();
      if (!this.serving && !this.balls.length) this.resetServe();
      this.updateSub();
    }
  };

  BreakGame.prototype.update = function (dt, t) {
    // パワーアップ残り時間
    if (this.longT > 0) { this.longT -= dt; if (this.longT <= 0) { this.longT = 0; this.setPaddleW(BASE_W); } }
    if (this.laserT > 0) { this.laserT -= dt; if (this.laserT <= 0) this.laserT = 0; }
    if (this.shotCd > 0) this.shotCd -= dt;
    var showCannons = this.laserT > 0;
    for (var ci = 0; ci < this.cannons.length; ci++) {
      var cn = this.cannons[ci];
      cn.mesh.visible = showCannons;
      cn.mesh.position.set(this.paddle.position.x + cn.sgn * this.paddleW * 0.42, BOT + 0.72, 0);
    }
    if (this.longT > 0 || this.laserT > 0 || this.serving) this.updateSub();

    // パドル追従（幅に応じて制限）
    var half = this.paddleW / 2;
    var lim = W / 2 - half;
    this.targetX = Math.max(-W / 2 - 0.6, Math.min(W / 2 + 0.6, this.targetX));
    this.paddleX += (this.targetX - this.paddleX) * Math.min(1, dt * 18);
    this.paddle.position.x = Math.max(-lim, Math.min(lim, this.paddleX));
    this.paddle.rotation.z = (this.targetX - this.paddleX) * -0.06;

    // アイテム落下
    for (var ii = this.items.length - 1; ii >= 0; ii--) {
      var it = this.items[ii];
      it.mesh.position.y -= 2.7 * dt;
      it.mesh.rotation.y += dt * 3.5;
      var ip = it.mesh.position;
      if (Math.abs(ip.y - (BOT + 0.4)) < 0.45 && Math.abs(ip.x - this.paddle.position.x) <= half + 0.32) {
        this.scene.remove(it.mesh);
        this.items.splice(ii, 1);
        this.activateItem(it.type);
        continue;
      }
      if (ip.y < BOT - 0.8) { this.scene.remove(it.mesh); this.items.splice(ii, 1); }
    }

    // 弾
    for (var bi = this.bullets.length - 1; bi >= 0; bi--) {
      var bl = this.bullets[bi];
      bl.mesh.position.y += 15 * dt;
      var bp2 = bl.mesh.position;
      var hit = false;
      for (var bj = 0; bj < this.blocks.length; bj++) {
        var bb = this.blocks[bj];
        if (!bb.alive) continue;
        var bm = bb.mesh.position;
        if (Math.abs(bp2.x - bm.x) < bb.w / 2 + 0.08 && Math.abs(bp2.y - bm.y) < bb.h / 2 + 0.28) {
          this.killBlock(bb); hit = true; break;
        }
      }
      if (hit || bp2.y > TOP + 0.4) { this.scene.remove(bl.mesh); this.bullets.splice(bi, 1); }
    }

    // ボール
    for (var i = this.balls.length - 1; i >= 0; i--) {
      var b = this.balls[i];
      var bp = b.mesh.position;
      if (this.serving && i === 0) { bp.set(this.paddle.position.x, BOT + 0.95, 0); continue; }
      bp.x += b.vx * dt;
      bp.y += b.vy * dt;
      if (bp.x < -W / 2 + 0.27) { bp.x = -W / 2 + 0.27; b.vx = Math.abs(b.vx); GK.SFX.play('bounce'); }
      if (bp.x > W / 2 - 0.27) { bp.x = W / 2 - 0.27; b.vx = -Math.abs(b.vx); GK.SFX.play('bounce'); }
      if (bp.y > TOP - 0.27) { bp.y = TOP - 0.27; b.vy = -Math.abs(b.vy); GK.SFX.play('bounce'); }
      var py = BOT + 0.4;
      if (b.vy < 0 && bp.y - 0.27 <= py + 0.17 && bp.y > py - 0.4 && Math.abs(bp.x - this.paddle.position.x) <= half + 0.27) {
        var off = (bp.x - this.paddle.position.x) / (half + 0.27);
        var sp = Math.min(10.5, Math.hypot(b.vx, b.vy) * 1.015);
        var ang = off * 1.05;
        b.vx = Math.sin(ang) * sp;
        b.vy = Math.cos(ang) * sp;
        bp.y = py + 0.45;
        GK.SFX.play('bounce');
      }
      if (bp.y < BOT - 0.6) {
        this.removeBall(b);
        GK.SFX.play('fall');
        if (!this.balls.length) {
          this.lives--;
          this.updateSub();
          if (this.lives <= 0) { this.finish(this.scoreVal); return; }
          this.resetServe();
        }
        continue;
      }
      // ブロック衝突
      for (var j = 0; j < this.blocks.length; j++) {
        var blk = this.blocks[j];
        if (!blk.alive) continue;
        var m = blk.mesh.position;
        var dx = bp.x - m.x, dy = bp.y - m.y;
        if (Math.abs(dx) < blk.w / 2 + 0.27 && Math.abs(dy) < blk.h / 2 + 0.27) {
          var penX = blk.w / 2 + 0.27 - Math.abs(dx), penY = blk.h / 2 + 0.27 - Math.abs(dy);
          if (penX < penY) b.vx = dx > 0 ? Math.abs(b.vx) : -Math.abs(b.vx);
          else b.vy = dy > 0 ? Math.abs(b.vy) : -Math.abs(b.vy);
          this.killBlock(blk);
          break;
        }
      }
      b.mesh.rotation.x += dt * 4; b.mesh.rotation.y += dt * 3;
    }
  };

  /* ---- 検証用フック ---- */
  BreakGame.prototype.debugForceDrop = function (type) {
    this.spawnItem(type || 'multi', this.paddle.position.x, BOT + 3.2);
  };

  window.GAMES.break = {
    title: 'クリスタルブレイク', emoji: '💎', desc: 'ボールを跳ね返してブロックを壊そう。アイテムでパワーアップ！',
    howto: 'ドラッグでパドル移動、タップで発射。落ちてくるアイテムを取ると、ボール増加／バー延長／レーザーでパワーアップ！',
    create: function (api) { return new BreakGame(api); }
  };
})();
