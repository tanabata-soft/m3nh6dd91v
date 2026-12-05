/* ③ きゅうり切り — CUCUMBER CUT: 流れる包丁をタップで落とし、お題の数に等分する
v1.4.0 改修:
- 形状: Lathe（旋盤）プロファイルで成形。左端は丸く閉じた先端、胴はほぼ均一（わずかな自然変化）、
右端はやや長く緩やかにすぼんで丸い先端＋ヘタ。平らな円柱端はどこにも無い。
切断ピースも同じプロファイルの区間 [a,b] から生成するので、端ピースは先細り・中間ピースは胴の断面になる。
長さ/直径比は約4.7:1（実物に近い）。切断計算はまっすぐな中心軸のまま。
- 評価は毎ラウンド即時表示。合格条件 = 合計70点以上 かつ 個数がお題Nと完全一致（個数違いは均等でも不合格）。
不合格なら同じお題で再挑戦のみ（次へ進めない）。合格で次レベルへ。
- レベルラダー制: N = 3,4,5,6,7,8,9,10,12,14,16（全11レベル）。Lv9（N=12）からは「薄切り」。
最終レベル合格で完走画面（薄切りマスター）。
- 包丁の通過時間は N に応じて 5.0 + 0.45×N 秒（N=3→6.35秒≒従来の6.5秒感、N=16→12.2秒）。
- 採点は2部構成: 個数点（50点：個数がお題Nと一致で満点、1個ずれるごとに-15）＋均等点（50点：ピース長のばらつき）。
合計点（合格したラウンドのみ加算）がスコア。ベストは2本立て:
①最高クリアレベル … 別キー yumeiro_best_cucumber_level に保存し、スタート画面に主表示
②最高合計点 … 標準キー（ホーム表示）。どちらも破棄時／完走時に保存される。 */
(function () {
'use strict';
var L = 6.4; // きゅうりの長さ（x: -L/2..L/2）
var R = 0.68; // 最大半径（L/(2R) ≒ 4.7: 実物の細長さ）
var LADDER = [3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16]; // レベル1..11 のお題N
var PASS_SCORE = 70; // 合格ライン（合計点）
var CUT_ANIM = 0.3; // 包丁の切り下ろしアニメ時間
var GAP = 0.05; // 切断後に常時見えるピース間の隙間
var BEST_LEVEL_KEY = 'yumeiro_best_cucumber_level';

function sweepTime(n) { return 5.0 + 0.45 * n;} // 包丁の左端→右端の通過時間（秒）
function isThin(n) { return n >= 12;} // 薄切りレベル（Lv9〜）

// 半径プロファイル r(x): 左端は丸く閉じ、右端（ヘタ側）は長く緩やかにすぼむ
function radiusAt(x) {
var t = (x + L / 2) / L;
t = Math.max(0, Math.min(1, t));
var r;
if (t < 0.10) { // 左先端: ドーム状に膨らむ
var u = t / 0.10;
r = Math.sqrt(Math.max(0, 1 - (1 - u) * (1 - u)));
} else if (t > 0.84) { // 右先端: 長く緩やかなテーパーで丸く閉じる
var v = Math.max(0, Math.min(1, (t - 0.84) / 0.16));
r = Math.pow(Math.max(0, Math.cos(v * Math.PI / 2)), 0.55);
} else { // 胴: ほぼ均一、わずかな自然の凹凸
var s = (t - 0.10) / 0.74;
r = 1 - 0.02 * Math.sin(s * Math.PI) + 0.005 * Math.sin(t * 20);
}
return Math.max(0.0015, R * r);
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
g.fillStyle = Math.random() < 0.6? 'rgba(230,245,200,0.35)': 'rgba(15,60,22,0.3)';
var r = 1 + Math.random() * 1.8;
g.beginPath(); g.arc(Math.random() * 512, Math.random() * 128, r, 0, Math.PI * 2); g.fill();
}
var tex = new THREE.CanvasTexture(cv);
tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
tex.colorSpace = THREE.SRGBColorSpace;
return tex;
}

// 断面テクスチャ: 薄緑の果肉＋明るい中心＋種のパターン
function faceTexture() {
var cv = document.createElement('canvas');
cv.width = cv.height = 160;
var g = cv.getContext('2d');
var cx = 80, cy = 80;
var rg = g.createRadialGradient(cx, cy, 6, cx, cy, 80);
rg.addColorStop(0, '#eef6cf');
rg.addColorStop(0.55, '#d7ecab');
rg.addColorStop(0.88, '#b7d97e');
rg.addColorStop(1, '#a5cf6d');
g.fillStyle = rg;
g.beginPath(); g.arc(cx, cy, 80, 0, Math.PI * 2); g.fill();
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
function fmtPct(v) { return v.toFixed(1) + '%';}
function fmtDev(v) { return '(' + (v >= 0? '+': '') + v.toFixed(1) + ')';}
var CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯'];

function CukeGame(api) {
GK.BaseGame.call(this, api, { top: '#274a3a', bottom: '#a8c69f', fogNear: 24, fogFar: 60});
var self = this;
window.__cuke = this; // 検証用フック

this.level = 1; // 1..LADDER.length
this.targetN = LADDER[0];
this.passTime = sweepTime(this.targetN);
this.totalScore = 0;
this.cuts = [];
this.levelResults = []; // 合格したレベルの結果 {level,N,m,pieces,countScore,equalScore,score,stars}
this.lastResult = null; // 直近ラウンドの評価（合否つき）
this.phase = 'ready'; // ready | cutting | judge | eval | done
this.phaseT = 0;
this.knifeX = -L / 2 - 0.4;
this.cutT = -1;
this.judgePieces = null;
this.bestLevel = parseInt(localStorage.getItem(BEST_LEVEL_KEY) || '0', 10) || 0;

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
this.capMat = new THREE.MeshStandardMaterial({ map: faceTexture(), roughness: 0.5});
this.capGeo = new THREE.CircleGeometry(1, 26);
this.stemMat = GK.stdMat(new THREE.Color('#4a7c3a'), 0.7);
this.cukeGroup = new THREE.Group();
this.scene.add(this.cukeGroup);

// ガイド線: 包丁の真下に光るリング＋半透明の円盤（その位置の半径に追随）
this.guide = new THREE.Group();
var ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 10, 44),
new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff59d')}));
ring.rotation.y = Math.PI / 2; // 面をYZ平面へ（軸=X）
this.guide.add(ring);
var disc = new THREE.Mesh(new THREE.CircleGeometry(1, 30),
new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff59d'), transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false}));
disc.rotation.y = Math.PI / 2;
this.guide.add(disc);
this.guideRing = ring;
this.guideDisc = disc;
this.guide.visible = false;
this.scene.add(this.guide);

// 包丁：刃（YZ面の薄い板）＋柄
this.knife = new THREE.Group();
var blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.85, 2.1),
new THREE.MeshStandardMaterial({ color: new THREE.Color('#e8edf5'), roughness: 0.15, metalness: 0.85}));
blade.position.y = 0.4;
blade.castShadow = true;
this.knife.add(blade);
var edge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.22, 2.1),
new THREE.MeshStandardMaterial({ color: new THREE.Color('#ffffff'), roughness: 0.05, metalness: 0.9, emissive: new THREE.Color('#aaccff'), emissiveIntensity: 0.25}));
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

this.buildEvalPanel();
this.startRound();
this.listen(this.canvas, 'pointerdown', function (e) { e.preventDefault(); self.tapCut();}, { passive: false});
this.startLoop(function (dt, t) { self.update(dt, t);});
}
CukeGame.prototype = Object.create(GK.BaseGame.prototype);
CukeGame.prototype.constructor = CukeGame;

/* ---------- ラウンド開始 ---------- */
CukeGame.prototype.startRound = function () {
this.targetN = LADDER[this.level - 1];
this.passTime = sweepTime(this.targetN);
this.cuts = [];
this.lastResult = null;
this.judgePieces = null;
this.knifeX = -L / 2 - 0.4;
this.cutT = -1;
this.phase = 'ready';
this.phaseT = 0.9;
this.hideEval();
this.buildPieces(null); // まるごと1本
this.updateSub();
this.api.setScore(this.totalScore);
};

/* ---------- ピース生成（プロファイル区間から） ---------- */
// 区間 [a,b] の Lathe ジオメトリ。中心を原点に寄せ、回転で軸をX方向へ向ける前提。
CukeGame.prototype.pieceGeometry = function (a, b) {
var len = b - a;
var steps = Math.max(2, Math.ceil(len / 0.08));
var pts = [];
for (var i = 0; i <= steps; i++) {
var x = a + len * i / steps;
pts.push(new THREE.Vector2(radiusAt(x), x));
}
var geo = new THREE.LatheGeometry(pts, 30);
geo.translate(0, -(a + b) / 2, 0);
return geo;
};
// 切り口の断面ディスク（局所座標: ピース中心基準）。自然な先端（半径ほぼ0）には付けない。
CukeGame.prototype.capMesh = function (x, cx, facing) {
var r = radiusAt(x);
if (r < 0.04) return null;
var m = new THREE.Mesh(this.capGeo, this.capMat);
m.scale.set(r, r, 1);
m.rotation.y = facing > 0? Math.PI / 2: -Math.PI / 2;
m.position.set(x - cx, 0, 0);
return m;
};

// cuts 配列（または null=未切断）からピース群を再構築する。
// 論理上の区間 [a,b] は採点用に保持し、見た目だけ隙間ぶんずらす。
CukeGame.prototype.buildPieces = function (cuts) {
while (this.cukeGroup.children.length) {
var ch = this.cukeGroup.children.pop();
this.cukeGroup.remove(ch);
var capGeoRef = this.capGeo;
ch.traverse(function (o) { if (o.geometry && o.geometry !== capGeoRef) o.geometry.dispose(); });
}
var bounds = [-L / 2].concat((cuts || []).slice().sort(function (a, b) { return a - b;})).concat([L / 2]);
this.pieceMeshes = [];
var segs = [];
for (var i = 0; i < bounds.length - 1; i++) {
if (bounds[i + 1] - bounds[i] >= 0.02) segs.push([bounds[i], bounds[i + 1]]);
}
var n = segs.length;
for (var j = 0; j < n; j++) {
var a = segs[j][0], b = segs[j][1], len = b - a;
var cx = (a + b) / 2;
var grp = new THREE.Group();
var body = new THREE.Mesh(this.pieceGeometry(a, b), this.skinMat);
body.rotation.z = -Math.PI / 2; // Latheの軸(+Y)をX方向へ
body.castShadow = true; body.receiveShadow = true;
grp.add(body);
var capL = this.capMesh(a, cx, -1); if (capL) grp.add(capL);
var capR = this.capMesh(b, cx, +1); if (capR) grp.add(capR);
// ヘタ（右端＝すぼむ側のピースだけ）
if (b >= L / 2 - 0.001) {
var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.1, 0.46, 10), this.stemMat);
stem.rotation.z = -Math.PI / 2 + 0.35;
stem.position.set((L / 2 - cx) + 0.16, 0.07, 0);
stem.castShadow = true;
grp.add(stem);
}
var gapOff = (j - (n - 1) / 2) * GAP;
grp.position.set(cx + gapOff, 0, 0);
this.cukeGroup.add(grp);
this.pieceMeshes.push({ mesh: grp, a: a, b: b, len: len, cx: cx, gapOff: gapOff});
}
return this.pieceMeshes;
};

CukeGame.prototype.updateSub = function () {
if (this.phase === 'judge' || this.phase === 'eval') return;
var thin = isThin(this.targetN)? '': '';
this.api.setSub('🥒 Lv.' + this.level + '/' + LADDER.length + '　お題： ' + this.targetN + '等分' + thin +
'　切った回数: ' + this.cuts.length + '/' + (this.targetN - 1) + '　合格: 70点以上＆個数ピッタリ');
};

CukeGame.prototype.tapCut = function () {
if (this.over || this.phase!== 'cutting' || this.cutT >= 0) return;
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

/* ---------- 採点（毎ラウンド）と合否 ---------- */
CukeGame.prototype.judge = function () {
this.phase = 'judge';
this.phaseT = 1.5;
var pieces = this.buildPieces(this.cuts);
this.judgePieces = pieces;
var m = pieces.length, N = this.targetN;
var countScore = Math.max(0, 50 - 15 * Math.abs(m - N));
var mean = L / m;
var sq = 0;
pieces.forEach(function (p) { sq += (p.len - mean) * (p.len - mean);});
var cv = mean > 0? Math.sqrt(sq / m) / mean: 1;
var equalScore = Math.round(50 * Math.max(0, 1 - cv * 2.0));
var score = countScore + equalScore;
var ideal = 100 / N;
var pass = (m === N) && (score >= PASS_SCORE);
var result = {
level: this.level, N: N, m: m, countScore: countScore, equalScore: equalScore,
score: score, stars: starsFor(score), pass: pass,
failReason: pass? '': (m!== N? '個数がお題と違うので不合格': '均等さが足りないので不合格（' + PASS_SCORE + '点必要）'),
pieces: pieces.map(function (p) {
var pct = p.len / L * 100;
return { pct: pct, ideal: ideal, dev: pct - ideal};
})
};
this.lastResult = result;
if (pass) {
this.totalScore += score;
this.levelResults.push(result);
if (this.level > this.bestLevel) {
this.bestLevel = this.level;
localStorage.setItem(BEST_LEVEL_KEY, String(this.bestLevel));
}
this.api.setScore(this.totalScore);
GK.SFX.play('clear');
} else {
GK.SFX.play('over');
}
this.api.setSub((pass? '🎉 合格！ ': '💦 不合格… ') + score + '点 ' + result.stars);
};

/* ---------- 評価パネル（毎ラウンド表示） ---------- */
CukeGame.prototype.buildEvalPanel = function () {
var panel = document.createElement('div');
panel.className = 'overlay hidden';
panel.innerHTML = '<div class="card cuke-eval-card"><div class="cuke-stamp"></div><h2 class="cuke-eval-title"></h2>' +
'<div class="cuke-eval-body"></div>' +
'<button class="primary-btn cuke-eval-btn"></button></div>';
this.api.container.appendChild(panel);
this.evalPanel = panel;
this.evalStamp = panel.querySelector('.cuke-stamp');
this.evalTitle = panel.querySelector('.cuke-eval-title');
this.evalBody = panel.querySelector('.cuke-eval-body');
this.evalBtn = panel.querySelector('.cuke-eval-btn');
var self = this;
this.evalBtn.addEventListener('click', function () { self.onEvalAction();});
};
CukeGame.prototype.hideEval = function () { if (this.evalPanel) this.evalPanel.classList.add('hidden');};
CukeGame.prototype.showEval = function () {
var r = this.lastResult;
if (!r) return;
this.phase = 'eval';
var thin = isThin(r.N)? '': '';
this.evalStamp.textContent = r.pass? '🎉 合格！': '💦 不合格';
this.evalStamp.className = 'cuke-stamp ' + (r.pass? 'pass': 'fail');
this.evalTitle.textContent = 'Lv.' + r.level + ' 結果' + thin;
var html = '<p>お題 <b>' + r.N + '個</b> → 実際 <b>' + r.m + '個</b></p>' +
'<div class="cuke-round"><span class="cuke-pieces">理想 ' + fmtPct(r.pieces.length? r.pieces[0].ideal: 0) + ' ／ ' +
r.pieces.map(function (p, i) { return CIRCLED[i] + fmtPct(p.pct) + fmtDev(p.dev);}).join(' ') +
'</span></div>' +
'<p>個数点 <b>' + r.countScore + '</b>/50 ・ 均等点 <b>' + r.equalScore + '</b>/50 ＝ <b>' + r.score + '点</b> ' + r.stars + '</p>' +
'<p class="cuke-note">合格条件：合計' + PASS_SCORE + '点以上＆個数がお題どおり</p>';
if (!r.pass) html += '<p class="cuke-fail-reason">' + r.failReason + '。同じお題でもう一回！</p>';
this.evalBody.innerHTML = html;
var isFinal = r.level >= LADDER.length;
this.evalBtn.textContent = r.pass? (isFinal? '🏆 結果発表へ': '次のレベルへ ▶'): '↻ もう一回（同じお題 ' + r.N + '等分）';
this.evalPanel.classList.remove('hidden');
};
CukeGame.prototype.onEvalAction = function () {
var r = this.lastResult;
if (!r) return;
GK.SFX.play('tap');
this.hideEval();
if (!r.pass) { this.startRound(); return;} // 同じレベル・同じお題で再挑戦
if (r.level >= LADDER.length) { this.completeGame(); return;}
this.level++;
this.startRound();
};

/* ---------- 完走（薄切りマスター） ---------- */
CukeGame.prototype.completeGame = function () {
this.phase = 'done';
this.finish(this.totalScore, '🏆 薄切りマスター！');
this.renderCompletion();
};
CukeGame.prototype.renderCompletion = function () {
var el = document.getElementById('over-score');
if (!el) return;
var html = '<div style="font-size:19px;margin-bottom:8px;">合計 ' + this.totalScore + '点（全' + LADDER.length + 'レベル制覇）</div>';
this.levelResults.forEach(function (r) {
html += '<div class="cuke-round"><b>Lv.' + r.level + ' お題 ' + r.N + '等分' + (isThin(r.N)? '': '') + '</b>　' +
'個数点 ' + r.countScore + '/50 ・ 均等点 ' + r.equalScore + '/50 ＝ <b>' + r.score + '点</b> ' + r.stars + '</div>';
});
html += '<div class="cuke-round">🏆 最高クリアレベル記録: Lv.' + this.bestLevel + '</div>';
el.innerHTML = html;
el.className = 'over-score cuke-results';
};

CukeGame.prototype.update = function (dt, t) {
// 包丁の上下（切り下ろしアニメ）
if (this.cutT >= 0) {
this.cutT += dt;
var k = this.cutT / CUT_ANIM;
if (k >= 1) { this.cutT = -1; this.knife.position.y = this.knifeBaseY;}
else {
var d = k < 0.35? (k / 0.35): 1 - (k - 0.35) / 0.65; // サッと下ろしてゆっくり戻す
this.knife.position.y = this.knifeBaseY - d * 2.6;
}
}
// きゅうりのツヤ揺れ
this.cukeGroup.rotation.y = Math.sin(t * 0.7) * 0.012;

// ガイド線は包丁の真下（切れる位置）に追随し、その位置の半径に合わせる
var showGuide = this.phase === 'cutting';
this.guide.visible = showGuide;
if (showGuide) {
var gx = Math.max(-L / 2 + 0.02, Math.min(L / 2 - 0.02, this.knifeX));
this.guide.position.set(gx, 0, 0);
var gs = radiusAt(gx) + 0.07 + Math.sin(t * 7) * 0.012;
this.guideRing.scale.set(gs, gs, 1);
this.guideDisc.scale.set(gs - 0.03, gs - 0.03, 1);
}

if (this.phase === 'ready') {
this.knife.position.x = this.knifeX;
this.phaseT -= dt;
if (this.phaseT <= 0) { this.phase = 'cutting'; this.updateSub();}
return;
}
if (this.phase === 'cutting') {
if (this.cutT < 0) { // 切っている間は包丁は止まる
this.knifeX += (L + 0.75) / this.passTime * dt;
this.knife.position.x = this.knifeX;
this.knife.position.y = this.knifeBaseY + Math.sin(t * 6) * 0.05; // ふわりと漂う
}
if (this.knifeX >= L / 2 + 0.35) this.judge();
return;
}
if (this.phase === 'judge') {
// ピースが少しずつ離れて断面を見せ、そのまま評価パネルへ
this.phaseT -= dt;
var pieces = this.judgePieces || [];
var spread = Math.min(1, (1.5 - Math.max(0, this.phaseT)) / 0.9);
var n = pieces.length;
for (var i = 0; i < n; i++) {
var p = pieces[i];
var off = (i - (n - 1) / 2) * 0.16 * spread;
p.mesh.position.x = p.cx + p.gapOff + off;
p.mesh.position.y = Math.sin(spread * Math.PI) * 0.12;
p.mesh.rotation.x = (i % 2 === 0? 1: -1) * 0.1 * spread;
}
this.knife.position.x = L / 2 + 0.6;
if (this.phaseT <= 0) this.showEval();
return;
}
// eval / done: パネル表示中はそのまま静止
};

CukeGame.prototype.destroy = function () {
if (this.evalPanel && this.evalPanel.parentNode) this.evalPanel.parentNode.removeChild(this.evalPanel);
// 終了枠の差し替えを元に戻す（他ゲームの表示に影響させない）
var el = document.getElementById('over-score');
if (el) { el.className = 'over-score'; el.innerHTML = ''; el.removeAttribute('style');}
GK.setBest('cucumber', this.totalScore); // 最高合計点を保存（標準キー）
GK.BaseGame.prototype.destroy.call(this);
};

/* ---- 検証用フック ---- */
CukeGame.prototype.debugPlace = function (fraction) {
this.knifeX = -L / 2 + L * fraction;
this.knife.position.x = this.knifeX;
if (this.phase === 'ready') { this.phase = 'cutting'; this.phaseT = 0;}
};
CukeGame.prototype.debugSetLevel = function (lv) {
this.level = Math.max(1, Math.min(LADDER.length, lv));
this.startRound();
};
CukeGame.prototype.debugSetTarget = function (n) {
var idx = LADDER.indexOf(n);
if (idx >= 0) this.debugSetLevel(idx + 1);
};
CukeGame.prototype.debugCut = function (fraction) {
if (this.phase === 'ready') { this.phase = 'cutting'; this.phaseT = 0;}
this.cutT = -1;
this.knifeX = -L / 2 + L * fraction;
this.knife.position.x = this.knifeX;
this.tapCut();
this.cutT = -1; // 検証では切り下ろしアニメを即完了扱いにする
this.knife.position.y = this.knifeBaseY;
};
CukeGame.prototype.debugEndPass = function () {
if (this.phase === 'cutting' || this.phase === 'ready') { this.knifeX = L / 2 + 0.4; this.judge();}
};
CukeGame.prototype.debugRadiusAt = function (x) { return radiusAt(x);};
CukeGame.LADDER = LADDER;
CukeGame.PASS_SCORE = PASS_SCORE;

window.GAMES.cucumber = {
title: 'きゅうり切り', emoji: '🥒', desc: '流れる包丁をタップで落として、お題の数にピタッと等分しよう',
howto: '包丁が左→右へ流れる間にタップで切る！光るガイド線の位置で切れるよ。評価は毎回出て、合格（70点以上＆個数がお題ピッタリ）しないと次へ進めない。レベルが上がるほど細かくなり、最後は薄切り！',
create: function (api) { return new CukeGame(api);}
};
})();
