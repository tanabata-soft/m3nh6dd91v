/* ⑤ CRYSTAL BREAK — クリスタルブレイク: ドラッグでパドルを動かす3Dブロック崩し */
(function () {
  'use strict';
  var W = 7.2;         // フィールド幅（x: -W/2..W/2）※縦画面でも両端が見える幅
  var TOP = 7.6, BOT = -5.2;
  var COLS = 6, ROWS = 4;

  function BreakGame(api) {
    GK.BaseGame.call(this, api, { top: '#1a1440', bottom: '#5a3a78', fogNear: 20, fogFar: 48 });
    var self = this;
    this.scoreVal = 0; this.lives = 3; this.wave = 1;
    this.blocks = [];
    this.serving = true; this.ballVX = 0; this.ballVY = 0;
    this.paddleX = 0; this.targetX = 0;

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
    // 背景の星屑
    var starGeo = new THREE.SphereGeometry(0.06, 6, 6);
    var starMat = GK.stdMat(new THREE.Color('#cfd8ff'), 0.6);
    for (var i = 0; i < 40; i++) {
      var s = new THREE.Mesh(starGeo, starMat);
      s.position.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 16 + 1, -3 - Math.random() * 5);
      this.scene.add(s);
    }

    // パドル
    this.paddle = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.34, 0.7),
      new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#a8e6ff'), roughness: 0.15, clearcoat: 1 }));
    this.paddle.position.set(0, BOT + 0.4, 0);
    this.paddle.castShadow = true;
    this.scene.add(this.paddle);

    // ボール
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.27, 20, 14),
      new THREE.MeshStandardMaterial({ color: new THREE.Color('#fff3b0'), emissive: new THREE.Color('#ffca3a'), emissiveIntensity: 0.55, roughness: 0.25 }));
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    this.resetBall();

    this.buildWave();
    this.camera.position.set(0, 0.8, 17.5);
    this.camera.lookAt(0, 1.0, 0);
    this.updateSub();

    // ドラッグでパドル移動 / タップで発射
    function moveTo(clientX) {
      var rect = self.canvas.getBoundingClientRect();
      var nx = (clientX - rect.left) / rect.width; // 0..1
      // カメラ視野に合わせて画面→ワールド変換（概算で十分）
      self.targetX = (nx - 0.5) * 8.6;
    }
    this.listen(this.canvas, 'pointerdown', function (e) {
      e.preventDefault(); moveTo(e.clientX);
      if (self.serving) self.launch();
    }, { passive: false });
    this.listen(this.canvas, 'pointermove', function (e) { if (e.buttons || e.pointerType === 'touch') moveTo(e.clientX); });

    this.startLoop(function (dt, t) { self.update(dt, t); });
  }
  BreakGame.prototype = Object.create(GK.BaseGame.prototype);
  BreakGame.prototype.constructor = BreakGame;

  BreakGame.prototype.updateSub = function () {
    this.api.setSub('❤ '.repeat(Math.max(0, this.lives)) + '　WAVE ' + this.wave + (this.serving ? '　（タップで発射）' : ''));
  };

  BreakGame.prototype.resetBall = function () {
    this.serving = true;
    this.ball.position.set(this.paddleX, BOT + 0.95, 0);
    this.ballVX = 0; this.ballVY = 0;
    this.updateSub();
  };

  BreakGame.prototype.launch = function () {
    if (!this.serving) return;
    this.serving = false;
    var sp = 6.4 + this.wave * 0.5;
    var ang = (Math.random() * 0.5 - 0.25);
    this.ballVX = Math.sin(ang) * sp;
    this.ballVY = Math.cos(ang) * sp;
    GK.SFX.play('start');
    this.updateSub();
  };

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

  BreakGame.prototype.update = function (dt, t) {
    // パドル追従
    var lim = W / 2 - 0.95;
    this.targetX = Math.max(-lim - 0.8, Math.min(lim + 0.8, this.targetX));
    this.paddleX += (this.targetX - this.paddleX) * Math.min(1, dt * 18);
    this.paddle.position.x = Math.max(-lim, Math.min(lim, this.paddleX));
    this.paddle.rotation.z = (this.targetX - this.paddleX) * -0.06;

    var bp = this.ball.position;
    if (this.serving) {
      bp.set(this.paddle.position.x, BOT + 0.95, 0);
      return;
    }
    bp.x += this.ballVX * dt;
    bp.y += this.ballVY * dt;

    // 壁
    if (bp.x < -W / 2 + 0.27) { bp.x = -W / 2 + 0.27; this.ballVX = Math.abs(this.ballVX); GK.SFX.play('bounce'); }
    if (bp.x > W / 2 - 0.27) { bp.x = W / 2 - 0.27; this.ballVX = -Math.abs(this.ballVX); GK.SFX.play('bounce'); }
    if (bp.y > TOP - 0.27) { bp.y = TOP - 0.27; this.ballVY = -Math.abs(this.ballVY); GK.SFX.play('bounce'); }

    // パドル
    var py = BOT + 0.4;
    if (this.ballVY < 0 && bp.y - 0.27 <= py + 0.17 && bp.y > py - 0.4 && Math.abs(bp.x - this.paddle.position.x) <= 1.15) {
      var off = (bp.x - this.paddle.position.x) / 1.15;
      var sp = Math.min(10.5, Math.hypot(this.ballVX, this.ballVY) * 1.015);
      var ang = off * 1.05;
      this.ballVX = Math.sin(ang) * sp;
      this.ballVY = Math.cos(ang) * sp;
      bp.y = py + 0.45;
      GK.SFX.play('bounce');
    }

    // 落下
    if (bp.y < BOT - 0.6) {
      this.lives--;
      GK.SFX.play('fall');
      this.updateSub();
      if (this.lives <= 0) { this.finish(this.scoreVal); return; }
      this.resetBall();
      return;
    }

    // ブロック衝突（AABB・一番近いものだけ）
    for (var i = 0; i < this.blocks.length; i++) {
      var b = this.blocks[i];
      if (!b.alive) continue;
      var m = b.mesh.position;
      var dx = bp.x - m.x, dy = bp.y - m.y;
      if (Math.abs(dx) < b.w / 2 + 0.27 && Math.abs(dy) < b.h / 2 + 0.27) {
        b.alive = false;
        this.scene.remove(b.mesh);
        this.scoreVal += 10;
        this.api.setScore(this.scoreVal);
        GK.SFX.play('break');
        this.addBurst(m.clone(), GK.pastel(300, 70, 65), 8, 2.2);
        // 反射方向：侵入の浅い軸で反転
        var penX = b.w / 2 + 0.27 - Math.abs(dx), penY = b.h / 2 + 0.27 - Math.abs(dy);
        if (penX < penY) this.ballVX = dx > 0 ? Math.abs(this.ballVX) : -Math.abs(this.ballVX);
        else this.ballVY = dy > 0 ? Math.abs(this.ballVY) : -Math.abs(this.ballVY);
        break;
      }
    }
    if (this.blocks.every(function (x) { return !x.alive; })) {
      this.wave++;
      this.scoreVal += 100;
      this.api.setScore(this.scoreVal);
      GK.SFX.play('clear');
      this.buildWave();
      this.resetBall();
      this.updateSub();
    }
    // クリスタルのきらめき
    this.ball.rotation.x += dt * 4; this.ball.rotation.y += dt * 3;
  };

  window.GAMES.break = {
    title: 'クリスタルブレイク', emoji: '💎', desc: 'パドルでボールを跳ね返して、きらめくブロックを全部壊そう',
    howto: 'ドラッグでパドル移動、タップでボール発射。3回落としたら終了！',
    create: function (api) { return new BreakGame(api); }
  };
})();
