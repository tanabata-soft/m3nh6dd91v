/* ④ シルエットあわせ — SILHOUETTE MATCH: 立体を90°ずつ回して、正面の影（シルエット）をお題に合わせるパズル
   設計:
   - 立体はパステルキューブのボクセル集合（面でつながった形をランダム生成）
   - お題 = ある「解の向き」から正面（+Z側）へ投影した影。現在形は恒等向きから開始し、影がお題と一致しないことを保証
   - 対称性の強い形（多くの向きで同じ影になる形）は再抽選する
   - 操作: 横ドラッグ=縦軸回転 / 縦ドラッグ=横軸回転（いずれも90°スナップ）、画面下ボタンでも回せる
   - クリア判定: 回転が落ち着いた後、現在の投影セル集合がお題と完全一致したら次レベルへ
   - ベスト: レベルクリアごとに加算されるスコア（クリア点 = max(30, 120-手数×4) + レベル×10）の最高値を保存 */
(function () {
  'use strict';
  var MOVES = ['yaw+', 'yaw-', 'pitch+', 'pitch-'];
  var INVERSE = { 'yaw+': 'yaw-', 'yaw-': 'yaw+', 'pitch+': 'pitch-', 'pitch-': 'pitch+' };
  var SIZE = 0.92, SPACING = 1.0;

  /* ---------- 整数3x3行列（向き）と投影 ---------- */
  function ident() { return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; }
  // ワールド系での90°回転をベクトルに適用
  function applyMoveVec(v, move) {
    var x = v[0], y = v[1], z = v[2];
    switch (move) {
      case 'yaw+': return [z, y, -x];
      case 'yaw-': return [-z, y, x];
      case 'pitch+': return [x, -z, y];
      case 'pitch-': return [x, z, -y];
    }
    return v;
  }
  // M' = R_move ∘ M（列ベクトルに move を適用）
  function applyMoveMat(M, move) {
    var cols = [];
    for (var j = 0; j < 3; j++) {
      cols.push(applyMoveVec([M[0][j], M[1][j], M[2][j]], move));
    }
    return [
      [cols[0][0], cols[1][0], cols[2][0]],
      [cols[0][1], cols[1][1], cols[2][1]],
      [cols[0][2], cols[1][2], cols[2][2]]
    ];
  }
  function matVec(M, v) {
    return [
      M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
      M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
      M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]
    ];
  }
  function matKey(M) { return M[0].join(',') + '|' + M[1].join(',') + '|' + M[2].join(','); }
  // 正面（+Z方向から見る）投影: (x,y) セル集合
  function projection(cells, M) {
    var set = {};
    for (var i = 0; i < cells.length; i++) {
      var w = matVec(M, cells[i]);
      set[w[0] + ',' + w[1]] = true;
    }
    return set;
  }
  function setKey(set) { return Object.keys(set).sort().join(';'); }
  function allOrientations() {
    var seen = {}, out = [];
    var q = [ident()];
    seen[matKey(q[0])] = true;
    while (q.length) {
      var M = q.shift();
      out.push(M);
      for (var i = 0; i < MOVES.length; i++) {
        var N = applyMoveMat(M, MOVES[i]);
        var k = matKey(N);
        if (!seen[k]) { seen[k] = true; q.push(N); }
      }
    }
    return out;
  }
  var ALL_ORI = allOrientations(); // 24通り

  // 面でつながったボクセル形をランダム生成し、中心を原点付近へ寄せる
  function growShape(count) {
    var cells = [[0, 0, 0]];
    var inSet = { '0,0,0': true };
    var dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    var guard = 0;
    while (cells.length < count && guard++ < 500) {
      var base = cells[Math.floor(Math.random() * cells.length)];
      var d = dirs[Math.floor(Math.random() * 6)];
      var n = [base[0] + d[0], base[1] + d[1], base[2] + d[2]];
      var k = n.join(',');
      if (inSet[k]) continue;
      inSet[k] = true;
      cells.push(n);
    }
    // 中心寄せ（整数のまま）
    var mn = [99, 99, 99], mx = [-99, -99, -99];
    cells.forEach(function (c) {
      for (var a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], c[a]); mx[a] = Math.max(mx[a], c[a]); }
    });
    var sh = [Math.round((mn[0] + mx[0]) / 2), Math.round((mn[1] + mx[1]) / 2), Math.round((mn[2] + mx[2]) / 2)];
    return cells.map(function (c) { return [c[0] - sh[0], c[1] - sh[1], c[2] - sh[2]]; });
  }

  function SilhouetteGame(api) {
    GK.BaseGame.call(this, api, { top: '#232a55', bottom: '#7a5ea8', fogNear: 24, fogFar: 60 });
    var self = this;
    window.__silhouette = this; // 検証用フック

    this.level = 1;
    this.moves = 0;
    this.scoreVal = 0;
    this.cells = [];
    this.ori = ident();
    this.targetSet = {};
    this.solutionMoves = [];
    this.anim = null;      // {q0, q1, t, dur}
    this.lockT = 0;        // クリア演出ロック
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.cubeGeo = new THREE.BoxGeometry(SIZE, SIZE, SIZE);
    this.cubeMeshes = [];

    // 台座（ガラスの円盤）
    var ped = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3.0, 0.28, 30),
      GK.glassMat(GK.pastel(258, 40, 45), 0.5));
    ped.position.y = -2.55;
    ped.receiveShadow = true;
    this.scene.add(ped);
    // 星飾り
    var sGeo = new THREE.OctahedronGeometry(0.13);
    var sMat = GK.stdMat(new THREE.Color('#ffe9f6'), 0.5);
    for (var i = 0; i < 20; i++) {
      var st = new THREE.Mesh(sGeo, sMat);
      var a = i / 20 * Math.PI * 2;
      st.position.set(Math.cos(a) * (4.6 + Math.random() * 2.4), -1.6 + Math.random() * 4.6, Math.sin(a) * (4.6 + Math.random() * 2.4));
      this.scene.add(st);
    }

    this.camera.position.set(0.9, 1.15, 11.2);
    this.camera.lookAt(0, 0.1, 0);

    this.buildDom();
    this.setupLevel();

    /* ---- 入力: ドラッグで回転 ---- */
    var drag = null;
    this.listen(this.canvas, 'pointerdown', function (e) {
      drag = { x: e.clientX, y: e.clientY };
    });
    this.listen(this.canvas, 'pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) < 44 && Math.abs(dy) < 44) return;
      if (Math.abs(dx) >= Math.abs(dy)) {
        self.rotate(dx > 0 ? 'yaw-' : 'yaw+'); // つかんで引く向きに回す
      } else {
        self.rotate(dy > 0 ? 'pitch+' : 'pitch-');
      }
      drag = { x: e.clientX, y: e.clientY };
    });
    var endDrag = function () { drag = null; };
    this.listen(this.canvas, 'pointerup', endDrag);
    this.listen(this.canvas, 'pointercancel', endDrag);

    this.startLoop(function (dt, t) { self.update(dt, t); });
  }
  SilhouetteGame.prototype = Object.create(GK.BaseGame.prototype);
  SilhouetteGame.prototype.constructor = SilhouetteGame;

  /* ---------- DOM（お題／いまの影パネル＋回転ボタン） ---------- */
  SilhouetteGame.prototype.buildDom = function () {
    var self = this;
    var wrap = document.createElement('div');
    wrap.className = 'sil-wrap';
    wrap.innerHTML =
      '<div class="sil-panel"><div class="sil-label">🎯 お題の影</div><canvas width="176" height="176"></canvas></div>' +
      '<div class="sil-panel"><div class="sil-label">👀 いまの影</div><canvas width="176" height="176"></canvas></div>';
    this.api.container.appendChild(wrap);
    this.targetCanvas = wrap.querySelectorAll('canvas')[0];
    this.currentCanvas = wrap.querySelectorAll('canvas')[1];

    var btns = document.createElement('div');
    btns.className = 'sil-btns';
    btns.innerHTML =
      '<button class="ctl-btn" data-m="yaw+">◀ まわす</button>' +
      '<button class="ctl-btn" data-m="pitch-">▲ たおす</button>' +
      '<button class="ctl-btn" data-m="pitch+">▼ たおす</button>' +
      '<button class="ctl-btn" data-m="yaw-">まわす ▶</button>' +
      '<button class="ctl-btn ghost" data-m="new">↻ 別のかたち</button>';
    this.api.container.appendChild(btns);
    var list = btns.querySelectorAll('button');
    for (var i = 0; i < list.length; i++) {
      (function (btn) {
        self.listen(btn, 'pointerdown', function (e) {
          e.preventDefault(); e.stopPropagation();
          var m = btn.getAttribute('data-m');
          if (m === 'new') self.newShape();
          else self.rotate(m);
        });
      })(list[i]);
    }
    this.domWrap = wrap; this.domBtns = btns;
  };

  SilhouetteGame.prototype.drawSil = function (cv, set, bbox, color) {
    var g = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    var gw = bbox.maxX - bbox.minX + 1, gh = bbox.maxY - bbox.minY + 1;
    var cell = Math.floor(Math.min(W / gw, H / gh));
    var ox = Math.floor((W - cell * gw) / 2), oy = Math.floor((H - cell * gh) / 2);
    // グリッド
    g.strokeStyle = 'rgba(255,255,255,0.14)';
    g.lineWidth = 1;
    for (var x = 0; x <= gw; x++) { g.beginPath(); g.moveTo(ox + x * cell, oy); g.lineTo(ox + x * cell, oy + gh * cell); g.stroke(); }
    for (var y = 0; y <= gh; y++) { g.beginPath(); g.moveTo(ox, oy + y * cell); g.lineTo(ox + gw * cell, oy + y * cell); g.stroke(); }
    // セル
    g.fillStyle = color;
    Object.keys(set).forEach(function (k) {
      var p = k.split(',');
      var cx = parseInt(p[0], 10) - bbox.minX;
      var cy = bbox.maxY - parseInt(p[1], 10);
      var px = ox + cx * cell + 2, py = oy + cy * cell + 2, s = cell - 4, r = Math.min(7, s / 3);
      g.beginPath();
      g.moveTo(px + r, py);
      g.arcTo(px + s, py, px + s, py + s, r);
      g.arcTo(px + s, py + s, px, py + s, r);
      g.arcTo(px, py + s, px, py, r);
      g.arcTo(px, py, px + s, py, r);
      g.closePath();
      g.fill();
    });
  };

  SilhouetteGame.prototype.drawPanels = function () {
    var cur = this.currentProjection();
    // お題といまを同じ枠で描く（位置関係がそのまま比べられる）
    var bbox = { minX: 99, maxX: -99, minY: 99, maxY: -99 };
    [this.targetSet, cur].forEach(function (set) {
      Object.keys(set).forEach(function (k) {
        var p = k.split(',');
        var x = parseInt(p[0], 10), y = parseInt(p[1], 10);
        bbox.minX = Math.min(bbox.minX, x); bbox.maxX = Math.max(bbox.maxX, x);
        bbox.minY = Math.min(bbox.minY, y); bbox.maxY = Math.max(bbox.maxY, y);
      });
    });
    if (bbox.minX > bbox.maxX) { bbox = { minX: -1, maxX: 1, minY: -1, maxY: 1 }; }
    this.drawSil(this.targetCanvas, this.targetSet, bbox, '#ff9ecf');
    var match = setKey(cur) === setKey(this.targetSet);
    this.drawSil(this.currentCanvas, cur, bbox, match ? '#8dffb0' : '#8fe3ff');
  };

  /* ---------- レベル生成 ---------- */
  SilhouetteGame.prototype.cubeCount = function () { return Math.min(5 + this.level, 11); };

  SilhouetteGame.prototype.setupLevel = function () {
    var count = this.cubeCount();
    var chosen = null;
    for (var attempt = 0; attempt < 300 && !chosen; attempt++) {
      var cells = growShape(count);
      // 全24向きの投影を数え、対称性の強い形を弾く
      var projs = ALL_ORI.map(function (M) { return setKey(projection(cells, M)); });
      var distinct = {};
      projs.forEach(function (k) { distinct[k] = true; });
      if (Object.keys(distinct).length < 8) continue;
      // 解の操作列（3〜5手、直前の逆手は避ける）
      var seq = [];
      var nMoves = 3 + Math.floor(Math.random() * 3);
      while (seq.length < nMoves) {
        var mv = MOVES[Math.floor(Math.random() * 4)];
        if (seq.length && INVERSE[seq[seq.length - 1]] === mv) continue;
        seq.push(mv);
      }
      var Ms = ident();
      seq.forEach(function (mv) { Ms = applyMoveMat(Ms, mv); });
      if (matKey(Ms) === matKey(ident())) continue;
      var target = projection(cells, Ms);
      var tKey = setKey(target);
      if (Object.keys(target).length < 4) continue;
      // お題の影になる向きが多すぎる形は弾く
      var sameCount = projs.filter(function (k) { return k === tKey; }).length;
      if (sameCount > 6) continue;
      // スタート（恒等向き）の影がお題と一致していたら不合格
      if (setKey(projection(cells, ident())) === tKey) continue;
      chosen = { cells: cells, target: target, seq: seq };
    }
    if (!chosen) { // 保険（通常到達しない）
      chosen = { cells: growShape(count), target: null, seq: [] };
      var M2 = applyMoveMat(applyMoveMat(ident(), 'yaw+'), 'pitch+');
      chosen.target = projection(chosen.cells, M2);
      chosen.seq = ['yaw+', 'pitch+'];
      if (setKey(projection(chosen.cells, ident())) === setKey(chosen.target)) {
        chosen.target = projection(chosen.cells, applyMoveMat(M2, 'yaw+'));
        chosen.seq = ['yaw+', 'pitch+', 'yaw+'];
      }
    }
    this.cells = chosen.cells;
    this.targetSet = chosen.target;
    this.solutionMoves = chosen.seq;
    this.ori = ident();
    this.moves = 0;
    this.anim = null;
    this.lockT = 0;
    this.buildMeshes();
    this.group.quaternion.identity();
    this.drawPanels();
    this.updateSub();
    this.api.setScore(this.scoreVal);
  };

  SilhouetteGame.prototype.buildMeshes = function () {
    var self = this;
    this.cubeMeshes.forEach(function (m) { self.group.remove(m); });
    this.cubeMeshes = [];
    this.cells.forEach(function (c, i) {
      var hue = 265 - i * (150 / Math.max(1, self.cells.length - 1)) + Math.random() * 8;
      var mesh = new THREE.Mesh(self.cubeGeo, GK.glassMat(GK.pastel(hue, 62, 66), 0.94));
      mesh.position.set(c[0] * SPACING, c[1] * SPACING, c[2] * SPACING);
      mesh.castShadow = true; mesh.receiveShadow = true;
      self.group.add(mesh);
      self.cubeMeshes.push(mesh);
    });
  };

  SilhouetteGame.prototype.newShape = function () {
    if (this.lockT > 0 || this.anim) return;
    GK.SFX.play('switch');
    this.setupLevel();
  };

  /* ---------- 回転 ---------- */
  SilhouetteGame.prototype.currentProjection = function () { return projection(this.cells, this.ori); };
  SilhouetteGame.prototype.isSolved = function () {
    return setKey(this.currentProjection()) === setKey(this.targetSet);
  };

  SilhouetteGame.prototype.rotate = function (move, instant) {
    if (this.over || this.lockT > 0 || this.anim) return false;
    this.ori = applyMoveMat(this.ori, move);
    this.moves++;
    var m4 = new THREE.Matrix4();
    var M = this.ori;
    m4.set(M[0][0], M[0][1], M[0][2], 0, M[1][0], M[1][1], M[1][2], 0, M[2][0], M[2][1], M[2][2], 0, 0, 0, 0, 1);
    var q1 = new THREE.Quaternion().setFromRotationMatrix(m4);
    if (instant) {
      this.group.quaternion.copy(q1);
      this.onRotateSettled();
    } else {
      this.anim = { q0: this.group.quaternion.clone(), q1: q1, t: 0, dur: 0.3 };
      GK.SFX.play('flip');
    }
    this.updateSub();
    return true;
  };

  SilhouetteGame.prototype.onRotateSettled = function () {
    this.drawPanels();
    if (this.isSolved()) this.onClear();
  };

  SilhouetteGame.prototype.onClear = function () {
    var pts = Math.max(30, 120 - this.moves * 4) + this.level * 10;
    this.scoreVal += pts;
    this.api.setScore(this.scoreVal);
    GK.setBest('silhouette', this.scoreVal); // レベルクリアごとにベスト保存
    GK.SFX.play('clear');
    for (var i = 0; i < this.cubeMeshes.length; i++) {
      this.addBurst(this.cubeMeshes[i].getWorldPosition(new THREE.Vector3()), GK.pastel(150 + i * 14, 80, 70), 5, 2.2);
    }
    this.api.setSub('🎉 レベル ' + this.level + ' クリア！ +' + pts + '点　次のレベルへ…');
    this.lockT = 1.5;
    this.level++;
  };

  SilhouetteGame.prototype.updateSub = function () {
    this.api.setSub('🧩 レベル ' + this.level + '（キューブ' + this.cells.length + '個）　手数 ' + this.moves + '　影をお題に合わせよう');
  };

  SilhouetteGame.prototype.update = function (dt, t) {
    if (this.lockT > 0) {
      this.lockT -= dt;
      if (this.lockT <= 0) this.setupLevel();
    }
    if (this.anim) {
      var a = this.anim;
      a.t += dt;
      var k = Math.min(1, a.t / a.dur);
      var e = 1 - Math.pow(1 - k, 3);
      this.group.quaternion.slerpQuaternions(a.q0, a.q1, e);
      if (k >= 1) {
        this.group.quaternion.copy(a.q1);
        this.anim = null;
        this.onRotateSettled();
      }
    }
    // ふわりと浮く（回転はさせない＝影は向きの状態と一致したまま）
    this.group.position.y = 0.15 + Math.sin(t * 1.3) * 0.08;
  };

  /* ---- 検証用フック ---- */
  SilhouetteGame.prototype.debugSolve = function () {
    // 生成時の解の操作列をそのまま適用すれば解の向きに一致する
    var seq = this.solutionMoves.slice();
    for (var i = 0; i < seq.length; i++) {
      this.anim = null; this.lockT = 0;
      this.rotate(seq[i], true);
      if (this.lockT > 0) break; // クリアしたら止める
    }
    return this.isSolved() || this.lockT > 0;
  };
  SilhouetteGame.prototype.destroy = function () {
    GK.BaseGame.prototype.destroy.call(this);
    GK.setBest('silhouette', this.scoreVal);
  };

  window.GAMES.silhouette = {
    title: 'シルエットあわせ', emoji: '🧩', desc: '立体を回して、正面の影をお題の形にぴったり合わせるパズル',
    howto: 'ドラッグ（横=まわす／縦=たおす）で立体を90°ずつ回転！正面から見た影がお題とぴったり合えばクリア',
    create: function (api) { return new SilhouetteGame(api); }
  };
})();
