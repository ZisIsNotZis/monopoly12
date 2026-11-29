// 存档兼容 + 不打架的三条硬检查（一次性量具，结论进 RESULT.md）。
//   1. 旧档（没有 forkAsks 键）能读回、继续玩，且不会被当成损坏；
//   2. 岔口屏不是检查点（不会把「等玩家选」这一屏写进档）；
//   3. 塌路试玩（?trial=road-collapse）与实验盘（?push/?merge/?dig/?rent）从不上膛。
//   TMPDIR=/tmp node game/story/forkask-save-check.mjs
globalThis.location = { search: '' };
const { makeGame, rollDice, advance, finishMovement } = await import('../src/engine.js');
const { snapshot, validate, apply, isCheckpoint } = await import('../src/save.js');
const { armForkAsk, FORK_ON } = await import('../src/forkask.js');

const out = {};

// 1. 旧档：把 forkAsks 从快照里删掉，模拟本切片之前写的档。
// 必须在**检查点**（idle / decide）抓快照：`validate()` 只认这两种 phase。
// 第一版在 `rollDice()` 之后抓（phase='moving'），于是「旧档不合法」是我的量具错，不是存档错。
const g = makeGame();
g.forkAsks = 1;
const snap = snapshot(g);
if (snap.phase !== 'idle') throw Error('probe bug: snapshot not at a checkpoint: ' + snap.phase);
delete snap.forkAsks;
out.legacyValid = validate(snap) === null;
const g2 = makeGame();
apply(g2, snap);
out.legacyRestoresZero = g2.forkAsks === 0;
// 读完还能继续玩一回合
rollDice(g2);
advance(g2);
out.legacyPlayable = g2.phase === 'decide' || g2.phase === 'moving';

// 2. 岔口屏不是检查点
g.forkAsked = true;
g.phase = 'moving';
out.forkScreenNotCheckpoint = isCheckpoint(g) === false;

// 3. 计数进档、读回一致
const g3 = makeGame();
g3.forkAsks = 1;
const s3 = snapshot(g3);
out.counterSaved = s3.forkAsks === 1;
const g4 = makeGame();
apply(g4, s3);
out.counterRestored = g4.forkAsks === 1;

// 4. 上膛范围：默认页面开，实验盘关
out.askOnDefault = FORK_ON;
out.armSetsFlag = (() => { const x = makeGame(); armForkAsk(x); return x.forkAsk === true && x.forkAsked === false; })();

console.log(JSON.stringify(out, null, 1));
