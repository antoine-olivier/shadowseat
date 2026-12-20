import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

const DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

test('Even Hub app.json passes Store QA manifest rules', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'app.json'), 'utf8'));
  assert.match(manifest.package_id, /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*){2,}$/);
  assert.equal(manifest.edition, '202601');
  assert.ok(manifest.name.length > 0 && manifest.name.length <= 20);
  assert.equal(/even/i.test(manifest.name), false, 'name must not contain "Even"');
  assert.equal(manifest.min_sdk_version, '0.0.16');
  assert.ok(fs.existsSync(path.join(DIR, manifest.entrypoint)));
  assert.deepEqual(manifest.permissions, [], 'zero permissions needed for pure offline app');
});

test('Even Hub store icons are valid greyscale-only PNGs (no RGB color)', () => {
  for (const name of ['icon-bg.png', 'icon-fg.png']) {
    const file = path.join(DIR, name);
    assert.ok(fs.existsSync(file), `missing ${name}`);
    const buf = fs.readFileSync(file);
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    const colorType = buf[25];
    assert.ok(colorType === 0 || colorType === 4, `${name} must be greyscale PNG, got colorType=${colorType}`);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    assert.equal(w, 128);
    assert.equal(h, 128);
  }
});

test('Official Even Hub 24x24 Store icon enforces #F4F4F4 / transparent and 2x2 blocks', () => {
  const file = path.join(DIR, 'icon-24.png');
  assert.ok(fs.existsSync(file), 'missing icon-24.png');
  const buf = fs.readFileSync(file);
  assert.ok(buf.length <= 1024 * 1024);
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(buf.readUInt32BE(16), 24);
  assert.equal(buf.readUInt32BE(20), 24);
  assert.equal(buf[24], 8);
  assert.equal(buf[25], 6); // RGBA

  // Parse IDAT chunks
  let off = 8;
  const idats = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('ascii');
    if (type === 'IDAT') idats.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const lit = Array.from({ length: 24 }, () => Array(24).fill(false));
  for (let y = 0; y < 24; y++) {
    assert.equal(raw[y * (1 + 24 * 4)], 0, 'filter byte must be 0');
    for (let x = 0; x < 24; x++) {
      const i = y * (1 + 24 * 4) + 1 + x * 4;
      const r = raw[i], g = raw[i + 1], b = raw[i + 2], a = raw[i + 3];
      const isTransparent = a === 0 && r === 0 && g === 0 && b === 0;
      const isSolidWhite = a === 255 && r === 0xf4 && g === 0xf4 && b === 0xf4;
      assert.ok(isTransparent || isSolidWhite, `invalid pixel (${x},${y})=${r},${g},${b},${a}`);
      lit[y][x] = isSolidWhite;
    }
  }
  // Every lit pixel must be consumed by a complete 2x2 block
  const used = Array.from({ length: 24 }, () => Array(24).fill(false));
  let blocks = 0;
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 24; x++) {
      if (!lit[y][x] || used[y][x]) continue;
      assert.ok(x < 23 && y < 23, `orphan pixel at border (${x},${y})`);
      assert.ok(lit[y][x + 1] && lit[y + 1][x] && lit[y + 1][x + 1], `incomplete 2x2 block at (${x},${y})`);
      assert.ok(!used[y][x + 1] && !used[y + 1][x] && !used[y + 1][x + 1], `overlapping block at (${x},${y})`);
      used[y][x] = used[y][x + 1] = used[y + 1][x] = used[y + 1][x + 1] = true;
      blocks++;
    }
  }
  assert.ok(blocks >= 20, `expected recognizable icon (>=20 2x2 blocks), got ${blocks}`);
});

test('Source enforces mandatory root double-tap shutDownPageContainer(1)', () => {
  const bridgeSrc = fs.readFileSync(path.join(DIR, 'evenBridge.ts'), 'utf8');
  assert.match(bridgeSrc, /DOUBLE_CLICK_EVENT/);
  assert.match(bridgeSrc, /shutDownPageContainer\(1\)/);
});
