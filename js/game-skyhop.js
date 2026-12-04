/* ② SKY HOP — そらとびホップ: 浮島タイルを跳んで進む。左タップ=前進 / 右タップ=右へ */
(function () {
  'use strict';
  var TILE = 1.55;

  function SkyHopGame(api) {
    GK.BaseGame.call(this, api, { top: '#27306b', bottom: '#c98bb9', fogNear: 16, fogFar: 40 });
    var self = this;
    this.tiles = [];       // {mesh, gx, gz, gem}
    this.gx = 0; this.gz = 0;
    this.scoreVal = 0; this.gems = 0;
    this.timeLeft = 6; this.maxTime = 6;
    this.hopping = null;   // {from,to,t}
    this.falling = false;
    this.elapsed = 0;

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
    this.updateSub();

    this.listen(this.canvas, 'pointerdown', function (e) {
      e.preventDefault();
      var rect = self.canvas.getBoundingClientRect();
      var x = (e.clientX - rect.left) / rect.width;
      self.hop(x < 0.5 ? 'fwd' : 'right');
    }, { passive: false });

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
    var geo = new THREE.BoxGeometry(TILE * 0.92, 0.34, TILE * 0.92);
    var mesh = new THREE.Mesh(geo, GK.glassMat(GK.pastel(hue, 58, 64), 0.95));
    mesh.position.set(gx * TILE, 0, gz * TILE);
    mesh.receiveShadow = true; mesh.castShadow = true;
    this.scene.add(mesh);
    var tile = { mesh: mesh, gx: gx, gz: gz, gem: null, born: this.elapsed || 0 };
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

  SkyHopGame.prototype.updateSub = function () {
    this.api.setSub('⏱ ' + Math.max(0, this.timeLeft).toFixed(1) + '　💎 ' + this.gems + '　（左タップ:まっすぐ / 右タップ:右へ）');
  };

  SkyHopGame.prototype.hop = function (dir) {
    if (this.hopping || this.falling || this.over) return;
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
    // 制限時間（進むほど短くなる）
    this.timeLeft -= dt;
    if (this.timeLeft <= 0 && !this.falling) { this.startFall(); }
    this.maxTime = Math.max(2.6, 6 - this.scoreVal * 0.05);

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
          this.timeLeft = Math.min(this.maxTime, this.timeLeft + 0.85);
          if (h.tile.gem) {
            this.scene.remove(h.tile.gem); h.tile.gem = null;
            this.gems++; this.scoreVal += 4;
            this.timeLeft = Math.min(this.maxTime, this.timeLeft + 0.5);
            GK.SFX.play('gem');
            this.addBurst(new THREE.Vector3(this.gx * TILE, 0.8, this.gz * TILE), GK.pastel(48, 95, 70), 10, 2.4);
          } else GK.SFX.play('tap');
          this.api.setScore(this.scoreVal);
          this.addNextTile(false);
          // 古いタイルを掃除
          while (this.tiles.length > 34) {
            var old = this.tiles.shift();
            this.scene.remove(old.mesh);
            if (old.gem) this.scene.remove(old.gem);
          }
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

    // ジェムを回す
    for (var i = 0; i < this.tiles.length; i++) {
      if (this.tiles[i].gem) { this.tiles[i].gem.rotation.y = t * 2.4; this.tiles[i].gem.position.y = 0.62 + Math.sin(t * 3 + i) * 0.06; }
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
    title: 'そらとびホップ', emoji: '☁️', desc: '浮かぶタイルをピョンピョン跳んで、どこまでも進もう',
    howto: '左タップでまっすぐ、右タップで右のタイルへ。時間切れと落下に注意！',
    create: function (api) { return new SkyHopGame(api); }
  };
})();
