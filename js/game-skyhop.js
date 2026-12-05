/* ② SKY HOP — そらとびホップ: 浮島タイルを跳んで進む。左タップ=前進 / 右タップ=右へ
   足場崩れ仕様（v1.2.0）: 立ったタイルは一定時間で崩れる。警告フェーズ（赤変＋震え＋沈み）→崩落。
   離れたタイルも少し遅れて崩れ落ちるので、後戻りはできない。
   障害物仕様（v1.3.0）: 数タイルごとに障害物タイルが出現する。
   - 回転バー: 支柱の周りをバーが回る。当たると弾き飛ばされて落下。周期 約2.5秒（最短1.9秒）。
   - 開閉ゲート: 次タイルへの入口が周期 約1.7秒（開55%／閉45%）で上下。閉まっている間は跳べない（跳んでも跳ね返され、時間だけが過ぎる）。
     ゲート1周期 1.7秒は足場の最小持ち時間 2.0秒より短く、閉まった直後に着地しても開くまで持ちこたえられる設計。
   カメラ（v1.3.0）: FOV 62＋後方・上方へ引いて、前方の障害物タイルと後方の崩れるタイルを同時に視界へ入れる。 */
(function () {
  'use strict';
  var TILE = 1.55;
  var WARN_TIME = 1.0;      // 警告フェーズの長さ（秒）
  var LEFT_DELAY = 1.2;     // 離れたタイルが崩れ始めるまでの遅延（秒）
  var GEM_TIME_BONUS = 0.5; // ジェム取得で今の足場が延びる時間（秒）
  var WARN_COLOR = new THREE.Color('#ff4040');
  var FIRST_OBSTACLE_SEQ = 7; // 最初の数タイルは障害物なし

  // 足場の持ち時間: 開始 3.2秒（安全 2.2秒＋警告 1.0秒）、スコアが増えるほど短縮、下限 2.0秒
  function crumbleTotal(score) {
    return Math.max(2.0, 3.2 - score * 0.02);
  }
  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function SkyHopGame(api) {
    GK.BaseGame.call(this, api, { top: '#27306b', bottom: '#c98bb9', fogNear: 20, fogFar: 55 });
    var self = this;
    this.camera.fov = 62; // 引いたカメラでも視野を確保
    this.camera.updateProjectionMatrix();
    this.tiles = [];       // {mesh, gx, gz, gem, baseColor, state, crumbleT, totalT, leftT, vy, warned, obstacle}
    this.gx = 0; this.gz = 0;
    this.scoreVal = 0; this.gems = 0;
    this.hopping = null;   // {from,to,t,dur,ok,tile,ngx,ngz,blocked}
    this.falling = false;
    this.elapsed = 0;
    this.currentTile = null;
    this.tileSeq = 0;          // 生成したタイルの通し番号
    this.nextObstacleAt = FIRST_OBSTACLE_SEQ;
    this.obstacleFlip = Math.random() < 0.5; // 障害物の種類を交互に

    // プレイヤー（まるい相棒）
    var bodyGeo = new THREE.SphereGeometry(0.34, 20, 16);
    this.player = new THREE.Mesh(bodyGeo, GK.glassMat(new THREE.Color('#ffd6ec'), 1));
    this.player.castShadow = true;
    this.player.position.set(0, 0.55, 0);
    var eyeGeo = new THREE.SphereGeometry(0.055, 8, 8);
    var eyeMat = GK.stdMat(new THREE.Color('#2a2140'), 0.4);
    [-0.12, 0.12].forEach(function (x) {
      var e = new THREE.Mesh(eyeGeo, eyeMat);
      e.position.set(x, 0.08, 0.3);
      self.player.add(e);
    });
    this.scene.add(this.player);

    // 空の飾り：流れる雲と星
    this.clouds = [];
    var cGeo = new THREE.SphereGeometry(0.8, 10, 8);
    var cMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#ffffff'), roughness: 1, transparent: true, opacity: 0.5 });
    for (var ci = 0; ci < 12; ci++) {
      var cl = new THREE.Mesh(cGeo, cMat);
      cl.position.set((Math.random() - 0.5) * 30, -3 - Math.random() * 5, (Math.random() - 0.5) * 30 - 6);
      cl.scale.set(1.8 + Math.random() * 1.6, 0.5, 1.1);
      this.scene.add(cl);
      this.clouds.push(cl);
    }
    var sGeo = new THREE.SphereGeometry(0.07, 6, 6);
    var sMat = GK.stdMat(new THREE.Color('#ffe9f6'), 0.6);
    for (var si = 0; si < 30; si++) {
      var st2 = new THREE.Mesh(sGeo, sMat);
      st2.position.set((Math.random() - 0.5) * 34, 3 + Math.random() * 7, (Math.random() - 0.5) * 34 - 6);
      this.scene.add(st2);
      this.clouds.push(st2);
    }

    for (var i = 0; i < 26; i++) this.addNextTile(i === 0);
    // 最初のタイルに立っているので、そこから崩れタイマーを開始
    this.currentTile = this.tiles[0];
    this.activateTile(this.currentTile);
    this.updateSub();
    // カメラ初期位置（引いた位置）
    this.camera.position.set(5.6, 9.0, 7.4);
    this.camera.lookAt(1.0, 0.1, -1.0);

    this.listen(this.canvas, 'pointerdown', function (e) {
      e.preventDefault();
      var rect = self.canvas.getBoundingClientRect();
      var x = (e.clientX - rect.left) / rect.width;
      self.hop(x < 0.5 ? 'fwd' : 'right');
    }, { passive: false });

    window.__skyhop = this; // 検証用フック
    this.startLoop(function (dt, t) { self.update(dt, t); });
  }
  SkyHopGame.prototype = Object.create(GK.BaseGame.prototype);
  SkyHopGame.prototype.constructor = SkyHopGame;

  SkyHopGame.prototype.addNextTile = function (isFirst) {
    var last = this.tiles[this.tiles.length - 1];
    var gx = isFirst ? 0 : last.gx, gz = isFirst ? 0 : last.gz;
    var entry = null; // このタイルへ入ってくる方向 {dx,dz}
    if (!isFirst) {
      if (Math.random() < 0.52) { gz -= 1; entry = { dx: 0, dz: -1 }; }
      else { gx += 1; entry = { dx: 1, dz: 0 }; }
    }
    var hue = 210 + ((gx - gz) * 9 % 90);
    var col = GK.pastel(hue, 58, 64);
    var geo = new THREE.BoxGeometry(TILE * 0.92, 0.34, TILE * 0.92);
    var mesh = new THREE.Mesh(geo, GK.glassMat(col, 0.95));
    mesh.position.set(gx * TILE, 0, gz * TILE);
    mesh.receiveShadow = true; mesh.castShadow = true;
    this.scene.add(mesh);
    var tile = { mesh: mesh, gx: gx, gz: gz, gem: null, baseColor: col, state: 'idle', crumbleT: 0, totalT: 0, leftT: 0, vy: 0, warned: false, obstacle: null, seq: this.tileSeq };
    this.tileSeq++;
    // たまにジェム（障害物タイルには置かない）
    if (!isFirst && Math.random() < 0.3) {
      var gemGeo = new THREE.OctahedronGeometry(0.22);
      var gem = new THREE.Mesh(gemGeo, new THREE.MeshStandardMaterial({ color: GK.pastel(48, 95, 68), emissive: GK.pastel(48, 90, 40), emissiveIntensity: 0.7, roughness: 0.2 }));
      gem.position.set(gx * TILE, 0.62, gz * TILE);
      this.scene.add(gem);
      tile.gem = gem;
    }
    // 障害物の割り当て（最初の数タイルは無し、以後 5〜8 タイルおきに交互）
    if (!isFirst && tile.seq >= this.nextObstacleAt) {
      this.obstacleFlip = !this.obstacleFlip;
      this.makeObstacle(tile, this.obstacleFlip ? 'gate' : 'sweep', entry);
      this.nextObstacleAt = tile.seq + 5 + Math.floor(Math.random() * 4);
    }
    this.tiles.push(tile);
  };

  /* ---------- 障害物 ---------- */
  // ゲート周期: 1.7秒（開55%／閉45%）→ 最悪の待ち時間 約0.77秒 < 足場の最小持ち時間 2.0秒
  // バー周期: 2.5秒（最短1.9秒）。当たり判定の角度幅は約±0.42rad（1周の約13%）で安全窓は広い
  SkyHopGame.prototype.makeObstacle = function (tile, type, entry) {
    var mesh = tile.mesh;
    if (tile.gem) { this.scene.remove(tile.gem); tile.gem = null; }
    if (type === 'sweep') {
      var pivot = new THREE.Group();
      pivot.position.set(-0.58, 0.17, -0.58);
      mesh.add(pivot);
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.55, 10),
        GK.stdMat(new THREE.Color('#3a3f5c'), 0.4, 0.4));
      post.position.y = 0.27;
      post.castShadow = true;
      pivot.add(post);
      var arm = new THREE.Group();
      arm.position.y = 0.48;
      pivot.add(arm);
      var barMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#ff5d5d'), emissive: new THREE.Color('#ff2e2e'), emissiveIntensity: 0.75, roughness: 0.3 });
      var bar = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.3, 0.07), barMat);
      bar.position.x = 0.85;
      bar.castShadow = true;
      arm.add(bar);
      var tip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), barMat);
      tip.position.x = 1.7;
      arm.add(tip);
      tile.obstacle = {
        type: 'sweep', arm: arm, barMat: barMat,
        period: Math.max(1.9, 2.5 - this.scoreVal * 0.004),
        angOffset: Math.random() * Math.PI * 2, ang: 0
      };
    } else {
      // 開閉ゲート（入口の縁に立つ壁）
      var grp = new THREE.Group();
      mesh.add(grp);
      var alongX = entry && entry.dz !== 0; // -z方向へ入る場合は x 方向に広がる壁
      var postMat = GK.stdMat(new THREE.Color('#3a3f5c'), 0.4, 0.4);
      var postGeo = new THREE.CylinderGeometry(0.06, 0.07, 1.5, 8);
      [-0.72, 0.72].forEach(function (off) {
        var p = new THREE.Mesh(postGeo, postMat);
        if (alongX) p.position.set(off, 0.75, 0.78); else p.position.set(-0.78, 0.75, off);
        p.castShadow = true;
        grp.add(p);
      });
      var panelMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#ff5252'), roughness: 0.2, transparent: true, opacity: 0.78, emissive: new THREE.Color('#ff5252'), emissiveIntensity: 0.35, clearcoat: 0.6 });
      var panel = new THREE.Mesh(new THREE.BoxGeometry(alongX ? 1.5 : 0.1, 1.2, alongX ? 0.1 : 1.5), panelMat);
      if (alongX) panel.position.set(0, 0.72, 0.78); else panel.position.set(-0.78, 0.72, 0);
      panel.castShadow = true;
      grp.add(panel);
      var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8),
        new THREE.MeshStandardMaterial({ color: new THREE.Color('#ff5252'), emissive: new THREE.Color('#ff5252'), emissiveIntensity: 1.2 }));
      lamp.position.y = 0.68;
      panel.add(lamp);
      tile.obstacle = {
        type: 'gate', panel: panel, panelMat: panelMat, lampMat: lamp.material,
        period: Math.max(1.5, 1.75 - this.scoreVal * 0.002),
        offset: Math.random() * 1.7, openFrac: 0.55
      };
    }
  };

  SkyHopGame.prototype.gateOpen = function (tile) {
    var ob = tile.obstacle;
    if (!ob || ob.type !== 'gate') return true;
    var ph = (this.elapsed + ob.offset) % ob.period;
    return ph < ob.period * ob.openFrac;
  };

  // バーがプレイヤーの位置を薙いでいるか（支柱から見た角度で判定）
  SkyHopGame.prototype.sweepHits = function (tile) {
    var ob = tile.obstacle;
    if (!ob || ob.type !== 'sweep') return false;
    var pvx = tile.gx * TILE - 0.58, pvz = tile.gz * TILE - 0.58;
    var dx = this.player.position.x - pvx, dz = this.player.position.z - pvz;
    var dist = Math.hypot(dx, dz);
    if (dist > 1.95) return false;
    var dirAng = Math.atan2(-dz, dx);
    return Math.abs(wrapAngle(ob.ang - dirAng)) < 0.42;
  };

  SkyHopGame.prototype.knockOff = function (tile) {
    var p = this.player.position.clone(); p.y = 0.6;
    this.addBurst(p, new THREE.Color('#ff8a7a'), 14, 3);
    GK.SFX.play('break');
    this.startFall();
  };

  SkyHopGame.prototype.tileAt = function (gx, gz) {
    for (var i = 0; i < this.tiles.length; i++) if (this.tiles[i].gx === gx && this.tiles[i].gz === gz) return this.tiles[i];
    return null;
  };

  // タイルに着地：崩れタイマー開始
  SkyHopGame.prototype.activateTile = function (tile) {
    tile.state = 'active';
    tile.totalT = crumbleTotal(this.scoreVal);
    tile.crumbleT = tile.totalT;
    tile.warned = false;
  };

  // タイルの見た目を初期状態に戻す（震え・赤変のリセット）
  SkyHopGame.prototype.resetTileVisual = function (tile) {
    tile.mesh.position.set(tile.gx * TILE, 0, tile.gz * TILE);
    tile.mesh.scale.set(1, 1, 1);
    tile.mesh.material.color.copy(tile.baseColor);
  };

  // タイル崩落：破片を散らして落下状態へ
  SkyHopGame.prototype.crumbleTile = function (tile, aboard) {
    if (tile.state === 'falling' || tile.state === 'gone') return;
    tile.state = 'falling';
    tile.vy = 0;
    var p = tile.mesh.position.clone(); p.y = 0.1;
    this.addBurst(p, new THREE.Color('#ff8a7a'), 12, 2.6);
    GK.SFX.play('break');
    if (tile.gem) { this.scene.remove(tile.gem); tile.gem = null; }
    if (this.currentTile === tile) this.currentTile = null;
    if (aboard) this.startFall();
  };

  SkyHopGame.prototype.updateSub = function () {
    var warn = this.currentTile && this.currentTile.state === 'active' && this.currentTile.crumbleT <= WARN_TIME;
    var t = this.currentTile && this.currentTile.state === 'active' ? Math.max(0, this.currentTile.crumbleT).toFixed(1) : '—';
    this.api.setSub((warn ? '⚠️崩れる！ ' : '⏱ 足場 ') + t + '　💎 ' + this.gems + '　（左タップ:まっすぐ / 右タップ:右へ）');
  };

  SkyHopGame.prototype.hop = function (dir) {
    if (this.hopping || this.falling || this.over) return;
    var ngx = this.gx + (dir === 'right' ? 1 : 0);
    var ngz = this.gz + (dir === 'fwd' ? -1 : 0);
    var target = this.tileAt(ngx, ngz);
    // 閉まったゲートには跳べない：その場で跳ね返され、足場の時間だけが過ぎる
    if (target && target.obstacle && target.obstacle.type === 'gate' && !this.gateOpen(target)) {
      this.hopping = {
        from: this.player.position.clone(), to: this.player.position.clone(),
        t: 0, dur: 0.18, ok: true, blocked: true, tile: this.currentTile, ngx: this.gx, ngz: this.gz
      };
      GK.SFX.play('bounce');
      return;
    }
    // 離れたタイルは LEFT_DELAY 秒後に崩れる（後戻り不可）
    var cur = this.currentTile;
    if (cur && cur.state === 'active') {
      cur.state = 'left';
      cur.leftT = LEFT_DELAY;
      this.resetTileVisual(cur);
    }
    this.currentTile = null;
    this.hopping = {
      from: this.player.position.clone(),
      to: new THREE.Vector3(ngx * TILE, 0.55, ngz * TILE),
      t: 0, dur: 0.21, ok: !!target, tile: target, ngx: ngx, ngz: ngz, blocked: false
    };
    GK.SFX.play('hop');
  };

  SkyHopGame.prototype.update = function (dt, t) {
    this.elapsed += dt;

    // 障害物の見た目更新（バー回転／ゲート開閉）
    for (var oi = 0; oi < this.tiles.length; oi++) {
      var ot = this.tiles[oi], ob = ot.obstacle;
      if (!ob) continue;
      if (ob.type === 'sweep') {
        ob.ang = ob.angOffset + this.elapsed * (Math.PI * 2 / ob.period);
        ob.arm.rotation.y = ob.ang;
      } else if (ob.type === 'gate') {
        var open = this.gateOpen(ot);
        var targetY = open ? -0.62 : 0.72;
        ob.panel.position.y += (targetY - ob.panel.position.y) * Math.min(1, dt * 9);
        var col = open ? '#3ddc84' : '#ff5252';
        ob.panelMat.color.lerp(new THREE.Color(col), Math.min(1, dt * 8));
        ob.panelMat.emissive.copy(ob.panelMat.color);
        ob.lampMat.color.copy(ob.panelMat.color);
        ob.lampMat.emissive.copy(ob.panelMat.color);
      }
    }
    // 立っているタイルの回転バーに当たったら弾き飛ばされる
    if (this.currentTile && !this.hopping && !this.falling &&
        this.currentTile.obstacle && this.currentTile.obstacle.type === 'sweep' && this.sweepHits(this.currentTile)) {
      this.knockOff(this.currentTile);
    }

    if (this.hopping) {
      var h = this.hopping;
      h.t += dt / h.dur;
      var k = Math.min(1, h.t);
      this.player.position.lerpVectors(h.from, h.to, k);
      this.player.position.y = 0.55 + Math.sin(k * Math.PI) * 0.65;
      this.player.rotation.y = h.to.x !== h.from.x ? Math.PI / 2 : 0;
      if (k >= 1) {
        this.hopping = null;
        if (h.blocked) {
          // 跳ね返された：元のタイルに留まる（崩れタイマーは進んだまま）
        } else if (!h.ok) { this.startFall(); }
        else if (h.tile.obstacle && h.tile.obstacle.type === 'sweep' && this.sweepHits(h.tile)) {
          // バーが薙いでいる所へ着地してしまった
          this.gx = h.ngx; this.gz = h.ngz;
          this.knockOff(h.tile);
        } else {
          this.gx = h.ngx; this.gz = h.ngz;
          this.scoreVal++;
          this.currentTile = h.tile;
          this.activateTile(h.tile);
          if (h.tile.gem) {
            this.scene.remove(h.tile.gem); h.tile.gem = null;
            this.gems++; this.scoreVal += 4;
            // ジェムで今の足場が少し長持ち（上限はそのタイルの持ち時間）
            h.tile.crumbleT = Math.min(h.tile.totalT, h.tile.crumbleT + GEM_TIME_BONUS);
            GK.SFX.play('gem');
            this.addBurst(new THREE.Vector3(this.gx * TILE, 0.8, this.gz * TILE), GK.pastel(48, 95, 70), 10, 2.4);
          } else GK.SFX.play('tap');
          this.api.setScore(this.scoreVal);
          this.addNextTile(false);
        }
      }
    } else if (!this.falling) {
      this.player.position.y = 0.55 + Math.sin(t * 3.2) * 0.05;
    }

    if (this.falling) {
      this.player.position.y -= dt * 7;
      this.player.rotation.x -= dt * 4;
      if (this.player.position.y < -9) this.finish(this.scoreVal);
    }

    // タイルの崩れ進行（逆順ループ：落下し切ったタイルを除去するため）
    for (var i = this.tiles.length - 1; i >= 0; i--) {
      var tl = this.tiles[i];
      if (tl.state === 'active') {
        tl.crumbleT -= dt;
        if (tl.crumbleT <= 0) {
          this.crumbleTile(tl, true);
        } else if (tl.crumbleT <= WARN_TIME) {
          // 警告フェーズ：赤変＋震え＋沈み＋縮みで「もうすぐ崩れる」を明示
          if (!tl.warned) { tl.warned = true; GK.SFX.play('switch'); }
          var wk = 1 - tl.crumbleT / WARN_TIME; // 0→1
          tl.mesh.material.color.copy(tl.baseColor).lerp(WARN_COLOR, 0.3 + 0.7 * wk);
          var amp = 0.02 + 0.05 * wk;
          tl.mesh.position.x = tl.gx * TILE + (Math.random() - 0.5) * amp;
          tl.mesh.position.z = tl.gz * TILE + (Math.random() - 0.5) * amp;
          tl.mesh.position.y = -0.12 * wk;
          var sc = 1 - 0.07 * wk;
          tl.mesh.scale.set(sc, 1, sc);
        } else {
          // 安全フェーズ：持ち時間が減るにつれ少しずつ色が沈む（進み具合の目安）
          var sk = 1 - tl.crumbleT / tl.totalT; // 0→1
          tl.mesh.material.color.copy(tl.baseColor).lerp(WARN_COLOR, 0.18 * sk);
        }
      } else if (tl.state === 'left') {
        tl.leftT -= dt;
        if (tl.leftT <= 0) this.crumbleTile(tl, false);
      }
      if (tl.state === 'falling') {
        tl.vy -= 22 * dt;
        tl.mesh.position.y += tl.vy * dt;
        tl.mesh.rotation.x += dt * 1.6;
        tl.mesh.rotation.z += dt * 1.1;
        if (tl.mesh.position.y < -14) {
          this.scene.remove(tl.mesh);
          tl.state = 'gone';
          this.tiles.splice(i, 1);
        }
      }
    }
    // 古いタイルの掃除（残っている場合の保険：現在のタイルは消さない）
    while (this.tiles.length > 40) {
      var old = this.tiles[0];
      if (old === this.currentTile) break;
      this.tiles.shift();
      this.scene.remove(old.mesh);
      if (old.gem) this.scene.remove(old.gem);
    }

    // ジェムを回す
    for (var gi = 0; gi < this.tiles.length; gi++) {
      if (this.tiles[gi].gem) { this.tiles[gi].gem.rotation.y = t * 2.4; this.tiles[gi].gem.position.y = 0.62 + Math.sin(t * 3 + gi) * 0.06; }
    }
    // 雲と星をプレイヤーの周りに循環させる
    for (var ci2 = 0; ci2 < this.clouds.length; ci2++) {
      var cm = this.clouds[ci2];
      if (cm.position.z > this.player.position.z + 20) cm.position.z -= 40;
      if (cm.position.z < this.player.position.z - 26) cm.position.z += 40;
      if (cm.position.x < this.player.position.x - 22) cm.position.x += 40;
      if (cm.position.x > this.player.position.x + 22) cm.position.x -= 40;
    }
    // カメラ追従（引いた位置から：前方数タイルと後方の崩れるタイルを視界に）
    var camTarget = new THREE.Vector3(this.player.position.x + 5.6, 9.0, this.player.position.z + 7.4);
    this.camera.position.lerp(camTarget, Math.min(1, dt * 3.5));
    this.camera.lookAt(this.player.position.x + 1.0, 0.1, this.player.position.z - 1.0);
    this.updateSub();
  };

  SkyHopGame.prototype.startFall = function () {
    if (this.falling) return;
    this.falling = true;
    GK.SFX.play('fall');
    var self = this;
    setTimeout(function () { self.finish(self.scoreVal); }, 900);
  };

  /* ---- 検証用フック ---- */
  SkyHopGame.prototype.debugLandOn = function (tile) {
    this.hopping = null;
    this.falling = false;
    this.gx = tile.gx; this.gz = tile.gz;
    this.player.position.set(tile.gx * TILE, 0.55, tile.gz * TILE);
    this.player.rotation.set(0, 0, 0);
    this.currentTile = tile;
    this.activateTile(tile);
  };
  SkyHopGame.prototype.debugSetGate = function (tile, open) {
    var ob = tile.obstacle;
    if (!ob || ob.type !== 'gate') return;
    var targetPhase = open ? ob.period * 0.1 : ob.period * 0.8;
    ob.offset = targetPhase - this.elapsed;
  };
  SkyHopGame.prototype.debugAimSweep = function (tile) {
    var ob = tile.obstacle;
    if (!ob || ob.type !== 'sweep') return;
    var pvx = tile.gx * TILE - 0.58, pvz = tile.gz * TILE - 0.58;
    var dx = this.player.position.x - pvx, dz = this.player.position.z - pvz;
    var phi = Math.atan2(-dz, dx);
    ob.angOffset = phi - this.elapsed * (Math.PI * 2 / ob.period);
  };
  SkyHopGame.prototype.debugObstacles = function () {
    return this.tiles.filter(function (t) { return !!t.obstacle; })
      .map(function (t) { return { seq: t.seq, type: t.obstacle.type, gx: t.gx, gz: t.gz, period: t.obstacle.period }; });
  };

  window.GAMES.skyhop = {
    title: 'そらとびホップ', emoji: '☁️', desc: '浮かぶタイルを跳んで進もう。立った足場は崩れ、回るバーと開閉ゲートも待ち受ける！',
    howto: '左タップ:まっすぐ / 右タップ:右へ。足場は約3.2秒で崩れる！回るバーに当たると落下、ゲートは開いた瞬間に跳ぼう。ジェムで+4点＆足場が少し長持ち',
    create: function (api) { return new SkyHopGame(api); }
  };
})();
