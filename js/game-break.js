/* ⑤ CRYSTAL BREAK — クリスタルブレイク: ステージ制3Dブロック崩し
   v1.3.0 大改修:
   - アイテムは「アイテムブロック」からのみ確定ドロップ（⭐マーク付き・光る枠で事前に分かる）。1ステージ約3個。
     従来の「どのブロックからも約36%でランダムドロップ」は廃止。
   - ブロック耐久: 通常=1ヒット／頑丈=2〜3ヒット（濃色＋金属感、ダメージで暗く＋ヒビ表示）／金属=無敵（跳ね返すだけ、クリア条件に含めない）
   - 敵: ステージ2から出現。横移動＋ふわり上下。ボール／レーザーで複数ヒット、HPバー表示、撃破でボーナス+50点。
     ステージクリア条件 = 壊せるブロック全壊 AND 敵全滅。
   - 全5ステージ制（固定レイアウト）。スコアとライフは持ち越し。ステージクリアで+200点。
   - 最終ステージにボス（HP20、画面上部にHPバー、横移動＋2.8秒ごとの落下弾。弾がパドルに当たるとライフ-1）。
     ボス撃破でゲームクリア。
   - ライフ0でゲームオーバー（到達ステージ表示）。リトライはステージ1から。ベストはスコア＋到達ステージを別キーに保存。 */
(function () {
  'use strict';
  var W = 7.2;         // フィールド幅（x: -W/2..W/2）
  var TOP = 7.6, BOT = -5.2;
  var COLS = 6;
  var LONG_TIME = 20, LASER_TIME = 15, LONG_W = 3.0, BASE_W = 1.9;
  var ITEM_DEFS = {
    multi: { color: '#ffd166', label: '✖3 マルチボール' },
    long: { color: '#6bf178', label: '↔ ロングバー' },
    laser: { color: '#ff5d8f', label: '🔫 レーザー' }
  };
  var CHAR_ITEM = { M: 'multi', L: 'long', S: 'laser' };
  var BEST_STAGE_KEY = 'yumeiro_best_break_stage';
  var GUARD_INTERVAL = 6.0;    // ボスがガードブロックを出す間隔（秒）
  var GUARD_CAP = 4;           // ガードブロックの同時存在上限
  var ITEM_GUARD_RATE = 0.10;  // ガードがアイテム持ち（⭐マーク付き）になる確率

  // レイアウト文字: 1=通常 2=頑丈(HP2) 3=頑丈(HP3) X=金属(無敵) M/L/S=アイテムブロック .=空き
  var STAGES = [
    { rows: ['111111', '1M1111', '11111L', '11S111'], enemies: [] },
    { rows: ['111111', '12M121', '111111', '1L11S1'], enemies: [{ hp: 3, range: 2.0, speed: 0.8, y: 1.8 }] },
    { rows: ['121212', 'X11M1X', '113111', 'L1111S'], enemies: [{ hp: 4, range: 2.3, speed: 0.9, y: 1.8 }] },
    { rows: ['222222', 'X2M2LX', '311113', '11S111'], enemies: [{ hp: 4, range: 1.8, speed: 1.0, y: 2.0 }, { hp: 4, range: 2.4, speed: 0.7, y: 1.2 }] },
    { rows: ['1SXX11', '12ML21', '111111'], enemies: [], boss: { hp: 20, range: 2.6, speed: 1.15, y: 2.7 } }
  ];

  function BreakGame(api) {
    GK.BaseGame.call(this, api, { top: '#1a1440', bottom: '#5a3a78', fogNear: 20, fogFar: 48 });
    var self = this;
    window.__break = this; // 検証用フック
    this.scoreVal = 0; this.lives = 3; this.stage = 1;
    this.phase = 'play';   // play | clear（ステージ間遷移）
    this.clearT = 0;
    this.blocks = [];      // {mesh, alive, kind, hp, maxHp, itemType, baseColor, crack1, crack2, mark, w, h}
    this.enemies = [];     // {group, bodyMat, hp, maxHp, cx, cy, range, speed, phase, r, isBoss, barFg, flashT, hitCd}
    this.boss = null;
    this.balls = [];       // {mesh, vx, vy}
    this.items = [];       // {mesh, type}
    this.bullets = [];     // {mesh}
    this.shots = [];       // ボスの落下弾 {mesh}
    this.bossShotT = 2.8;
    this.guardT = GUARD_INTERVAL; // ボスのガード生成タイマー
    this.serving = true;
    this.paddleX = 0; this.targetX = 0;
    this.paddleW = BASE_W;
    this.longT = 0; this.laserT = 0;
    this.shotCd = 0;
    this.elapsed = 0;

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

    // ボスHPバー（DOM、最終ステージのみ表示）
    this.bossBar = document.createElement('div');
    this.bossBar.className = 'boss-bar hidden';
    this.bossBar.innerHTML = '<div class="boss-fill"></div><span>👹 BOSS HP</span>';
    this.api.container.appendChild(this.bossBar);
    this.bossFill = this.bossBar.querySelector('.boss-fill');

    this.ballGeo = new THREE.SphereGeometry(0.27, 20, 14);
    this.ballMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#fff3b0'), emissive: new THREE.Color('#ffca3a'), emissiveIntensity: 0.55, roughness: 0.25 });
    this.buildStage(1);
    this.resetServe();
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
    var parts = ['ステージ ' + this.stage + '/5　❤×' + Math.max(0, this.lives)];
    if (this.boss) parts.push('👹BOSS ' + Math.max(0, this.boss.hp) + '/' + this.boss.maxHp);
    if (this.longT > 0) parts.push('↔ロング ' + Math.ceil(this.longT) + 's');
    if (this.laserT > 0) parts.push('🔫レーザー ' + Math.ceil(this.laserT) + 's（タップで発射）');
    if (this.serving && this.phase === 'play') parts.push('タップで発射');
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
    this.bullets.forEach(function (bl) { this.scene.remove(bl.mesh); }, this);
    this.bullets = [];
    this.shots.forEach(function (sh) { this.scene.remove(sh.mesh); }, this);
    this.shots = [];
    this.longT = 0; this.laserT = 0;
    this.setPaddleW(BASE_W);
    this.spawnBall(true);
    this.updateSub();
  };
  BreakGame.prototype.launch = function () {
    if (!this.serving || !this.balls.length || this.phase !== 'play') return;
    this.serving = false;
    var sp = 6.2 + this.stage * 0.45;
    var ang = (Math.random() * 0.5 - 0.25);
    this.balls[0].vx = Math.sin(ang) * sp;
    this.balls[0].vy = Math.cos(ang) * sp;
    GK.SFX.play('start');
    this.updateSub();
  };
  BreakGame.prototype.loseLife = function () {
    this.lives--;
    this.updateSub();
    if (this.lives <= 0) {
      this.recordBestStage();
      this.finish(this.scoreVal, 'ゲームオーバー（ステージ ' + this.stage + ' 到達）');
      return;
    }
    GK.SFX.play('fall');
    this.resetServe();
  };
  BreakGame.prototype.recordBestStage = function () {
    var cur = parseInt(localStorage.getItem(BEST_STAGE_KEY) || '0', 10) || 0;
    if (this.stage > cur) localStorage.setItem(BEST_STAGE_KEY, String(this.stage));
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
  BreakGame.prototype.activateItem = function (type) {
    GK.SFX.play('power');
    if (type === 'multi') {
      var src = this.balls.slice();
      if (this.serving || !src.length) {
        for (var i = 0; i < 2; i++) {
          var nb = this.spawnBall(false);
          nb.mesh.position.set(this.paddle.position.x, BOT + 0.95, 0);
          var a = i === 0 ? -0.55 : 0.55;
          nb.vx = Math.sin(a) * 7; nb.vy = Math.cos(a) * 7;
        }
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
  };

  /* ---------- レーザー ---------- */
  BreakGame.prototype.shoot = function () {
    if (this.laserT <= 0 || this.shotCd > 0 || this.phase !== 'play') return;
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

  /* ---------- ステージ構築 ---------- */
  BreakGame.prototype.buildStage = function (n) {
    var self = this;
    this.stage = n;
    this.blocks.forEach(function (b) { self.scene.remove(b.mesh); });
    this.blocks = [];
    this.enemies.forEach(function (e) { self.scene.remove(e.group); });
    this.enemies = [];
    this.boss = null;
    this.items.forEach(function (it) { self.scene.remove(it.mesh); });
    this.items = [];
    this.bullets.forEach(function (bl) { self.scene.remove(bl.mesh); });
    this.bullets = [];
    this.shots.forEach(function (sh) { self.scene.remove(sh.mesh); });
    this.shots = [];
    this.bossShotT = 2.8;
    this.guardT = GUARD_INTERVAL;
    this.phase = 'play';

    var def = STAGES[n - 1];
    var bw = W / COLS - 0.22, bh = 0.72;
    var geo = new THREE.BoxGeometry(bw, bh, 0.85);
    def.rows.forEach(function (rowStr, r) {
      for (var c = 0; c < COLS; c++) {
        var ch = rowStr.charAt(c);
        if (ch === '.' || ch === ' ') continue;
        var hue = 300 - r * 32 + c * 6;
        var kind = 'normal', hp = 1, itemType = CHAR_ITEM[ch] || null;
        var mat;
        if (ch === 'X') {
          kind = 'metal'; hp = Infinity;
          mat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#a7b0bf'), metalness: 0.9, roughness: 0.32 });
        } else if (ch === '2' || ch === '3') {
          kind = 'tough'; hp = parseInt(ch, 10);
          mat = new THREE.MeshPhysicalMaterial({
            color: GK.pastel(hue, 82, hp === 3 ? 36 : 45), roughness: 0.32, metalness: 0.35,
            clearcoat: 0.4, emissive: GK.pastel(hue, 80, 22), emissiveIntensity: 0.3
          });
        } else {
          mat = new THREE.MeshPhysicalMaterial({
            color: GK.pastel(hue, 72, 64), roughness: 0.12, clearcoat: 0.9,
            transparent: true, opacity: 0.94, emissive: GK.pastel(hue, 80, 30), emissiveIntensity: itemType ? 0.65 : 0.35
          });
        }
        var mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(-W / 2 + (c + 0.5) * (W / COLS), TOP - 1.1 - r * (bh + 0.28), 0);
        mesh.castShadow = true;
        self.scene.add(mesh);
        var blk = {
          mesh: mesh, alive: true, kind: kind, hp: hp, maxHp: hp, itemType: itemType,
          baseColor: mat.color.clone(), w: bw, h: bh, crack1: null, crack2: null, mark: null
        };
        if (kind === 'tough') {
          // ヒビ（ダメージ表示）: 前面の細い暗色ボックス。初期は非表示
          var crackMat = GK.stdMat(new THREE.Color('#1c1c26'), 0.9);
          var cr1 = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.55, 0.045, 0.03), crackMat);
          cr1.position.set(-bw * 0.1, 0.08, 0.44); cr1.rotation.z = 0.5; cr1.visible = false;
          mesh.add(cr1); blk.crack1 = cr1;
          var cr2 = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.45, 0.045, 0.03), crackMat);
          cr2.position.set(bw * 0.12, -0.12, 0.44); cr2.rotation.z = -0.7; cr2.visible = false;
          mesh.add(cr2); blk.crack2 = cr2;
          if (hp === 3) { // HP3は金色の縁取りで格を表現
            var edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo),
              new THREE.LineBasicMaterial({ color: new THREE.Color('#ffd166') }));
            mesh.add(edges);
          }
        }
        if (kind === 'metal') {
          var boltMat = GK.stdMat(new THREE.Color('#5c6572'), 0.5, 0.6);
          [-bw * 0.32, bw * 0.32].forEach(function (dx) {
            var bolt = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), boltMat);
            bolt.position.set(dx, 0, 0.44);
            mesh.add(bolt);
          });
        }
        if (itemType) {
          blk.mark = self.makeItemMark();
          mesh.add(blk.mark);
        }
        self.blocks.push(blk);
      }
    });

    // 敵
    (def.enemies || []).forEach(function (ed, i) { self.spawnEnemy(ed, false, i); });
    if (def.boss) this.spawnEnemy(def.boss, true, 0);
    this.updateBossBar();
    this.updateSub();
  };

  BreakGame.prototype.spawnEnemy = function (def, isBoss, idx) {
    var grp = new THREE.Group();
    var r = isBoss ? 1.05 : 0.45;
    var bodyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isBoss ? '#c9184a' : '#9d4edd'),
      emissive: new THREE.Color(isBoss ? '#ff2e63' : '#7b2cbf'), emissiveIntensity: 0.45, roughness: 0.35
    });
    var body = new THREE.Mesh(new THREE.SphereGeometry(r, 22, 16), bodyMat);
    body.scale.set(1, 0.85, 0.9);
    body.castShadow = true;
    grp.add(body);
    // 目
    var eyeMat = GK.stdMat(new THREE.Color('#ffffff'), 0.3);
    var pupMat = GK.stdMat(new THREE.Color('#1c1c26'), 0.3);
    [-0.36, 0.36].forEach(function (fx) {
      var eye = new THREE.Mesh(new THREE.SphereGeometry(r * 0.2, 10, 8), eyeMat);
      eye.position.set(fx * r, r * 0.18, r * 0.78);
      grp.add(eye);
      var pup = new THREE.Mesh(new THREE.SphereGeometry(r * 0.1, 8, 8), pupMat);
      pup.position.set(fx * r, r * 0.18, r * 0.93);
      grp.add(pup);
    });
    if (isBoss) { // 王冠風の棘
      var spikeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#ffd166'), emissive: new THREE.Color('#ffb703'), emissiveIntensity: 0.5, roughness: 0.3 });
      for (var si = -1; si <= 1; si++) {
        var spike = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 6), spikeMat);
        spike.position.set(si * 0.5, r * 0.95, 0);
        grp.add(spike);
      }
    }
    // HPバー（3D: 背景＋前景）
    var barW = isBoss ? 2.3 : 0.95;
    var barBg = new THREE.Mesh(new THREE.BoxGeometry(barW, 0.11, 0.03), GK.stdMat(new THREE.Color('#14142a'), 0.8));
    barBg.position.set(0, r + 0.42, 0.3);
    grp.add(barBg);
    var barFg = new THREE.Mesh(new THREE.BoxGeometry(barW - 0.05, 0.07, 0.04),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#51ff9e') }));
    barFg.position.set(0, r + 0.42, 0.31);
    grp.add(barFg);
    grp.position.set(0, def.y, 0);
    this.scene.add(grp);
    var e = {
      group: grp, bodyMat: bodyMat, hp: def.hp, maxHp: def.hp,
      cx: 0, cy: def.y, range: def.range, speed: def.speed, phase: idx * 1.7,
      r: r, isBoss: !!isBoss, barFg: barFg, barW: barW - 0.05, flashT: 0, hitCd: 0
    };
    this.enemies.push(e);
    if (isBoss) this.boss = e;
    return e;
  };

  BreakGame.prototype.updateEnemyBar = function (e) {
    var frac = Math.max(0, e.hp / e.maxHp);
    e.barFg.scale.x = Math.max(0.001, frac);
    e.barFg.position.x = -(1 - frac) * e.barW / 2;
    e.barFg.material.color.set(frac > 0.5 ? '#51ff9e' : (frac > 0.25 ? '#ffd166' : '#ff5d5d'));
  };
  BreakGame.prototype.updateBossBar = function () {
    if (this.boss && this.boss.hp > 0) {
      this.bossBar.classList.remove('hidden');
      this.bossFill.style.width = (Math.max(0, this.boss.hp / this.boss.maxHp) * 100) + '%';
    } else {
      this.bossBar.classList.add('hidden');
    }
  };

  /* ---------- ダメージ処理 ---------- */
  BreakGame.prototype.damageBlock = function (b) {
    if (!b.alive || this.phase !== 'play') return 'none';
    if (b.kind === 'metal') { GK.SFX.play('bounce'); return 'metal'; } // 無敵: 跳ね返すだけ
    b.hp--;
    if (b.hp > 0) {
      // ダメージ表示: 暗く沈む＋ヒビ段階表示
      var dmgFrac = 1 - b.hp / b.maxHp;
      b.mesh.material.color.copy(b.baseColor).lerp(new THREE.Color('#15151f'), dmgFrac * 0.5);
      if (b.crack1) b.crack1.visible = true;
      if (b.crack2) b.crack2.visible = b.maxHp - b.hp >= 2;
      b.mesh.scale.setScalar(1 - dmgFrac * 0.06);
      GK.SFX.play('bounce');
      return 'damaged';
    }
    this.killBlock(b);
    return 'killed';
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
    // アイテムはアイテムブロックからのみ確定ドロップ
    if (b.itemType) this.spawnItem(b.itemType, pos.x, pos.y);
    this.checkStageClear();
  };

  BreakGame.prototype.damageEnemy = function (e, dmg) {
    if (this.enemies.indexOf(e) < 0 || this.phase !== 'play') return;
    e.hp -= (dmg || 1);
    e.flashT = 0.15;
    this.updateEnemyBar(e);
    if (e.isBoss) this.updateBossBar();
    this.updateSub();
    if (e.hp > 0) { GK.SFX.play('bounce'); return; }
    // 撃破
    var pos = e.group.position.clone();
    this.scene.remove(e.group);
    this.enemies.splice(this.enemies.indexOf(e), 1);
    var bonus = e.isBoss ? 500 : 50;
    this.scoreVal += bonus;
    this.api.setScore(this.scoreVal);
    this.addBurst(pos, new THREE.Color(e.isBoss ? '#ff5d8f' : '#c77dff'), e.isBoss ? 30 : 14, 3.2);
    if (e.isBoss) {
      this.boss = null;
      this.updateBossBar();
      GK.SFX.play('clear');
      this.recordBestStage();
      this.finish(this.scoreVal, '🎉 ゲームクリア！');
      return;
    }
    GK.SFX.play('power');
    this.checkStageClear();
  };

  BreakGame.prototype.checkStageClear = function () {
    if (this.phase !== 'play' || this.over) return;
    var blocksDone = this.blocks.every(function (x) { return !x.alive || x.kind === 'metal'; });
    if (!blocksDone || this.enemies.length > 0) return;
    if (this.stage >= STAGES.length) return; // 最終ステージはボス撃破で終了
    this.phase = 'clear';
    this.clearT = 2.2;
    this.scoreVal += 200;
    this.api.setScore(this.scoreVal);
    GK.SFX.play('clear');
    this.recordBestStage();
    this.api.setSub('🎉 ステージ ' + this.stage + ' クリア！ +200点　次のステージへ…');
  };

  // アイテムブロックの目印（金色に光る星）を作る
  BreakGame.prototype.makeItemMark = function () {
    var mark = new THREE.Mesh(new THREE.OctahedronGeometry(0.19),
      new THREE.MeshStandardMaterial({ color: new THREE.Color('#ffd166'), emissive: new THREE.Color('#ffb703'), emissiveIntensity: 1.1, roughness: 0.2 }));
    mark.position.set(0, 0, 0.58);
    mark.userData.isItemMark = true;
    return mark;
  };

  /* ---------- ボスのガードブロック ---------- */
  // ボスの少し下（パドルとの間）に1ヒットブロックを出現させる。同時上限 GUARD_CAP。
  // 約10%は⭐マーク付きのアイテムガードになり、壊すと通常どおりアイテムを落とす。
  // ガードはゲームクリア条件には含めない（クリア＝ボス撃破のみ）。
  BreakGame.prototype.guardCount = function () {
    return this.blocks.filter(function (b) { return b.alive && b.kind === 'guard'; }).length;
  };
  BreakGame.prototype.spawnGuard = function (forceType) {
    if (!this.boss || this.over) return null;
    if (this.guardCount() >= GUARD_CAP) return null;
    var bw = W / COLS - 0.22, bh = 0.72;
    var bossX = this.boss.group.position.x;
    var gy = this.boss.cy - 1.95;
    // 置き場所: ボス直下を中心に、既存ガードと重ならないスロットを探す
    var offsets = [0, -1.18, 1.18, -2.36, 2.36];
    var gx = null;
    for (var oi = 0; oi < offsets.length; oi++) {
      var cand = Math.max(-W / 2 + bw / 2, Math.min(W / 2 - bw / 2, bossX + offsets[oi]));
      var clash = this.blocks.some(function (b) {
        return b.alive && b.kind === 'guard' && Math.abs(b.mesh.position.x - cand) < 1.05;
      });
      if (!clash) { gx = cand; break; }
    }
    if (gx === null) return null;
    // アイテム持ち判定（forceType: undefined=確率抽選 / null=通常 / 'multi'等=強制アイテム）
    var itemType = null;
    if (typeof forceType === 'string') itemType = forceType;
    else if (forceType === undefined && Math.random() < ITEM_GUARD_RATE) {
      var types = ['multi', 'long', 'laser'];
      itemType = types[Math.floor(Math.random() * types.length)];
    }
    var mat = new THREE.MeshPhysicalMaterial({
      color: GK.pastel(335, 68, 62), roughness: 0.15, clearcoat: 0.9,
      transparent: true, opacity: 0.95, emissive: GK.pastel(335, 85, 35), emissiveIntensity: itemType ? 0.7 : 0.4
    });
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.85), mat);
    mesh.position.set(gx, gy, 0);
    mesh.castShadow = true;
    mesh.scale.setScalar(0.1); // 出現アニメ（拡大しながら実体化）
    this.scene.add(mesh);
    var blk = {
      mesh: mesh, alive: true, kind: 'guard', hp: 1, maxHp: 1, itemType: itemType,
      baseColor: mat.color.clone(), w: bw, h: bh, crack1: null, crack2: null, mark: null, spawnAnim: 0
    };
    if (itemType) {
      blk.mark = this.makeItemMark();
      mesh.add(blk.mark);
    }
    this.blocks.push(blk);
    GK.SFX.play('switch');
    this.addBurst(new THREE.Vector3(gx, gy, 0), GK.pastel(335, 80, 70), 8, 2.0);
    return blk;
  };

  /* ---------- ボスの落下弾 ---------- */
  BreakGame.prototype.spawnBossShot = function () {
    if (!this.boss) return;
    var mesh = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10),
      new THREE.MeshStandardMaterial({ color: new THREE.Color('#3a0ca3'), emissive: new THREE.Color('#f72585'), emissiveIntensity: 0.9, roughness: 0.3 }));
    mesh.position.copy(this.boss.group.position);
    mesh.position.y -= 1.1;
    this.scene.add(mesh);
    this.shots.push({ mesh: mesh });
  };

  BreakGame.prototype.update = function (dt, t) {
    this.elapsed += dt;

    // ステージ遷移
    if (this.phase === 'clear') {
      this.clearT -= dt;
      if (this.clearT <= 0) {
        this.buildStage(this.stage + 1);
        this.resetServe();
      }
    }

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
    if (this.longT > 0 || this.laserT > 0 || this.serving || this.boss) this.updateSub();

    // パドル追従（幅に応じて制限）
    var half = this.paddleW / 2;
    var lim = W / 2 - half;
    this.targetX = Math.max(-W / 2 - 0.6, Math.min(W / 2 + 0.6, this.targetX));
    this.paddleX += (this.targetX - this.paddleX) * Math.min(1, dt * 18);
    this.paddle.position.x = Math.max(-lim, Math.min(lim, this.paddleX));
    this.paddle.rotation.z = (this.targetX - this.paddleX) * -0.06;

    // アイテムブロックの目印を脈動＋ガードの出現アニメ
    for (var mi = 0; mi < this.blocks.length; mi++) {
      var mb = this.blocks[mi];
      if (mb.alive && mb.mark) {
        mb.mark.rotation.y = t * 2.6;
        var ms = 1 + Math.sin(t * 4.5) * 0.18;
        mb.mark.scale.set(ms, ms, ms);
      }
      if (mb.alive && mb.spawnAnim !== undefined && mb.spawnAnim < 1) {
        mb.spawnAnim = Math.min(1, mb.spawnAnim + dt / 0.35);
        var sk = 1 - Math.pow(1 - mb.spawnAnim, 3);
        mb.mesh.scale.setScalar(0.1 + 0.9 * sk);
      }
    }

    // 敵の移動・点滅
    for (var ei = 0; ei < this.enemies.length; ei++) {
      var e = this.enemies[ei];
      e.group.position.x = e.cx + Math.sin(this.elapsed * e.speed + e.phase) * e.range;
      e.group.position.y = e.cy + Math.sin(this.elapsed * 1.7 + e.phase * 2) * 0.16;
      if (e.hitCd > 0) e.hitCd -= dt;
      if (e.flashT > 0) {
        e.flashT -= dt;
        e.bodyMat.emissiveIntensity = 1.6;
      } else {
        e.bodyMat.emissiveIntensity = 0.45 + Math.sin(this.elapsed * 3 + e.phase) * 0.1;
      }
    }
    // ボスの落下弾
    if (this.boss && this.phase === 'play' && !this.serving) {
      this.bossShotT -= dt;
      if (this.bossShotT <= 0) { this.bossShotT = 2.8; this.spawnBossShot(); }
    }
    // ボスのガードブロック生成（GUARD_INTERVAL 秒ごと、上限あり）
    if (this.boss && this.phase === 'play' && !this.over) {
      this.guardT -= dt;
      if (this.guardT <= 0) { this.guardT = GUARD_INTERVAL; this.spawnGuard(); }
    }
    for (var si2 = this.shots.length - 1; si2 >= 0; si2--) {
      var sh = this.shots[si2];
      sh.mesh.position.y -= 3.4 * dt;
      var sp2 = sh.mesh.position;
      var hitPaddle = Math.abs(sp2.y - (BOT + 0.4)) < 0.35 && Math.abs(sp2.x - this.paddle.position.x) <= half + 0.17;
      if (hitPaddle) {
        this.scene.remove(sh.mesh); this.shots.splice(si2, 1);
        this.addBurst(sp2.clone(), new THREE.Color('#f72585'), 10, 2.4);
        this.loseLife(); // resetServeで shots 配列が差し替わるためループを抜ける
        if (this.over) return;
        break;
      }
      if (sp2.y < BOT - 0.8) { this.scene.remove(sh.mesh); this.shots.splice(si2, 1); }
    }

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

    // 弾（レーザー）
    for (var bi = this.bullets.length - 1; bi >= 0; bi--) {
      var bl = this.bullets[bi];
      bl.mesh.position.y += 15 * dt;
      var bp2 = bl.mesh.position;
      var hit = false;
      for (var ej = 0; ej < this.enemies.length; ej++) {
        var ee = this.enemies[ej];
        var ep = ee.group.position;
        if (Math.abs(bp2.x - ep.x) < ee.r + 0.1 && Math.abs(bp2.y - ep.y) < ee.r + 0.25) {
          this.damageEnemy(ee, 1); hit = true; break;
        }
      }
      if (!hit) {
        for (var bj = 0; bj < this.blocks.length; bj++) {
          var bb = this.blocks[bj];
          if (!bb.alive) continue;
          var bm = bb.mesh.position;
          if (Math.abs(bp2.x - bm.x) < bb.w / 2 + 0.08 && Math.abs(bp2.y - bm.y) < bb.h / 2 + 0.28) {
            this.damageBlock(bb); hit = true; break;
          }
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
        var spd = Math.min(10.5, Math.hypot(b.vx, b.vy) * 1.015);
        var ang = off * 1.05;
        b.vx = Math.sin(ang) * spd;
        b.vy = Math.cos(ang) * spd;
        bp.y = py + 0.45;
        GK.SFX.play('bounce');
      }
      if (bp.y < BOT - 0.6) {
        this.removeBall(b);
        if (!this.balls.length) { this.loseLife(); if (this.over) return; }
        continue;
      }
      // 敵との衝突
      var hitEnemy = false;
      for (var ek = 0; ek < this.enemies.length; ek++) {
        var en = this.enemies[ek];
        if (en.hitCd > 0) continue;
        var epos = en.group.position;
        var edx = bp.x - epos.x, edy = bp.y - epos.y;
        var edist = Math.hypot(edx, edy);
        var erad = en.r * 0.92 + 0.27;
        if (edist < erad && edist > 0.001) {
          var esp = Math.hypot(b.vx, b.vy) || 6.5;
          b.vx = edx / edist * esp;
          b.vy = edy / edist * esp;
          bp.x = epos.x + edx / edist * erad;
          bp.y = epos.y + edy / edist * erad;
          en.hitCd = 0.2;
          this.damageEnemy(en, 1);
          hitEnemy = true;
          break;
        }
      }
      if (hitEnemy) { b.mesh.rotation.x += dt * 4; continue; }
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
          this.damageBlock(blk);
          break;
        }
      }
      b.mesh.rotation.x += dt * 4; b.mesh.rotation.y += dt * 3;
    }
  };

  BreakGame.prototype.destroy = function () {
    if (this.bossBar && this.bossBar.parentNode) this.bossBar.parentNode.removeChild(this.bossBar);
    GK.BaseGame.prototype.destroy.call(this);
  };

  /* ---- 検証用フック ---- */
  BreakGame.prototype.debugForceDrop = function (type) {
    this.spawnItem(type || 'multi', this.paddle.position.x, BOT + 3.2);
  };
  BreakGame.prototype.debugStage = function (n) {
    this.buildStage(n);
    this.resetServe();
  };
  BreakGame.prototype.debugSetBossHp = function (hp) {
    if (this.boss) { this.boss.hp = hp; this.updateEnemyBar(this.boss); this.updateBossBar(); this.updateSub(); }
  };
  BreakGame.prototype.debugForceGuard = function (forceType) {
    return this.spawnGuard(forceType);
  };
  BreakGame.prototype.debugSetGuardTimer = function (sec) {
    this.guardT = sec;
  };
  BreakGame.prototype.debugCatchItems = function () {
    // 落下中アイテムをパドルの真上に寄せる（検証用）
    var self = this;
    this.items.forEach(function (it) { it.mesh.position.x = self.paddle.position.x; });
  };

  window.GAMES.break = {
    title: 'クリスタルブレイク', emoji: '💎', desc: 'ステージ制ブロック崩し。⭐ブロックでアイテム、頑丈・金属ブロックや敵、最後はボス！',
    howto: 'ドラッグで移動、タップで発射。⭐ブロックを壊すとアイテム！頑丈ブロックは複数ヒット、金属は無敵。敵を倒してステージを進み、最後はボス戦！',
    create: function (api) { return new BreakGame(api); }
  };
})();
