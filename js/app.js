/* アプリ本体: ホーム画面 / ゲーム起動・終了 / HUD / 一時停止 / ベストスコア */
(function () {
  'use strict';
  var ORDER = ['stack', 'skyhop', 'cucumber', 'silhouette', 'break'];
  try { localStorage.removeItem('yumeiro_best_puzzle'); } catch (e) {} // 廃止した ぴかぴかキューブ のベストを掃除
  var $ = function (id) { return document.getElementById(id); };

  var homeScreen = $('home-screen'), gameScreen = $('game-screen');
  var stage = $('stage');
  var current = null; // { id, instance }
  var started = false;

  function muteLabel() { return GK.SFX.muted ? '🔇' : '🔊'; }
  function refreshMute() { $('mute-btn').textContent = muteLabel(); $('mute-btn-home').textContent = muteLabel(); }
  function toggleMute() { GK.SFX.toggleMute(); refreshMute(); if (!GK.SFX.muted) GK.SFX.play('tap'); }
  $('mute-btn').addEventListener('click', toggleMute);
  $('mute-btn-home').addEventListener('click', toggleMute);
  refreshMute();

  /* ---------- ホーム ---------- */
  function buildHome() {
    var list = $('game-list');
    list.innerHTML = '';
    ORDER.forEach(function (id) {
      var g = window.GAMES[id];
      var btn = document.createElement('button');
      btn.className = 'game-card';
      btn.innerHTML = '<span class="emoji"></span><span><h3></h3><p></p></span><span class="best">BEST<b></b></span>';
      btn.querySelector('.emoji').textContent = g.emoji;
      btn.querySelector('h3').textContent = g.title;
      btn.querySelector('p').textContent = g.desc;
      btn.querySelector('.best b').textContent = GK.getBest(id);
      btn.addEventListener('click', function () { GK.SFX.ensure(); GK.SFX.play('tap'); openGame(id); });
      list.appendChild(btn);
    });
  }

  /* ---------- ゲーム画面 ---------- */
  function showOverlay(id) {
    ['start-overlay', 'over-overlay', 'pause-overlay'].forEach(function (o) { $(o).classList.add('hidden'); });
    if (id) $(id).classList.remove('hidden');
  }

  function openGame(id) {
    destroyCurrent();
    var g = window.GAMES[id];
    homeScreen.classList.add('hidden');
    gameScreen.classList.remove('hidden');
    $('hud-title').textContent = g.title;
    $('hud-score').textContent = '0';
    $('hud-sub').textContent = '';
    $('start-emoji').textContent = g.emoji;
    $('start-title').textContent = g.title;
    $('start-howto').textContent = g.howto;
    $('start-best').textContent = '🏆 ベストスコア: ' + GK.getBest(id);
    showOverlay('start-overlay');
    started = false;

    var api = {
      container: stage,
      setScore: function (v) { $('hud-score').textContent = v; },
      setSub: function (t) { $('hud-sub').textContent = t; },
      gameOver: function (score, title) { onGameOver(id, score, title); }
    };
    current = { id: id, instance: g.create(api) };
    current.instance.paused = true; // スタート待ち
  }

  function startPlay() {
    if (!current) return;
    showOverlay(null);
    started = true;
    current.instance.paused = false;
    GK.SFX.play('start');
  }

  function onGameOver(id, score, title) {
    var isNew = GK.setBest(id, score);
    if (!title) GK.SFX.play('over');
    $('over-title').textContent = title || 'ゲームオーバー';
    $('over-score').textContent = 'スコア: ' + score;
    $('over-best').textContent = '🏆 ベストスコア: ' + GK.getBest(id);
    $('over-new').classList.toggle('hidden', !isNew);
    showOverlay('over-overlay');
  }

  function destroyCurrent() {
    if (current) { try { current.instance.destroy(); } catch (e) {} current = null; }
    stage.innerHTML = '';
  }

  function backToHome() {
    destroyCurrent();
    started = false;
    gameScreen.classList.add('hidden');
    homeScreen.classList.remove('hidden');
    buildHome();
  }

  $('start-btn').addEventListener('click', startPlay);
  $('start-back-btn').addEventListener('click', backToHome);
  $('back-btn').addEventListener('click', backToHome);
  $('retry-btn').addEventListener('click', function () { if (current) openGame(current.id); startPlay(); });
  $('over-back-btn').addEventListener('click', backToHome);
  $('pause-btn').addEventListener('click', function () {
    if (!current || !started || current.instance.over) return;
    current.instance.paused = true;
    showOverlay('pause-overlay');
  });
  $('resume-btn').addEventListener('click', function () {
    if (!current) return;
    showOverlay(null);
    current.instance.paused = false;
  });
  $('pause-back-btn').addEventListener('click', backToHome);

  // ゲーム中は画面スクロール・ピンチを抑止
  document.addEventListener('touchmove', function (e) {
    if (!gameScreen.classList.contains('hidden')) e.preventDefault();
  }, { passive: false });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  buildHome();
})();
