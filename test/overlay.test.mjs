// 体に付ける物（髪・服）のフォルダ（<体の部位のフォルダ>/<slot>/<名前>/。layers.json）を読み、
// 体の部位を見るだけのレイヤー（body:<部位>）にして重ね順に並べ、付ける物の部位だけを書き戻すことを確かめる。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

import { readAse, writeAse } from '../lib/ase.mjs';
import { encodePng } from '../lib/png.mjs';
import { editedFromAse, nodeIo, openFolder } from '../cli/parts-ase.mjs';
import { GRID, makeFixtureDir } from './fixture.mjs';

const require = createRequire(import.meta.url);
const { core } = require('../parts-editor.js');

const HAIR = ['back', 'bangs', 'ribbon'];
const HAIR_COLORS = { back: [200, 0, 0], bangs: [0, 200, 0], ribbon: [0, 0, 200] };

/** 体の 1 枚の形のフォルダの下に、髪のフォルダを作る。体には、頭と同じ骨の部位 eyes を足す */
function fixture(z = { back: 'back', bangs: { after: 'head' }, ribbon: 'front' }) {
  const fx = makeFixtureDir('ov', { one: true });
  const body = JSON.parse(readFileSync(join(fx.dir, 'parts.json'), 'utf8'));
  body.parts.push({ name: 'eyes', root: 'Head', tip: 'HeadTop', parent: 'head', pixels: 0, hidden: 0 });
  body.order = ['arm-l', 'torso', 'head', 'eyes'];
  writeFileSync(join(fx.dir, 'parts.json'), JSON.stringify(body, null, 2));
  const eyes = { width: GRID, height: GRID, data: new Uint8Array(GRID * GRID * 4) };
  eyes.data.set([20, 20, 20, 255], (7 * GRID + 15) * 4);
  writeFileSync(join(fx.dir, 'eyes.png'), encodePng(eyes));
  const dir = join(fx.dir, 'hair', 'long');
  mkdirSync(dir, { recursive: true });
  const map = { width: GRID, height: GRID, data: new Uint8Array(GRID * GRID * 4) };
  HAIR.forEach((n, k) => {
    const img = { width: GRID, height: GRID, data: new Uint8Array(GRID * GRID * 4) };
    for (let x = 12; x <= 20; x++) {
      img.data.set([153, 153, 153, 255], ((2 + k) * GRID + x) * 4);
      map.data.set([...HAIR_COLORS[n], 255], ((2 + k) * GRID + x) * 4);
    }
    writeFileSync(join(dir, `${n}.png`), encodePng(img));
  });
  writeFileSync(join(dir, 'map.png'), encodePng(map));
  writeFileSync(
    join(dir, 'layers.json'),
    JSON.stringify({
      grid: GRID,
      dir: 's',
      slot: 'hair',
      name: 'long',
      joints: { HairBack: { x: 16, y: 2, near: -1 }, HairBack_End: { x: 16, y: 10, near: -1 } },
      parts: [
        { name: 'back', root: 'HairBack', tip: 'HairBack_End', parent: null, z: z.back, color: HAIR_COLORS.back },
        { name: 'bangs', bone: 'head', z: z.bangs, color: HAIR_COLORS.bangs },
        { name: 'ribbon', bone: 'head', z: z.ribbon, color: HAIR_COLORS.ribbon },
      ],
      order: HAIR,
    })
  );
  writeFileSync(join(dir, 'joints-drawn.json'), JSON.stringify({ HairBack: { x: 16, y: 2 } }, null, 2) + '\n');
  return { ...fx, hairDir: dir };
}
const stack = (opened) => opened.layers.filter((l) => l.kind === 'part' || l.kind === 'body').map((l) => l.name);
const snapshot = (dir) =>
  new Map(
    readdirSync(dir, { withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => [f.name, readFileSync(join(dir, f.name))])
  );

test('付ける物: layers.json と joints-drawn.json の両方があるフォルダを読める（部位の一覧は layers.json）', async () => {
  const { hairDir } = fixture();
  const opened = await openFolder(hairDir);
  assert.equal(opened.info.jsonFile, 'layers.json');
  assert.deepEqual(opened.info.order, HAIR);
  assert.ok(opened.layers.some((l) => l.name === 'joint:HairBack'));
});

test('付ける物: 体の部位は body:<部位> の見るだけのレイヤーになり、z の所へ部位が入る（after は、同じ骨の部位の塊の手前）', async () => {
  const { hairDir } = fixture();
  const opened = await openFolder(hairDir);
  assert.deepEqual(stack(opened), ['back', 'body:arm-l', 'body:torso', 'body:head', 'body:eyes', 'bangs', 'ribbon']);
  for (const l of opened.layers.filter((l) => l.kind === 'body')) assert.deepEqual([l.visible, l.editable], [true, false]);
  for (const l of opened.layers.filter((l) => l.kind === 'part')) assert.deepEqual([l.visible, l.editable], [true, true]);
});

test('付ける物: 同じ所に入る部位は order の順。体に無い部位を指す after は一番手前', async () => {
  const { hairDir } = fixture({ back: { after: 'torso' }, bangs: { after: 'torso' }, ribbon: { after: 'tail' } });
  const opened = await openFolder(hairDir);
  assert.deepEqual(stack(opened), ['body:arm-l', 'body:torso', 'back', 'bangs', 'body:head', 'body:eyes', 'ribbon']);
});

test('付ける物: bodyOver の体の部位は一番上に出し、bodyHide の体の部位は一番上で隠しておく', async () => {
  const { hairDir } = fixture();
  const file = join(hairDir, 'layers.json');
  const json = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...json, bodyOver: ['eyes'], bodyHide: ['arm-l', 'nothing'] }));
  const opened = await openFolder(hairDir);
  assert.deepEqual(stack(opened), ['back', 'body:torso', 'body:head', 'bangs', 'ribbon', 'body:arm-l', 'body:eyes']);
  const vis = Object.fromEntries(opened.layers.filter((l) => l.kind === 'body').map((l) => [l.name, l.visible]));
  assert.deepEqual(vis, { 'body:torso': true, 'body:head': true, 'body:arm-l': false, 'body:eyes': true });
});

test('付ける物: 直した部位だけを書き戻す。体のフォルダのファイルは変わらない', async () => {
  const { dir, hairDir } = fixture();
  const bodyBefore = snapshot(dir);
  const hairBefore = snapshot(hairDir);
  const opened = await openFolder(hairDir);
  opened.layers.find((l) => l.name === 'bangs').image.data.set([77, 77, 77, 255], (20 * GRID + 5) * 4);
  // 体のレイヤーを直しても、書き戻しには入らない
  opened.layers.find((l) => l.name === 'body:head').image.data.set([1, 2, 3, 255], 0);
  const ase = readAse(writeAse({ width: GRID, height: GRID, layers: opened.layers }));
  const plan = core.planSave(opened.info, opened.current, editedFromAse(ase, opened.info));
  assert.deepEqual(
    plan.writes.map((w) => w.file),
    ['bangs.png']
  );
  await core.writePlan(nodeIo, hairDir, plan);
  const hairAfter = snapshot(hairDir);
  assert.deepEqual(
    [...hairAfter.keys()].filter((f) => !hairAfter.get(f).equals(hairBefore.get(f))),
    ['bangs.png']
  );
  const bodyAfter = snapshot(dir);
  for (const [f, b] of bodyBefore) assert.ok(b.equals(bodyAfter.get(f)), f);
});

test('付ける物: 体のフォルダが読めなければ、体は出さずに部位だけを並べる', async () => {
  const { dir, hairDir } = fixture();
  writeFileSync(join(dir, 'parts.json'), 'not json');
  const opened = await openFolder(hairDir);
  assert.deepEqual(stack(opened), HAIR);
});
