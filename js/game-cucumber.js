/* ③ きゅうり切り — CUCUMBER CUT: 流れる包丁をタップで落とし、お題の数に等分する */
(function () {
  'use strict';
  var L = 6.4;              // きゅうりの長さ（x: -L/2..L/2）
  var R = 0.8;              // 半径
  var ROUNDS = 3;           // 全ラウンド数（合計点がスコア）
  var PASS_TIME = 8.5;      // 包丁が左端→右端に流れる時間（秒）
  var CUT_ANIM = 0.3;       // 包丁の切り下ろしアニメ時間

  // 皮の縞模様テクスチャ（縦縞＝長さ方向の縞）
  function skinTexture() {
    var cv = document.createElement('canvas');
    cv.width = 256; cv.height = 64;
    var g = cv.getContext('2d');
    g.fillStyle = '#3f9e4d'; g.fillRect(0, 0, 256, 64);
    for (var x = 0; x < 256; x += 32) {
      g.fillStyle = '#57b768'; g.fillRect(x, 0, 13, 64);
      g.fillStyle = '#2f7d3c'; g.fillRect(x + 22, 0, 5, 64);
    }
    g.fillStyle = 'rgba(255,255,255,0.20)';
    for (var i = 0; i < 40; i++) g.fillRect(Math.random() * 256, Math.random() * 64, 2, 2);
    var tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function CukeGame(api) {
    GK.BaseGame.call(this, api, { top: '#274a3a', bottom: '#a8c69f', fogNear: 24, fogFar: 60 });
    var self = this;
    window.__cuke = this; // 検証用フック

    this.round = 1;
    this.totalScore = 0;
    this.roundScore = 0;
    this.targetN = 4;
    this.cuts = [];            // 切断位置 x の配列
    this.phase = 'ready';      // ready | cutting | judge | done
    this.phaseT = 0;
    this.knifeX = -L / 2 - 0.4;
    this.cutT = -1;            // 切り下ろしアニメ進行（-1=なし）
    this.judgePieces = null;

    // まな板
    var board = new THREE.Mesh(new THREE.BoxGeometry(L + 1.6, 0.35, 3.1),
      GK.stdMat(new THREE.Color('#c9a06a'), 0.8));
    board.position.y = -R - 0.18;
    board.receiveShadow = true;
    this.scene.add(board);
    // テーブル（ガラスの脚台）
    var table = new THREE.Mesh(new THREE.BoxGeometry(L + 3.4, 0.3, 5.2),
      GK.glassMat(GK.pastel(150, 30, 60), 0.5));
    table.position.y = -R - 0.55;
    table.receiveShadow = true;
    this.scene.add(table);
    // 背景の葉っぱ飾り
    var leafGeo = new THREE.SphereGeometry(0.5, 10, 8);
    var leafMat = GK.stdMat(new THREE.Color('#7fbf6a'), 0.8);
    for (var i = 0; i < 8; i++) {
      var leaf = new THREE.Mesh(leafGeo, leafMat);
      var a = i / 8 * Math.PI * 2;
      leaf.position.set(Math.cos(a) * 8.5, -4.2 - Math.random() * 2.5, -4.5 - Math.random() * 3);
      leaf.scale.set(1.5, 0.4, 0.8);
      leaf.rotation.y = a;
      this.scene.add(leaf);
    }

    // きゅうり素材
    this.skinTex = skinTexture();
    this.skinMat = new THREE.MeshStandardMaterial({ map: this.skinTex, roughness: 0.35, metalness: 0.02 });
    this.capMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#d9ecc3'), roughness: 0.55 });
    this.capMatEnd = new THREE.MeshStandardMaterial({ color: new THREE.Color('#b9d98f'), roughness: 0.55 });
    this.cukeGroup = new THREE.Group();
    this.scene.add(this.cukeGroup);

    // 包丁：刃（YZ面の薄い板）＋柄
    this.knife = new THREE.Group();
    var blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.85, 2.1),
      new THREE.MeshStandardMaterial({ color: new THREE.Color('#e8edf5'), roughness: 0.15, metalness: 0.85 }));
    blade.position.y = 0.4;
    blade.castShadow = true;
    this.knife.add(blade);
    var edge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.22, 2.1),
      new THREE.MeshStandardMaterial({ color: new THREE.Color('#ffffff'), roughness: 0.05, metalness: 0.9, emissive: new THREE.Color('#aaccff'), emissiveIntensity: 0.25 }));
    edge.position.y = -0.55;
    this.knife.add(edge);
    var handle = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 1.7, 12),
      GK.stdMat(new THREE.Color('#5a3a22'), 0.6));
    handle.rotation.x = Math.PI / 2;
    handle.position.y = 1.55;
    handle.castShadow = true;
    this.knife.add(handle);
    this.knife.position.set(this.knifeX, 2.35, 0);
    this.scene.add(this.knife);
    this.knifeBaseY = 2.35;

    this.camera.position.set(0, 7.3, 14.4);
    this.camera.lookAt(0, -0.1, 0);

    this.startRound();
    this.listen(this.canvas, 'pointerdown', function (e) { e.preventDefault(); self.tapCut(); }, { passive: false });
    this.startLoop(function (dt, t) { self.update(dt, t); });
  }
  CukeGame.prototype = Object.create(GK.BaseGame.prototype);
  CukeGame.prototype.constructor = CukeGame;

  CukeGame.prototype.startRound = function () {
    this.targetN = 3 + Math.floor(Math.random() * 6); // 3〜8
    this.cuts = [];
    this.roundScore = 0;
    this.judgePieces = null;
    this.knifeX = -L / 2 - 0.4;
    this.cutT = -1;
    this.phase = 'ready';
    this.phaseT = 0.9;
    this.buildPieces(null); // まるごと1本
    this.updateSub();
  };

  // cuts 配列（または null=未切断）から断片メッシュ群を再構築する
  CukeGame.prototype.buildPieces = function (cuts) {
    var self = this;
    while (this.cukeGroup.children.length) {
      var ch = this.cukeGroup.children.pop();
      this.cukeGroup.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
    }
    var bounds = [-L / 2].concat((cuts || []).slice().sort(function (a, b) { return a - b; })).concat([L / 2]);
    this.pieceMeshes = [];
    for (var i = 0; i < bounds.length - 1; i++) {
      var a = bounds[i], b = bounds[i + 1], len = b - a;
      if (len < 0.02) continue;
      var geo = new THREE.CylinderGeometry(R, R, len, 26, 1, false);
      var mesh = new THREE.Mesh(geo, [this.skinMat, this.capMat, this.capMat]);
      mesh.rotation.z = Math.PI / 2; // 軸をX方向へ
      mesh.position.set((a + b) / 2, 0, 0);
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.cukeGroup.add(mesh);
      this.pieceMeshes.push({ mesh: mesh, a: a, b: b, len: len, cx: (a + b) / 2 });
    }
    return this.pieceMeshes;
  };

  CukeGame.prototype.updateSub = function () {
    if (this.phase === 'judge') return;
    this.api.setSub('🥒 お題： ' + this.targetN + '等分　（ラウンド ' + this.round + '/' + ROUNDS + '）切った回数: ' + this.cuts.length + '/' + (this.targetN - 1));
  };

  CukeGame.prototype.tapCut = function () {
    if (this.over || this.phase !== 'cutting' || this.cutT >= 0) return;
    var x = this.knifeX;
    if (x < -L / 2 + 0.05 || x > L / 2 - 0.05) return;
    for (var i = 0; i < this.cuts.length; i++) {
      if (Math.abs(this.cuts[i] - x) < 0.16) return; // 近すぎる二度切り防止
    }
    this.cuts.push(x);
    this.cutT = 0;
    GK.SFX.play('cut');
    this.buildPieces(this.cuts);
    this.updateSub();
  };

  CukeGame.prototype.judge = function () {
    this.phase = 'judge';
    this.phaseT = 2.4;
    var pieces = this.buildPieces(this.cuts);
    this.judgePieces = pieces;
    var m = pieces.length;
    var mean = L / m;
    var sq = 0;
    pieces.forEach(function (p) { sq += (p.len - mean) * (p.len - mean); });
    var std = Math.sqrt(sq / m);
    var cv = mean > 0 ? std / mean : 1;
    var score = Math.max(0, 100 * (1 - cv * 2.2));
    if (m !== this.targetN) score *= Math.max(0.15, 1 - 0.28 * Math.abs(m - this.targetN));
    this.roundScore = Math.round(score);
    this.totalScore += this.roundScore;
    this.api.setScore(this.totalScore);
    // 各ピースの割合をHUDに表示
    var label = pieces.map(function (p, i) { return (i + 1) + ':' + Math.round(p.len / L * 100) + '%'; }).join('　');
    this.api.setSub('📏 ' + label + '　→ ' + this.roundScore + '点！');
    if (this.roundScore >= 85) GK.SFX.play('clear'); else if (this.roundScore >= 55) GK.SFX.play('perfect'); else GK.SFX.play('place');
  };

  CukeGame.prototype.starsTitle = function () {
    var avg = this.totalScore / ROUNDS;
    if (avg >= 85) return '⭐⭐⭐ かんぺき包丁さばき！';
    if (avg >= 65) return '⭐⭐ なかなかの等分！';
    if (avg >= 40) return '⭐ もう少しでそろう！';
    return '💦 ざく切りだった…';
  };

  CukeGame.prototype.update = function (dt, t) {
    this.phaseT -= dt;
    // 包丁の上下（切り下ろしアニメ）
    if (this.cutT >= 0) {
      this.cutT += dt;
      var k = this.cutT / CUT_ANIM;
      if (k >= 1) { this.cutT = -1; this.knife.position.y = this.knifeBaseY; }
      else {
        var d = k < 0.35 ? (k / 0.35) : 1 - (k - 0.35) / 0.65; // サッと下ろしてゆっくり戻す
        this.knife.position.y = this.knifeBaseY - d * 2.6;
      }
    }
    // きゅうりのツヤ揺れ
    this.cukeGroup.rotation.y = Math.sin(t * 0.7) * 0.012;

    if (this.phase === 'ready') {
      this.knife.position.x = this.knifeX;
      if (this.phaseT <= 0) { this.phase = 'cutting'; this.updateSub(); }
      return;
    }
    if (this.phase === 'cutting') {
      if (this.cutT < 0) { // 切っている間は包丁は止まる
        this.knifeX += (L + 0.8) / PASS_TIME * dt;
        this.knife.position.x = this.knifeX;
        this.knife.position.y = this.knifeBaseY + Math.sin(t * 6) * 0.05; // ふわりと漂う
      }
      if (this.knifeX >= L / 2 + 0.35) this.judge();
      return;
    }
    if (this.phase === 'judge') {
      // ピースが少しずつ離れて断面を見せる
      var pieces = this.judgePieces || [];
      var spread = Math.min(1, (2.4 - Math.max(0, this.phaseT)) / 0.9);
      var n = pieces.length;
      for (var i = 0; i < n; i++) {
        var p = pieces[i];
        var off = (i - (n - 1) / 2) * 0.16 * spread;
        p.mesh.position.x = p.cx + off;
        p.mesh.position.y = Math.sin(spread * Math.PI) * 0.12;
        p.mesh.rotation.x = (i % 2 === 0 ? 1 : -1) * 0.1 * spread;
      }
      this.knife.position.x = L / 2 + 0.6;
      if (this.phaseT <= 0) {
        if (this.round < ROUNDS) {
          this.round++;
          this.startRound();
        } else {
          this.phase = 'done';
          this.finish(this.totalScore, this.starsTitle());
        }
      }
      return;
    }
  };

  /* ---- 検証用フック ---- */
  CukeGame.prototype.debugPlace = function (fraction) {
    this.knifeX = -L / 2 + L * fraction;
    this.knife.position.x = this.knifeX;
    if (this.phase === 'ready') { this.phase = 'cutting'; this.phaseT = 0; }
  };
  CukeGame.prototype.debugSkipToLastRound = function () { this.round = ROUNDS; };
  CukeGame.prototype.debugEndPass = function () {
    if (this.phase === 'cutting') { this.knifeX = L / 2 + 0.4; this.judge(); }
  };

  window.GAMES.cucumber = {
    title: 'きゅうり切り', emoji: '🥒', desc: '流れる包丁をタップで落として、お題の数にピタッと等分しよう',
    howto: '包丁が左→右へ流れる間にタップで切るだけ！お題の等分に近づけて、全' + ROUNDS + 'ラウンドの合計点を競おう',
    create: function (api) { return new CukeGame(api); }
  };
})();
