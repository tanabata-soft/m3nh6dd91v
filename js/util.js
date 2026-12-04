/* 共通ユーティリティ: WebAudioシンセ効果音 / Three.jsステージ生成 / ゲーム基底 */
(function () {
  'use strict';

  /* ---------- 効果音（外部ファイルなし・WebAudioシンセ） ---------- */
  var SFX = {
    ctx: null, muted: localStorage.getItem('yumeiro_muted') === '1',
    ensure: function () {
      if (!this.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    },
    tone: function (freq, dur, type, vol, slideTo, delay) {
      if (this.muted) return;
      var ctx = this.ensure(); if (!ctx) return;
      var t0 = ctx.currentTime + (delay || 0);
      var osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.16, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + dur + 0.05);
    },
    play: function (name) {
      if (this.muted) return;
      switch (name) {
        case 'tap': this.tone(660, 0.08, 'sine', 0.12); break;
        case 'place': this.tone(420, 0.12, 'triangle', 0.2, 300); this.tone(840, 0.1, 'sine', 0.1, null, 0.03); break;
        case 'perfect': this.tone(880, 0.14, 'sine', 0.16); this.tone(1320, 0.18, 'sine', 0.14, null, 0.06); break;
        case 'gem': this.tone(1180, 0.1, 'sine', 0.14); this.tone(1560, 0.16, 'sine', 0.12, null, 0.05); break;
        case 'hop': this.tone(500, 0.1, 'sine', 0.12, 760); break;
        case 'bounce': this.tone(340, 0.07, 'square', 0.07, 420); break;
        case 'break': this.tone(980, 0.12, 'sawtooth', 0.08, 220); this.tone(1400, 0.08, 'sine', 0.1, null, 0.02); break;
        case 'switch': this.tone(740, 0.07, 'triangle', 0.13, 990); break;
        case 'fall': this.tone(520, 0.4, 'sine', 0.15, 90); break;
        case 'over': this.tone(392, 0.22, 'triangle', 0.16); this.tone(330, 0.22, 'triangle', 0.16, null, 0.18); this.tone(262, 0.4, 'triangle', 0.16, null, 0.36); break;
        case 'clear': this.tone(523, 0.14, 'sine', 0.15); this.tone(659, 0.14, 'sine', 0.15, null, 0.1); this.tone(784, 0.14, 'sine', 0.15, null, 0.2); this.tone(1047, 0.34, 'sine', 0.16, null, 0.3); break;
        case 'start': this.tone(523, 0.1, 'sine', 0.12); this.tone(784, 0.16, 'sine', 0.12, null, 0.08); break;
        case 'cut': this.tone(240, 0.09, 'square', 0.18, 65); this.tone(1500, 0.05, 'sine', 0.09, 700, 0.01); this.tone(90, 0.12, 'sine', 0.16, 55, 0.02); break;
        case 'laser': this.tone(1500, 0.1, 'sawtooth', 0.06, 620); break;
        case 'power': this.tone(587, 0.09, 'sine', 0.14); this.tone(880, 0.09, 'sine', 0.14, null, 0.07); this.tone(1175, 0.16, 'sine', 0.14, null, 0.14); break;
        case 'flip': this.tone(520, 0.09, 'triangle', 0.13, 880); break;
      }
    },
    toggleMute: function () {
      this.muted = !this.muted;
      localStorage.setItem('yumeiro_muted', this.muted ? '1' : '0');
      return this.muted;
    }
  };

  /* ---------- パステルカラー ---------- */
  function pastel(hue, sat, light) {
    var c = new THREE.Color();
    c.setHSL(((hue % 360) + 360) % 360 / 360, (sat == null ? 62 : sat) / 100, (light == null ? 68 : light) / 100);
    return c;
  }
  function glassMat(color, opacity) {
    return new THREE.MeshPhysicalMaterial({
      color: color, roughness: 0.18, metalness: 0.05,
      transparent: true, opacity: opacity == null ? 0.92 : opacity,
      clearcoat: 0.7, clearcoatRoughness: 0.25
    });
  }
  function stdMat(color, rough, metal) {
    return new THREE.MeshStandardMaterial({ color: color, roughness: rough == null ? 0.55 : rough, metalness: metal || 0 });
  }

  /* ---------- ステージ（レンダラ＋シーン＋ライト＋背景） ---------- */
  function createStage(container, opts) {
    opts = opts || {};
    var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.appendChild(renderer.domElement);

    var scene = new THREE.Scene();
    var top = new THREE.Color(opts.top || '#232a52'), bottom = new THREE.Color(opts.bottom || '#7a5ea8');
    scene.background = top.clone();
    scene.fog = new THREE.Fog(top.clone().lerp(bottom, 0.45), opts.fogNear || 18, opts.fogFar || 46);

    // グラデーション空：大きな背面球に頂点カラー風グラデーション用シェーダは使わず、半透明の大きな球＋フォグで代用
    var skyGeo = new THREE.SphereGeometry(90, 24, 16);
    var skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { cTop: { value: top }, cBottom: { value: bottom } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 cTop; uniform vec3 cBottom; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y * 0.5 + 0.5, 0.0, 1.0); gl_FragColor = vec4(mix(cBottom, cTop, pow(h, 0.8)), 1.0); }'
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    var hemi = new THREE.HemisphereLight(0xdfe8ff, 0x554a7a, 0.95);
    scene.add(hemi);
    var sun = new THREE.DirectionalLight(0xfff2dd, 1.6);
    sun.position.set(6, 12, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -14; sun.shadow.camera.right = 14;
    sun.shadow.camera.top = 16; sun.shadow.camera.bottom = -10;
    sun.shadow.camera.far = 40;
    sun.shadow.bias = -0.0004;
    scene.add(sun);
    var fill = new THREE.DirectionalLight(0xa8c8ff, 0.45);
    fill.position.set(-7, 5, -6);
    scene.add(fill);

    var camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.1, 220);
    return { renderer: renderer, scene: scene, camera: camera, sun: sun };
  }

  /* ---------- 小さな破片パーティクル ---------- */
  function burst(scene, pos, color, count, speed) {
    var geo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    var mat = stdMat(color, 0.4);
    var parts = [];
    for (var i = 0; i < (count || 10); i++) {
      var m = new THREE.Mesh(geo, mat);
      m.position.copy(pos);
      var a = Math.random() * Math.PI * 2, up = Math.random() * 0.9 + 0.3;
      parts.push({ mesh: m, vx: Math.cos(a) * (Math.random() * 0.6 + 0.3) * (speed || 3), vy: up * (speed || 3), vz: Math.sin(a) * (Math.random() * 0.6 + 0.3) * (speed || 3), life: 0.7 + Math.random() * 0.3 });
      scene.add(m);
    }
    return {
      update: function (dt) {
        for (var i = parts.length - 1; i >= 0; i--) {
          var p = parts[i]; p.life -= dt;
          if (p.life <= 0) { scene.remove(p.mesh); parts.splice(i, 1); continue; }
          p.vy -= 9 * dt;
          p.mesh.position.x += p.vx * dt; p.mesh.position.y += p.vy * dt; p.mesh.position.z += p.vz * dt;
          p.mesh.rotation.x += dt * 6; p.mesh.rotation.y += dt * 8;
          var s = Math.min(1, p.life * 2); p.mesh.scale.set(s, s, s);
        }
        return parts.length > 0;
      },
      dispose: function () { parts.forEach(function (p) { scene.remove(p.mesh); }); geo.dispose(); mat.dispose(); }
    };
  }

  /* ---------- ゲーム基底クラス ---------- */
  function BaseGame(api, opts) {
    this.api = api;
    var st = createStage(api.container, opts || {});
    this.renderer = st.renderer; this.scene = st.scene; this.camera = st.camera; this.sun = st.sun;
    this.canvas = this.renderer.domElement;
    this.paused = false; this.over = false; this.destroyed = false;
    this._raf = 0; this._last = 0; this._bursts = [];
    this._listeners = [];
    var self = this;
    this._onResize = function () {
      var w = api.container.clientWidth, h = api.container.clientHeight;
      if (!w || !h) return;
      self.camera.aspect = w / h; self.camera.updateProjectionMatrix();
      self.renderer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);
  }
  BaseGame.prototype.listen = function (target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    this._listeners.push({ target: target, type: type, fn: fn });
  };
  BaseGame.prototype.addBurst = function (pos, color, count, speed) {
    this._bursts.push(burst(this.scene, pos, color, count, speed));
  };
  BaseGame.prototype.startLoop = function (update) {
    var self = this;
    this._last = performance.now();
    function frame(now) {
      if (self.destroyed) return;
      self._raf = requestAnimationFrame(frame);
      var dt = Math.min(0.05, (now - self._last) / 1000);
      self._last = now;
      if (!self.paused && !self.over) update(dt, now / 1000);
      for (var i = self._bursts.length - 1; i >= 0; i--) {
        if (!self._bursts[i].update(dt)) { self._bursts[i].dispose(); self._bursts.splice(i, 1); }
      }
      self.renderer.render(self.scene, self.camera);
    }
    this._raf = requestAnimationFrame(frame);
  };
  BaseGame.prototype.finish = function (score, title) {
    if (this.over) return;
    this.over = true;
    this.api.gameOver(score, title);
  };
  BaseGame.prototype.destroy = function () {
    this.destroyed = true;
    cancelAnimationFrame(this._raf);
    window.removeEventListener('resize', this._onResize);
    this._listeners.forEach(function (l) { l.target.removeEventListener(l.type, l.fn); });
    this._bursts.forEach(function (b) { b.dispose(); });
    this.scene.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { m.dispose(); }); }
    });
    this.renderer.dispose();
    if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
  };

  function bestKey(id) { return 'yumeiro_best_' + id; }
  function getBest(id) { return parseInt(localStorage.getItem(bestKey(id)) || '0', 10) || 0; }
  function setBest(id, v) { if (v > getBest(id)) { localStorage.setItem(bestKey(id), String(v)); return true; } return false; }

  window.GK = {
    SFX: SFX, pastel: pastel, glassMat: glassMat, stdMat: stdMat,
    createStage: createStage, BaseGame: BaseGame, getBest: getBest, setBest: setBest
  };
  window.GAMES = {};
})();
