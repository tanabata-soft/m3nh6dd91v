/* ② SKY HOP — そらとびホップ: 浮島タイルを跳んで進む。左タップ=前進 / 右タップ=右へ
   足場崩れ仕様（v1.2.0）: 立ったタイルは一定時間で崩れる。警告フェーズ（赤変＋震え＋沈み）→崩落。
   離れたタイルも少し遅れて崩れ落ちるので、後戻りはできない。 */
(function () {
  'use strict';
  var TILE = 1.55;
  var WARN_TIME = 1.0;      // 警告フェーズの長さ（秒）
  var LEFT_DELAY = 1.2;     // 離れたタイルが崩れ始めるまでの遅延（秒）
  var GEM_TIME_BONUS = 0.5; // ジェム取得で今の足場が延びる時間（秒）
  var WARN_COLOR = new THREE.Color('#ff4040');

  // 足場の持ち時間: 開始 3.2秒（安全 2.2秒＋警告 1.0秒）、スコアが増えるほど短縮、下限 2.0秒
  function crumbleTotal(score) {
    return Math.max(2.0, 3.2 - score * 0.02);
  }

  function SkyHopGame(api) {
    GK.BaseGame.call(this, api, { top: '#27306b', bottom: '#c98bb9', fogNear: 16, fogFar: 40 });
    var self = this;
    this.tiles = [];       // {mesh, gx, gz, gem, baseColor, state, crumbleT, totalT, leftT, vy, warned}
    this.gx = 0; this.gz = 0;
    this.scoreVal = 0; this.gems = 0;
    this.hopping = null;   // {from,to,t}
    this.falling = false;
    this.elapsed = 0;
    this.currentTile = null;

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
      cl.position.set((Math.random() - 0.5) * 26, -3 - Math.random() * 5, (Math.random() - 0.5) * 26 - 6);
      cl.scale.set(1.8 + Math.random() * 1.6, 0.5, 1.1);
      this.scene.add(cl);
      this.clouds.push(cl);
    }
    var sGeo = new THREE.SphereGeometry(0.07, 6, 6);
    var sMat = GK.stdMat(new THREE.Color('#ffe9f6'), 0.6);
    for (var si = 0; si < 30; si++) {
      var st2 = new THREE.Mesh(sGeo, sMat);
      st2.position.set((Math.random() - 0.5) * 30, 3 + Math.random() * 7, (Math.random() - 0.5) * 30 - 6);
      this.scene.add(st2);
      this.clouds.push(st2);
    }

    for (var i = 0; i < 26; i++) this.addNextTile(i === 0);
    // 最初のタイルに立っているので、そこから崩れタイマーを開始
    this.currentTile = this.tiles[0];
    this.activateTile(this.currentTile);
    this.updateSub();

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
    if (!isFirst) {
      if (Math.random() < 0.52) gz -= 1; else gx += 1;
    }
    var hue = 210 + ((gx - gz) * 9 % 90);
    var col = GK.pastel(hue, 58, 64);
    var geo = new THREE.BoxGeometry(TILE * 0.92, 0.34, TILE * 0.92);
    var mesh = new THREE.Mesh(geo, GK.glassMat(col, 0.95));
    mesh.position.set(gx * TILE, 0, gz * TILE);
    mesh.receiveShadow = true; mesh.castShadow = true;
    this.scene.add(mesh);
    var tile = { mesh: mesh, gx: gx, gz: gz, gem: null, baseColor: col, state: 'idle', crumbleT: 0, totalT: 0, leftT: 0, vy: 0, warned: false };
    // たまにジェム
    if (!isFirst && Math.random() < 0.3) {
      var gemGeo = new THREE.OctahedronGeometry(0.22);
      var gem = new THREE.Mesh(gemGeo, new THREE.MeshStandardMaterial({ color: GK.pastel(48, 95, 68), emissive: GK.pastel(48, 90, 40), emissiveIntensity: 0.7, roughness: 0.2 }));
      gem.position.set(gx * TILE, 0.62, gz * TILE);
      this.scene.add(gem);
      tile.gem = gem;
    }
    this.tiles.push(tile);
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
    // 離れたタイルは LEFT_DELAY 秒後に崩れる（後戻り不可）
    var cur = this.currentTile;
    if (cur && cur.state === 'active') {
      cur.state = 'left';
      cur.leftT = LEFT_DELAY;
      this.resetTileVisual(cur);
    }
    this.currentTile = null;
    var ngx = this.gx + (dir === 'right' ? 1 : 0);
    var ngz = this.gz + (dir === 'fwd' ? -1 : 0);
    var target = this.tileAt(ngx, ngz);
    this.hopping = {
      from: this.player.position.clone(),
      to: new THREE.Vector3(ngx * TILE, 0.55, ngz * TILE),
      t: 0, dur: 0.21, ok: !!target, tile: target, ngx: ngx, ngz: ngz
    };
    GK.SFX.play('hop');
  };

  SkyHopGame.prototype.update = function (dt, t) {
    this.elapsed += dt;

    if (this.hopping) {
      var h = this.hopping;
      h.t += dt / h.dur;
      var k = Math.min(1, h.t);
      this.player.position.lerpVectors(h.from, h.to, k);
      this.player.position.y = 0.55 + Math.sin(k * Math.PI) * 0.65;
      this.player.rotation.y = h.to.x !== h.from.x ? Math.PI / 2 : 0;
      if (k >= 1) {
        this.hopping = null;
        if (!h.ok) { this.startFall(); }
        else {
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
    while (this.tiles.length > 34) {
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
      if (cm.position.z > this.player.position.z + 16) cm.position.z -= 32;
      if (cm.position.z < this.player.position.z - 22) cm.position.z += 32;
      if (cm.position.x < this.player.position.x - 18) cm.position.x += 32;
      if (cm.position.x > this.player.position.x + 18) cm.position.x -= 32;
    }
    // カメラ追従（斜め上から）
    var target = new THREE.Vector3(this.gx * TILE + 3.4, 5.6, this.gz * TILE + 4.6);
    this.camera.position.lerp(target, Math.min(1, dt * 4));
    this.camera.lookAt(this.player.position.x, 0.2, this.player.position.z);
    this.updateSub();
  };

  SkyHopGame.prototype.startFall = function () {
    if (this.falling) return;
    this.falling = true;
    GK.SFX.play('fall');
    var self = this;
    setTimeout(function () { self.finish(self.scoreVal); }, 900);
  };

  window.GAMES.skyhop = {
    title: 'そらとびホップ', emoji: '☁️', desc: '浮かぶタイルを跳んで進もう。立った足場はどんどん崩れていく！',
    howto: '左タップ:まっすぐ / 右タップ:右へ。立った足場は約3.2秒（進むほど短く、最短2秒）で崩れる！赤く震えたらすぐ跳ぼう。ジェムで+4点＆足場が少し長持ち',
    create: function (api) { return new SkyHopGame(api); }
  };
})();
