/* ④ ぴかぴかキューブ — 3D Lights-Out: タップしたキューブと上下左右が反転。全部ピカピカ（点灯）にそろえよう */
(function () {
  'use strict';
  var SPACING = 1.04, SIZE = 0.94;

  function PuzzleGame(api) {
    GK.BaseGame.call(this, api, { top: '#232a55', bottom: '#7a5ea8', fogNear: 22, fogFar: 55 });
    var self = this;
    window.__puzzle = this; // 検証用フック

    this.level = 1;
    this.moves = 0;
    this.scoreVal = 0;
    this.n = 3;
    this.state = [];       // true=点灯
    this.cubes = [];       // メッシュ
    this.anims = [];       // {mesh, t, dur}
    this.genPresses = [];  // 生成時に押したマス（再現すれば解ける）
    this.lockT = 0;        // クリア演出中の入力ロック
    this.raycaster = new THREE.Raycaster();
    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    // 土台プレート
    this.plate = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.3, 4.6),
      GK.glassMat(GK.pastel(258, 40, 45), 0.55));
    this.plate.position.y = -0.45;
    this.plate.receiveShadow = true;
    this.scene.add(this.plate);
    // 周りの星飾り
    var sGeo = new THREE.OctahedronGeometry(0.14);
    var sMat = GK.stdMat(new THREE.Color('#ffe9f6'), 0.5);
    for (var i = 0; i < 22; i++) {
      var st = new THREE.Mesh(sGeo, sMat);
      var a = i / 22 * Math.PI * 2;
      st.position.set(Math.cos(a) * (4.5 + Math.random() * 2.5), -1 + Math.random() * 4.5, Math.sin(a) * (4.5 + Math.random() * 2.5));
      this.scene.add(st);
    }

    this.cubeGeo = new THREE.BoxGeometry(SIZE, SIZE, SIZE);
    this.setupLevel();
    this.placeCamera();

    this.listen(this.canvas, 'pointerdown', function (e) {
      e.preventDefault();
      self.tapAt(e.clientX, e.clientY);
    }, { passive: false });

    this.startLoop(function (dt, t) { self.update(dt, t); });
  }
  PuzzleGame.prototype = Object.create(GK.BaseGame.prototype);
  PuzzleGame.prototype.constructor = PuzzleGame;

  PuzzleGame.prototype.placeCamera = function () {
    var k = this.n === 4 ? 1.22 : 1.0;
    this.camera.position.set(0, 6.4 * k, 7.2 * k);
    this.camera.lookAt(0, -0.2, 0);
    var s = this.n === 4 ? 5.5 : 4.6;
    this.plate.scale.set(s / 4.6, 1, s / 4.6);
  };

  PuzzleGame.prototype.setupLevel = function () {
    var self = this;
    this.n = this.level >= 3 ? 4 : 3;
    this.moves = 0;
    this.lockT = 0;
    this.anims = [];
    // 既存キューブを掃除
    for (var ci = this.cubes.length - 1; ci >= 0; ci--) {
      this.boardGroup.remove(this.cubes[ci]);
    }
    this.cubes = [];
    var total = this.n * this.n;
    this.state = [];
    for (var i = 0; i < total; i++) this.state.push(true); // 解けた状態（全点灯）から生成
    // 解けた状態にランダムな反転を加えて問題を作る（＝必ず解ける）
    var presses = this.level <= 2 ? 4 + this.level : 7 + this.level;
    this.genPresses = [];
    var guard = 0;
    while (guard++ < 60) {
      this.genPresses = [];
      for (var s2 = 0; s2 < total; s2++) this.state[s2] = true;
      for (var p = 0; p < presses; p++) {
        var idx = Math.floor(Math.random() * total);
        this.genPresses.push(idx);
        this.applyFlip(idx, true);
      }
      if (!this.isSolved() && this.darkCount() >= Math.ceil(total * 0.3)) break;
    }
    // キューブ生成
    for (var r = 0; r < this.n; r++) {
      for (var c = 0; c < this.n; c++) {
        var idx2 = r * this.n + c;
        var hue = 190 + (r * this.n + c) * (120 / Math.max(1, total - 1));
        var mesh = new THREE.Mesh(this.cubeGeo, new THREE.MeshPhysicalMaterial({
          color: GK.pastel(hue, 70, 62), roughness: 0.15, clearcoat: 0.9,
          transparent: true, opacity: 0.96,
          emissive: GK.pastel(hue, 85, 45), emissiveIntensity: 0.8
        }));
        mesh.position.set((c - (this.n - 1) / 2) * SPACING, 0.35, (r - (this.n - 1) / 2) * SPACING);
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.userData.idx = idx2;
        mesh.userData.hue = hue;
        this.boardGroup.add(mesh);
        this.cubes.push(mesh);
        this.paintCube(idx2, false);
      }
    }
    this.placeCamera();
    this.updateSub();
    this.api.setScore(this.scoreVal);
  };

  // idx と上下左右の state を反転（silent=true でアニメなし）
  PuzzleGame.prototype.applyFlip = function (idx, silent) {
    var n = this.n, r = Math.floor(idx / n), c = idx % n;
    var targets = [idx];
    if (r > 0) targets.push(idx - n);
    if (r < n - 1) targets.push(idx + n);
    if (c > 0) targets.push(idx - 1);
    if (c < n - 1) targets.push(idx + 1);
    for (var i = 0; i < targets.length; i++) {
      var ti = targets[i];
      this.state[ti] = !this.state[ti];
      if (!silent) {
        this.paintCube(ti, true);
        this.anims.push({ mesh: this.cubes[ti], t: 0, dur: 0.28 });
      }
    }
    return targets;
  };

  PuzzleGame.prototype.paintCube = function (idx, animate) {
    var mesh = this.cubes[idx];
    if (!mesh) return;
    var lit = this.state[idx];
    var hue = mesh.userData.hue;
    if (lit) {
      mesh.material.color.copy(GK.pastel(hue, 70, 64));
      mesh.material.emissive.copy(GK.pastel(hue, 85, 45));
      mesh.material.emissiveIntensity = 0.85;
      mesh.material.opacity = 0.97;
      mesh.position.y = 0.42;
    } else {
      mesh.material.color.copy(GK.pastel(235, 25, 26));
      mesh.material.emissive.copy(GK.pastel(235, 30, 12));
      mesh.material.emissiveIntensity = 0.12;
      mesh.material.opacity = 0.9;
      mesh.position.y = 0.3;
    }
    if (!animate) mesh.rotation.x = 0;
  };

  PuzzleGame.prototype.darkCount = function () {
    var d = 0;
    for (var i = 0; i < this.state.length; i++) if (!this.state[i]) d++;
    return d;
  };
  PuzzleGame.prototype.isSolved = function () { return this.darkCount() === 0; };

  PuzzleGame.prototype.updateSub = function () {
    this.api.setSub('💡 レベル ' + this.level + '（' + this.n + '×' + this.n + '）　手数 ' + this.moves + '　あと ' + this.darkCount() + ' 個で全点灯！');
  };

  PuzzleGame.prototype.press = function (idx) {
    if (this.over || this.lockT > 0) return;
    this.moves++;
    this.applyFlip(idx, false);
    GK.SFX.play('flip');
    this.updateSub();
    if (this.isSolved()) this.onClear();
  };

  PuzzleGame.prototype.onClear = function () {
    var bonus = Math.max(20, this.level * 40 - this.moves * 2);
    this.scoreVal += bonus;
    this.api.setScore(this.scoreVal);
    GK.setBest('puzzle', this.scoreVal); // レベルクリアごとにベストを保存
    GK.SFX.play('clear');
    for (var i = 0; i < this.cubes.length; i++) {
      this.addBurst(this.cubes[i].position.clone().add(new THREE.Vector3(0, 0.6, 0)), GK.pastel(this.cubes[i].userData.hue, 80, 70), 5, 2.2);
    }
    this.api.setSub('🎉 レベル ' + this.level + ' クリア！ +' + bonus + '点　次のレベルへ…');
    this.lockT = 1.4;
    this.level++;
  };

  PuzzleGame.prototype.tapAt = function (clientX, clientY) {
    if (this.lockT > 0) return;
    var rect = this.canvas.getBoundingClientRect();
    var nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    var ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    var hits = this.raycaster.intersectObjects(this.cubes);
    if (hits.length) this.press(hits[0].object.userData.idx);
  };

  PuzzleGame.prototype.update = function (dt, t) {
    if (this.lockT > 0) {
      this.lockT -= dt;
      if (this.lockT <= 0) this.setupLevel();
    }
    // フリップアニメーション（X軸に1回転しながら戻る）
    for (var i = this.anims.length - 1; i >= 0; i--) {
      var a = this.anims[i];
      a.t += dt;
      var k = Math.min(1, a.t / a.dur);
      a.mesh.rotation.x = Math.sin(k * Math.PI) * 1.2;
      a.mesh.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.12);
      if (k >= 1) { a.mesh.rotation.x = 0; a.mesh.scale.setScalar(1); this.anims.splice(i, 1); }
    }
    // 点灯キューブのやさしい脈動
    for (var j = 0; j < this.cubes.length; j++) {
      if (this.state[j]) this.cubes[j].material.emissiveIntensity = 0.78 + Math.sin(t * 2.4 + j * 0.7) * 0.14;
    }
    this.boardGroup.rotation.y = Math.sin(t * 0.25) * 0.03;
  };

  /* ---- 検証用フック ---- */
  PuzzleGame.prototype.debugSolve = function () {
    // 生成時の反転を同じ順で再現すると解けた状態に戻る（反転は可逆）
    var seq = this.genPresses.slice();
    for (var i = 0; i < seq.length; i++) this.press(seq[i]);
  };
  PuzzleGame.prototype.destroy = function () {
    GK.BaseGame.prototype.destroy.call(this);
    GK.setBest('puzzle', this.scoreVal);
  };

  window.GAMES.puzzle = {
    title: 'ぴかぴかキューブ', emoji: '🧩', desc: 'タップで自分と上下左右が反転。全部ピカピカにそろえるパズル',
    howto: 'キューブをタップすると自分と上下左右が反転！全部ピカピカ（点灯）にそろえればクリア',
    create: function (api) { return new PuzzleGame(api); }
  };
})();
