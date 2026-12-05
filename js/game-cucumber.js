/* ③ きゅうり切り — CUCUMBER CUT: 流れる包丁をタップで落とし、お題の数に等分する
   v1.3.0 改良:
   - 質感: 深緑＋淡い縦縞＋斑点スペックルのCanvasテクスチャ（バンプ付き）、ツヤ、ヘタ、先細りプロファイル
   - 断面: 薄緑の果肉＋中心部の種パターンをCanvasテクスチャで描画
   - 包丁の通過時間は 6.5秒（v1.1.0の8.5秒から高速化）
   - ガイド線: 包丁の真下に明るいリング＋半透明の円盤を表示し、切れる位置が一目で分かる
   - 切断後はピース間に隙間ができ、断面と継ぎ目が常時見える
   - 採点は2部構成（各ラウンド／最終画面で表示）:
       個数点（50点満点）: 切れた個数がお題Nと一致で満点、1個ずれるごとに-15点
       均等点（50点満点）: ピースの長さのばらつき（変動係数）から算出、完全均等で満点
     ラウンド点 = 個数点＋均等点（100点満点）。全3ラウンドの合計がスコアで、ベストは合計の最高値 */
(function () {
  'use strict';
  var L = 6.4;              // きゅうりの長さ（x: -L/2..L/2）
  var R = 0.8;              // 最大半径
  var ROUNDS = 3;           // 全ラウンド数（合計点がスコア）
  var PASS_TIME = 6.5;      // 包丁が左端→右端に流れる時間（秒）※v1.3.0で8.5→6.5に高速化
  var CUT_ANIM = 0.3;       // 包丁の切り下ろしアニメ時間
  var GAP = 0.05;           // 切断後に常時見えるピース間の隙間

  // 半径プロファイル: 両端が少し細くなる（t=0..1 は左端→右端）
  function radiusAt(x) {
    var t = (x + L / 2) / L;
    t = Math.max(0, Math.min(1, t));
    return R * (0.74 + 0.26 * Math.sin(Math.PI * Math.pow(t, 0.85)));
  }

  // 皮テクスチャ: 深緑ベース＋淡い縦縞＋斑点
  function skinTexture() {
    var cv = document.createElement('canvas');
    cv.width = 512; cv.height = 128;
    var g = cv.getContext('2d');
    var grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#2c7a35');
    grad.addColorStop(0.5, '#359846');
    grad.addColorStop(1, '#256b2d');
    g.fillStyle = grad; g.fillRect(0, 0, 512, 128);
    // 淡い縦縞（長さ方向）: ぼかし気味に何本も
    for (var s = 0; s < 10; s++) {
      var x = s * 51.2 + 8;
      var lg = g.createLinearGradient(x - 13, 0, x + 13, 0);
      lg.addColorStop(0, 'rgba(190,230,160,0)');
      lg.addColorStop(0.5, 'rgba(190,230,160,0.55)');
      lg.addColorStop(1, 'rgba(190,230,160,0)');
      g.fillStyle = lg; g.fillRect(x - 13, 0, 26, 128);
    }
    // 濃い影縞
    for (var s2 = 0; s2 < 10; s2++) {
      var x2 = s2 * 51.2 + 36;
      g.fillStyle = 'rgba(18,70,26,0.35)'; g.fillRect(x2, 0, 5, 128);
    }
    // 斑点（イボイボの粒）: 明るい小点＋濃い小点
    for (var i = 0; i < 260; i++) {
      g.fillStyle = Math.random() < 0.6 ? 'rgba(230,245,200,0.35)' : 'rgba(15,60,22,0.3)';
      var r = 1 + Math.random() * 1.8;
      g.beginPath(); g.arc(Math.random() * 512, Math.random() * 128, r, 0, Math.PI * 2); g.fill();
    }
    var tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // 断面テクスチャ: 薄緑の果肉＋明るい中心＋種のパターン
  function faceTexture(isEnd) {
    var cv = document.createElement('canvas');
    cv.width = cv.height = 160;
    var g = cv.getContext('2d');
    var cx = 80, cy = 80;
    var rg = g.createRadialGradient(cx, cy, 6, cx, cy, 80);
    rg.addColorStop(0, '#eef6cf');
    rg.addColorStop(0.55, '#d7ecab');
    rg.addColorStop(0.88, '#b7d97e');
    rg.addColorStop(1, isEnd ? '#4c9440' : '#a5cf6d');
    g.fillStyle = rg;
    g.beginPath(); g.arc(cx, cy, 80, 0, Math.PI * 2); g.fill();
    if (isEnd) { // 両端は皮の縁を太めに
      g.strokeStyle = '#3d8a34'; g.lineWidth = 13;
      g.beginPath(); g.arc(cx, cy, 73, 0, Math.PI * 2); g.stroke();
    }
    // 中心から放射状の薄い線（維管束）
    g.strokeStyle = 'rgba(140,180,90,0.35)'; g.lineWidth = 2;
    for (var a = 0; a < 12; a++) {
      var th = a / 12 * Math.PI * 2;
      g.beginPath(); g.moveTo(cx + Math.cos(th) * 14, cy + Math.sin(th) * 14);
      g.lineTo(cx + Math.cos(th) * 62, cy + Math.sin(th) * 62); g.stroke();
    }
    // 種: 3つの房に楕円を配置
    g.fillStyle = '#f7f9dc';
    g.strokeStyle = 'rgba(150,180,95,0.8)'; g.lineWidth = 1.4;
    for (var room = 0; room < 3; room++) {
      var base = room / 3 * Math.PI * 2 + 0.5;
      for (var si = 0; si < 3; si++) {
        var ang = base + (si - 1) * 0.34;
        var rr = 30 + (si % 2) * 9;
        var sx = cx + Math.cos(ang) * rr, sy = cy + Math.sin(ang) * rr;
        g.save();
        g.translate(sx, sy); g.rotate(ang + Math.PI / 2);
        g.beginPath(); g.ellipse(0, 0, 5.2, 9.5, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.restore();
      }
    }
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function starsFor(score) {
    if (score >= 85) return '⭐⭐⭐';
    if (score >= 65) return '⭐⭐';
    if (score >= 40) return '⭐';
    return '☆';
  }

  function CukeGame(api) {
    GK.BaseGame.call(this, api, { top: '#274a3a', bottom: '#a8c69f', fogNear: 24, fogFar: 60 });
    var self = this;
    window.__cuke = this; // 検証用フック
    this.passTime = PASS_TIME;

    this.round = 1;
    this.totalScore = 0;
    this.roundScore = 0;
    this.targetN = 4;
    this.cuts = [];            // 切断位置 x の配列
    this.roundResults = [];    // {N, m, pieces:[{pct,ideal,dev}], countScore, equalScore, score, stars}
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
    this.skinMat = new THREE.MeshPhysicalMaterial({
      map: this.skinTex, bumpMap: this.skinTex, bumpScale: 0.6,
      roughness: 0.28, metalness: 0.02, clearcoat: 0.55, clearcoatRoughness: 0.35
    });
    this.capMat = new THREE.MeshStandardMaterial({ map: faceTexture(false), roughness: 0.5 });
    this.capMatEnd = new THREE.MeshStandardMaterial({ map: faceTexture(true), roughness: 0.5 });
    this.stemMat = GK.stdMat(new THREE.Color('#4a7c3a'), 0.7);
    this.cukeGroup = new THREE.Group();
    this.scene.add(this.cukeGroup);

    // ガイド線: 包丁の真下に光るリング＋半透明の円盤（切れる位置を表示）
    this.guide = new THREE.Group();
    var ring = new THREE.Mesh(new THREE.TorusGeometry(R + 0.05, 0.035, 10, 40),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff59d') }));
    ring.rotation.y = Math.PI / 2; // 面をYZ平面へ（軸=X）
    this.guide.add(ring);
    var disc = new THREE.Mesh(new THREE.CircleGeometry(R + 0.02, 30),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff59d'), transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    disc.rotation.y = Math.PI / 2;
    this.guide.add(disc);
    this.guideRing = ring;
    this.guide.visible = false;
    this.scene.add(this.guide);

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

  // cuts 配列（または null=未切断）から断片メッシュ群を再構築する。
  // 論理上の区間 [a,b] は採点用に保持し、見た目だけ隙間ぶんずらす。
  CukeGame.prototype.buildPieces = function (cuts) {
    while (this.cukeGroup.children.length) {
      var ch = this.cukeGroup.children.pop();
      this.cukeGroup.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
    }
    var bounds = [-L / 2].concat((cuts || []).slice().sort(function (a, b) { return a - b; })).concat([L / 2]);
    this.pieceMeshes = [];
    var segs = [];
    for (var i = 0; i < bounds.length - 1; i++) {
      if (bounds[i + 1] - bounds[i] >= 0.02) segs.push([bounds[i], bounds[i + 1]]);
    }
    var n = segs.length;
    for (var j = 0; j < n; j++) {
      var a = segs[j][0], b = segs[j][1], len = b - a;
      var rTop = radiusAt(a), rBottom = radiusAt(b); // 円柱の top(+Y) は回転後に -X（左端）
      var geo = new THREE.CylinderGeometry(rTop, rBottom, len, 26, 1, false);
      var capL = a <= -L / 2 + 0.001 ? this.capMatEnd : this.capMat;
      var capR = b >= L / 2 - 0.001 ? this.capMatEnd : this.capMat;
      var mesh = new THREE.Mesh(geo, [this.skinMat, capL, capR]);
      mesh.rotation.z = Math.PI / 2; // 軸をX方向へ
      var cx = (a + b) / 2;
      mesh.position.set(cx + (j - (n - 1) / 2) * GAP, 0, 0);
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.cukeGroup.add(mesh);
      var rec = { mesh: mesh, a: a, b: b, len: len, cx: cx, gapOff: (j - (n - 1) / 2) * GAP };
      this.pieceMeshes.push(rec);
      // ヘタ（左端のピースだけ）
      if (a <= -L / 2 + 0.001) {
        var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 0.5, 10), this.stemMat);
        stem.rotation.z = Math.PI / 2 + 0.5;
        stem.position.set(a - 0.18, 0.16, 0);
        stem.castShadow = true;
        this.cukeGroup.add(stem);
        rec.stem = stem;
      }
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

  // 採点: 個数点（50）＋均等点（50）
  CukeGame.prototype.judge = function () {
    this.phase = 'judge';
    this.phaseT = 2.8;
    var pieces = this.buildPieces(this.cuts);
    this.judgePieces = pieces;
    var m = pieces.length, N = this.targetN;
    // 個数点: 一致で満点、1個ずれるごとに-15
    var countScore = Math.max(0, 50 - 15 * Math.abs(m - N));
    // 均等点: ピース長の変動係数から（完全均等=満点）
    var mean = L / m;
    var sq = 0;
    pieces.forEach(function (p) { sq += (p.len - mean) * (p.len - mean); });
    var cv = mean > 0 ? Math.sqrt(sq / m) / mean : 1;
    var equalScore = Math.round(50 * Math.max(0, 1 - cv * 2.0));
    var score = countScore + equalScore;
    var ideal = 100 / N;
    var result = {
      N: N, m: m, countScore: countScore, equalScore: equalScore, score: score,
      stars: starsFor(score),
      pieces: pieces.map(function (p) {
        var pct = p.len / L * 100;
        return { pct: pct, ideal: ideal, dev: pct - ideal };
      })
    };
    this.roundResults.push(result);
    this.roundScore = score;
    this.totalScore += score;
    this.api.setScore(this.totalScore);
    // ラウンド判定は簡潔に（詳細は最終画面）
    var label = result.pieces.map(function (p, i) { return (i + 1) + ':' + p.pct.toFixed(0) + '%'; }).join('　');
    this.api.setSub('📏 ' + label + '　個数点 ' + countScore + '/50・均等点 ' + equalScore + '/50 → ' + score + '点 ' + result.stars);
    if (score >= 85) GK.SFX.play('clear'); else if (score >= 55) GK.SFX.play('perfect'); else GK.SFX.play('place');
  };

  CukeGame.prototype.starsTitle = function () {
    var avg = this.totalScore / ROUNDS;
    if (avg >= 85) return '⭐⭐⭐ かんぺき包丁さばき！';
    if (avg >= 65) return '⭐⭐ なかなかの等分！';
    if (avg >= 40) return '⭐ もう少しでそろう！';
    return '💦 ざく切りだった…';
  };

  function fmtPct(v) { return v.toFixed(1) + '%'; }
  function fmtDev(v) { return '(' + (v >= 0 ? '+' : '') + v.toFixed(1) + ')'; }
  var CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];

  // 最終結果画面（ゲームオーバー枠）に全ラウンドの詳細採点を表示する
  CukeGame.prototype.renderResults = function () {
    var el = document.getElementById('over-score');
    if (!el) return;
    var html = '<div style="font-size:19px;margin-bottom:8px;">合計 ' + this.totalScore + '点</div>';
    this.roundResults.forEach(function (r, ri) {
      html += '<div class="cuke-round"><b>R' + (ri + 1) + ' お題 ' + r.N + '個 → 実際 ' + r.m + '個</b><br>' +
        '個数点 ' + r.countScore + '/50 ・ 均等点 ' + r.equalScore + '/50 ＝ <b>' + r.score + '点</b> ' + r.stars + '<br>' +
        '<span class="cuke-pieces">理想 ' + fmtPct(r.pieces.length ? r.pieces[0].ideal : 0) + ' ／ ' +
        r.pieces.map(function (p, i) { return CIRCLED[i] + fmtPct(p.pct) + fmtDev(p.dev); }).join(' ') +
        '</span></div>';
    });
    el.innerHTML = html;
    el.className = 'over-score cuke-results';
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

    // ガイド線は包丁の真下（切れる位置）に追随
    var showGuide = this.phase === 'cutting';
    this.guide.visible = showGuide;
    if (showGuide) {
      var gx = Math.max(-L / 2 + 0.02, Math.min(L / 2 - 0.02, this.knifeX));
      this.guide.position.set(gx, 0, 0);
      var pulse = 1 + Math.sin(t * 7) * 0.03;
      this.guideRing.scale.set(pulse, pulse, 1);
    }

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
      var spread = Math.min(1, (2.8 - Math.max(0, this.phaseT)) / 0.9);
      var n = pieces.length;
      for (var i = 0; i < n; i++) {
        var p = pieces[i];
        var off = (i - (n - 1) / 2) * 0.16 * spread;
        p.mesh.position.x = p.cx + p.gapOff + off;
        p.mesh.position.y = Math.sin(spread * Math.PI) * 0.12;
        p.mesh.rotation.x = (i % 2 === 0 ? 1 : -1) * 0.1 * spread;
        if (p.stem) { p.stem.position.x = p.a - 0.18 + off; p.stem.position.y = 0.16 + Math.sin(spread * Math.PI) * 0.12; }
      }
      this.knife.position.x = L / 2 + 0.6;
      if (this.phaseT <= 0) {
        if (this.round < ROUNDS) {
          this.round++;
          this.startRound();
        } else {
          this.phase = 'done';
          this.finish(this.totalScore, this.starsTitle());
          this.renderResults(); // 終了枠に詳細採点を差し込む
        }
      }
      return;
    }
  };

  CukeGame.prototype.destroy = function () {
    // 終了枠の差し替えを元に戻す（他ゲームの表示に影響させない）
    var el = document.getElementById('over-score');
    if (el) { el.className = 'over-score'; el.innerHTML = ''; el.removeAttribute('style'); }
    GK.BaseGame.prototype.destroy.call(this);
  };

  /* ---- 検証用フック ---- */
  CukeGame.prototype.debugPlace = function (fraction) {
    this.knifeX = -L / 2 + L * fraction;
    this.knife.position.x = this.knifeX;
    if (this.phase === 'ready') { this.phase = 'cutting'; this.phaseT = 0; }
  };
  CukeGame.prototype.debugSetTarget = function (n) {
    this.targetN = n;
    this.updateSub();
  };
  CukeGame.prototype.debugCut = function (fraction) {
    if (this.phase === 'ready') { this.phase = 'cutting'; this.phaseT = 0; }
    this.cutT = -1;
    this.knifeX = -L / 2 + L * fraction;
    this.knife.position.x = this.knifeX;
    this.tapCut();
    this.cutT = -1; // 検証では切り下ろしアニメを即完了扱いにする
    this.knife.position.y = this.knifeBaseY;
  };
  CukeGame.prototype.debugSkipToLastRound = function () { this.round = ROUNDS; };
  CukeGame.prototype.debugEndPass = function () {
    if (this.phase === 'cutting' || this.phase === 'ready') { this.knifeX = L / 2 + 0.4; this.judge(); }
  };

  window.GAMES.cucumber = {
    title: 'きゅうり切り', emoji: '🥒', desc: '流れる包丁をタップで落として、お題の数にピタッと等分しよう',
    howto: '包丁が左→右へ流れる間にタップで切る！光るガイド線の位置で切れるよ。個数が合う「個数点」と均等さの「均等点」で採点、全' + ROUNDS + 'ラウンド合計',
    create: function (api) { return new CukeGame(api); }
  };
})();
