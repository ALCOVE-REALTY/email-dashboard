// AttendX Push Notifications (PWA Web Push, 2026-12, feature/push-notifications) -
// ONE-OFF icon generator, not part of the running app or any build step.
//
// Produces the two PWA manifest icons (192x192 and 512x512, maskable) from
// the EXISTING Alcove logo asset already in this repo
// (public/img/alcove-logo-transparent.png - a real transparent-background
// PNG, 520x268, confirmed by reading its own IHDR/pixel data before writing
// this script) - never a newly invented logo. Composited onto a square
// background_color (#06294A, the SAME value the manifest itself uses - see
// scripts/check-attendance-payroll-base-path.js's own convention of reusing
// one real source of truth rather than hardcoding a second copy of a brand
// color), logo content kept inside the inner ~60% of the square so it
// satisfies the maskable-icon "safe zone" (spec requires everything that
// matters inside the inner 80%-diameter circle - 60% square is well inside
// that, deliberately conservative headroom for an OS that crops to a
// squircle/circle rather than a perfect circle).
//
// Uses `pngjs` (confirmed present in package-lock.json, node_modules/pngjs
// 7.0.0, pulled in transitively by an existing dependency - NOT added to
// package.json here, since no runtime code ever requires it: this script is
// a one-time, by-hand generation step, its OUTPUT is two plain committed
// PNG files, and nothing in the running app (manifest route, service
// worker, push-client.js) ever touches pngjs itself). If pngjs is ever
// absent from a future node_modules tree, this script simply can't be
// re-run - it was already run once, the two output files are already
// committed, and nothing about the live app depends on being able to re-run
// it.
//
// Run once: node scripts/generate-attendx-push-icons.js
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const SOURCE_LOGO = path.join(__dirname, '..', 'public', 'img', 'alcove-logo-transparent.png');
const OUT_DIR = path.join(__dirname, '..', 'public', 'attendx-demo', 'icons');
const BACKGROUND_COLOR = { r: 0x06, g: 0x29, b: 0x4a }; // #06294A - manifest's own background_color
const SAFE_ZONE_FRACTION = 0.6; // logo content confined to the inner 60% of the square (maskable safe zone)
const SIZES = [192, 512];

function readPng(filePath) {
  return PNG.sync.read(fs.readFileSync(filePath));
}

function pixelAt(png, x, y) {
  const idx = (png.width * y + x) << 2;
  return { r: png.data[idx], g: png.data[idx + 1], b: png.data[idx + 2], a: png.data[idx + 3] };
}

// Trims fully-transparent border rows/columns so the logo mark itself is
// scaled to fill the safe zone, not a mostly-empty transparent canvas.
function findOpaqueBounds(png, alphaThreshold) {
  let minX = png.width, minY = png.height, maxX = -1, maxY = -1;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const { a } = pixelAt(png, x, y);
      if (a > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { minX: 0, minY: 0, maxX: png.width - 1, maxY: png.height - 1 }; // fully transparent source - shouldn't happen, fall back to whole image
  return { minX, minY, maxX, maxY };
}

// Simple, dependency-free box-average downscale (quality is secondary here -
// this runs once, by hand, never in a hot path) with straight alpha
// compositing onto an opaque background - never a naive nearest-neighbor
// pick, which would look visibly jagged at 512->smaller or introduce halo
// fringing around the logo's soft edges.
function compositeLogoOntoSquare(sourcePng, bounds, size) {
  const out = new PNG({ width: size, height: size });
  // Fill background first.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (size * y + x) << 2;
      out.data[idx] = BACKGROUND_COLOR.r;
      out.data[idx + 1] = BACKGROUND_COLOR.g;
      out.data[idx + 2] = BACKGROUND_COLOR.b;
      out.data[idx + 3] = 255;
    }
  }

  const srcW = bounds.maxX - bounds.minX + 1;
  const srcH = bounds.maxY - bounds.minY + 1;
  const safeSize = Math.round(size * SAFE_ZONE_FRACTION);
  // Preserve aspect ratio within the safe box.
  const scale = Math.min(safeSize / srcW, safeSize / srcH);
  const destW = Math.max(1, Math.round(srcW * scale));
  const destH = Math.max(1, Math.round(srcH * scale));
  const destX0 = Math.round((size - destW) / 2);
  const destY0 = Math.round((size - destH) / 2);

  for (let dy = 0; dy < destH; dy++) {
    for (let dx = 0; dx < destW; dx++) {
      // Box-average: map this dest pixel back to its source rectangle and
      // average every source pixel (premultiplied by its own alpha) inside it.
      const sx0 = bounds.minX + Math.floor((dx / destW) * srcW);
      const sx1 = bounds.minX + Math.max(sx0 + 1, Math.floor(((dx + 1) / destW) * srcW));
      const sy0 = bounds.minY + Math.floor((dy / destH) * srcH);
      const sy1 = bounds.minY + Math.max(sy0 + 1, Math.floor(((dy + 1) / destH) * srcH));
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0, n = 0;
      for (let sy = sy0; sy < sy1 && sy <= bounds.maxY; sy++) {
        for (let sx = sx0; sx < sx1 && sx <= bounds.maxX; sx++) {
          const p = pixelAt(sourcePng, sx, sy);
          rSum += p.r * p.a; gSum += p.g * p.a; bSum += p.b * p.a; aSum += p.a; n++;
        }
      }
      if (!n || !aSum) continue; // fully transparent patch - leave background showing through
      const a = aSum / n / 255; // 0..1 average coverage
      const r = rSum / aSum, g = gSum / aSum, b = bSum / aSum; // un-premultiplied average color

      const destX = destX0 + dx, destY = destY0 + dy;
      if (destX < 0 || destX >= size || destY < 0 || destY >= size) continue;
      const idx = (size * destY + destX) << 2;
      // Alpha-composite the (opaque) averaged logo pixel over the solid
      // background already filled above - background is opaque so this is
      // a plain src-over lerp.
      out.data[idx] = Math.round(r * a + out.data[idx] * (1 - a));
      out.data[idx + 1] = Math.round(g * a + out.data[idx + 1] * (1 - a));
      out.data[idx + 2] = Math.round(b * a + out.data[idx + 2] * (1 - a));
      out.data[idx + 3] = 255;
    }
  }
  return out;
}

function main() {
  if (!fs.existsSync(SOURCE_LOGO)) {
    console.error('[FAIL] source logo not found: ' + SOURCE_LOGO);
    process.exitCode = 1;
    return;
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const source = readPng(SOURCE_LOGO);
  const bounds = findOpaqueBounds(source, 10);
  for (const size of SIZES) {
    const out = compositeLogoOntoSquare(source, bounds, size);
    const outPath = path.join(OUT_DIR, 'icon-' + size + '.png');
    fs.writeFileSync(outPath, PNG.sync.write(out));
    console.log('[ok] wrote ' + outPath + ' (' + size + 'x' + size + ', maskable-safe)');
  }
}

main();
