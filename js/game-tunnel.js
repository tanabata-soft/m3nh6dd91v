/* ③ NEON TUNNEL — ネオントンネル: タップで色を変えて、同色ゲートだけをくぐる */
(function () {
  'use strict';
  var COLORS = [
    { name: 'ピンク', hex: '#ff6ec7', three: new THREE.Color('#ff6ec7') },
    { name: 'みずいろ', hex: '#4fc3ff', three: new THREE.Color('#4fc3ff') },
    { name: 'きいろ', hex: '#ffd94f', three: new THREE.Color('#ffd94f') },
    { name: 'みどり', hex: '#6effa0', three: new THREE.Color('#6effa0') }
  ];
  var GATE_GAP = 11;

  function TunnelGame(api) {
    GK.BaseGame.call(this, api, { top: '#0b0e26', bottom: '#241243', fogNear: 10, fogFar: 42 });
    var self = this;
    this.scene.background = new THREE.Color('#0b0e26');
    this.colorIdx = 0;
    this.scoreVal = 0;
    this.speed = 9;
    this.dist = 0;
    this.nextGateAt = GATE_GAP;
    this.gates = [];
    this.rings = [];
    this.dead = false;

    // プレイヤー：光る球
    this.ballMat = new THREE.MeshStandardMaterial({ color: COLORS[0].three, emissive: COLORS[0].three, emissiveIntensity: 1.1, roughness: 0.25 });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 18), this.ballMat);
    this.ball.position.set(0, 0, 0);
    this.scene.add(this.ball);
    var glow = new THREE.PointLight(COLORS[0].three, 12, 12);
    glow.position.set(0, 0, 1);
    this.ball.add(glow);
    this.glow = glow;

    // トンネルのリング（繰り返し進む）
    var ringGeo = new THREE.TorusGeometry(3.4, 0.07, 10, 40);
    for (var i = 0; i < 14; i++) {
      var rm = new THREE.MeshStandardMaterial({ color: GK.pastel(230 + i * 8, 70, 55), emissive: GK.pastel(230 + i * 8, 80, 35), emissiveIntensity: 0.55, roughness: 0.4 });
      var ring = new THREE.Mesh(ringGeo, rm);
      ring.position.z = -i * 4;
      this.scene.add(ring);
      this.rings.push(ring);
    }
    // 床のグリッド感：細い光のライン
    var lineGeo = new THREE.BoxGeometry(0.05, 0.05, 56);
    [-2.4, -1.2, 0, 1.2, 2.4].forEach(function (x, i2) {
      var lm = new THREE.MeshStandardMaterial({ color: GK.pastel(190 + i2 * 20, 80, 55), emissive: GK.pastel(190 + i2 * 20, 85, 32), emissiveIntensity: 0.5 });
      var line = new THREE.Mesh(lineGeo, lm);
      line.position.set(x, -2.6, -26);
      self.scene.add(line);
    });

    this.camera.position.set(0, 0.4, 4.6);
    this.camera.lookAt(0, 0, -6);
    this.updateSub();

    this.listen(this.canvas, 'pointerdown', function (e) {
      e.preventDefault();
      self.colorIdx = (self.colorIdx + 1) % COLORS.length;
      self.ballMat.color.copy(COLORS[self.colorIdx].three);
      self.ballMat.emissive.copy(COLORS[self.colorIdx].three);
      self.glow.color.copy(COLORS[self.colorIdx].three);
      GK.SFX.play('switch');
      self.updateSub();
    }, { passive: false });

    this.startLoop(function (dt, t) { self.update(dt, t); });
  }
  TunnelGame.prototype = Object.create(GK.BaseGame.prototype);
  TunnelGame.prototype.constructor = TunnelGame;

  TunnelGame.prototype.updateSub = function () {
    this.api.setSub('いまの色： ' + COLORS[this.colorIdx].name + '（タップで色変更）');
  };

  TunnelGame.prototype.spawnGate = function (z) {
    var ci = Math.floor(Math.random() * COLORS.length);
    var c = COLORS[ci];
    var grp = new THREE.Group();
    // ゲート：色付きの四角い枠（くぐる部分は空いている）
    var mat = new THREE.MeshStandardMaterial({ color: c.three, emissive: c.three, emissiveIntensity: 0.9, roughness: 0.3 });
    var barGeoH = new THREE.BoxGeometry(4.6, 0.42, 0.3);
    var barGeoV = new THREE.BoxGeometry(0.42, 4.6, 0.3);
    var top = new THREE.Mesh(barGeoH, mat); top.position.y = 2.1;
    var bot = new THREE.Mesh(barGeoH, mat); bot.position.y = -2.1;
    var lef = new THREE.Mesh(barGeoV, mat); lef.position.x = -2.1;
    var rig = new THREE.Mesh(barGeoV, mat); rig.position.x = 2.1;
    grp.add(top); grp.add(bot); grp.add(lef); grp.add(rig);
    grp.position.z = z;
    this.scene.add(grp);
    this.gates.push({ grp: grp, colorIdx: ci, passed: false });
  };

  TunnelGame.prototype.update = function (dt, t) {
    var dz = this.speed * dt;
    this.dist += dz;
    this.ball.rotation.x -= dt * 3;
    this.ball.position.y = Math.sin(t * 2.4) * 0.16;
    this.ball.scale.setScalar(1 + Math.sin(t * 6) * 0.04);

    // リングを手前に流す
    for (var i = 0; i < this.rings.length; i++) {
      var r = this.rings[i];
      r.position.z += dz;
      r.rotation.z += dt * 0.25;
      if (r.position.z > 5) r.position.z -= 14 * 4;
    }
    // ゲート生成
    if (this.dist >= this.nextGateAt) {
      this.spawnGate(-46);
      this.nextGateAt += GATE_GAP;
    }
    // ゲート移動と判定
    for (var j = this.gates.length - 1; j >= 0; j--) {
      var g = this.gates[j];
      g.grp.position.z += dz;
      g.grp.rotation.z = Math.sin(t * 1.4 + j) * 0.1;
      if (!g.passed && g.grp.position.z >= 0.4) {
        g.passed = true;
        if (g.colorIdx === this.colorIdx) {
          this.scoreVal++;
          this.speed = Math.min(22, this.speed + 0.45);
          this.api.setScore(this.scoreVal);
          GK.SFX.play('gem');
          this.addBurst(new THREE.Vector3(0, 0, -0.5), COLORS[g.colorIdx].three, 12, 2.6);
        } else {
          GK.SFX.play('fall');
          this.addBurst(new THREE.Vector3(0, 0, 0), new THREE.Color('#ffffff'), 18, 3.4);
          this.ball.visible = false;
          this.finish(this.scoreVal);
          return;
        }
      }
      if (g.grp.position.z > 7) {
        this.scene.remove(g.grp);
        this.gates.splice(j, 1);
      }
    }
    // カメラの微振動で疾走感
    this.camera.position.x = Math.sin(t * 1.7) * 0.07;
    this.camera.position.y = 0.4 + Math.cos(t * 2.1) * 0.05;
    this.camera.lookAt(0, 0, -6);
  };

  window.GAMES.tunnel = {
    title: 'ネオントンネル', emoji: '🌈', desc: 'タップで色を変えて、同じ色のゲートだけをくぐり抜けろ',
    howto: 'タップで自分の色が変わる。ゲートと同じ色でくぐってね！',
    create: function (api) { return new TunnelGame(api); }
  };
})();
