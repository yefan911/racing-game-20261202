// Ember Circuit — the renderer. One canvas, one logical 1280x720 space, a
// camera that follows the player's car with a lookahead, and the screens:
// title (track and car picked on it), play (the HUD: lap, place, speed,
// minimap), paused, and the results table. Everything is drawn, nothing is
// an image: the screenshots are renders of this code.

import { CARS, FIELD, FONT, PALETTE, RACE_LAPS, TRACKS } from './config.js';
import { CAR_HALF_LENGTH, CAR_HALF_WIDTH, speedKmh } from './cars.js';
import { playerPosition, standings } from './world.js';
import { PHASE_COUNTDOWN, PHASE_FINISHED, PHASE_RACING } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const COUNTDOWN_SECONDS = 3.2;

/** Ordinal words for the position readout. */
const ORDINALS = ['1st', '2nd', '3rd', '4th'];

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(3).padStart(6, '0')}`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let buttons = { start: null, tracks: [], cars: [] };

  function fitCanvas() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    scale = Math.min(canvas.width / FIELD.width, canvas.height / FIELD.height);
    offsetX = (canvas.width - FIELD.width * scale) / 2;
    offsetY = (canvas.height - FIELD.height * scale) / 2;
  }

  function toLogical(px, py) {
    return { x: (px - offsetX) / scale, y: (py - offsetY) / scale };
  }

  function applyLogical() {
    ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);
  }

  // ---- world drawing -------------------------------------------------------

  function drawGround(world) {
    const b = world.track.bounds;
    ctx.fillStyle = PALETTE.grass;
    ctx.fillRect(b.minX - 320, b.minY - 320, b.maxX - b.minX + 640, b.maxY - b.minY + 640);
    // Faint mow stripes across the grass, for depth at a glance.
    ctx.fillStyle = PALETTE.grassLight;
    ctx.globalAlpha = 0.12;
    for (let y = Math.floor((b.minY - 320) / 90) * 90; y < b.maxY + 320; y += 180) {
      ctx.fillRect(b.minX - 320, y, b.maxX - b.minX + 640, 90);
    }
    ctx.globalAlpha = 1;
    for (const d of world.decorations) {
      if (d.kind === 'tree') {
        ctx.fillStyle = d.shade < 0.5 ? PALETTE.grassDark : '#2f5a2a';
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3c6b34';
        ctx.beginPath();
        ctx.arc(d.x - d.size * 0.25, d.y - d.size * 0.25, d.size * 0.55, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#22252c';
        for (let k = 0; k < 3; k += 1) {
          ctx.beginPath();
          ctx.arc(d.x + (k - 1) * d.size * 0.55, d.y, d.size * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#3a3e46';
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawAsphalt(world) {
    const { track } = world;
    const pts = track.samples;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
    };
    // White edge, then the asphalt itself, then a dashed centre line.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = PALETTE.asphaltEdge;
    ctx.lineWidth = track.halfWidth * 2 + 7;
    path(); ctx.stroke();
    ctx.strokeStyle = PALETTE.asphalt;
    ctx.lineWidth = track.halfWidth * 2;
    path(); ctx.stroke();
    ctx.strokeStyle = 'rgba(232,232,232,0.35)';
    ctx.lineWidth = 3;
    ctx.setLineDash([26, 34]);
    path(); ctx.stroke();
    ctx.setLineDash([]);

    // Red and white curbs where the track bends hardest.
    for (let i = 0; i < pts.length; i += 6) {
      if (track.curvature[i] < 0.0016) continue;
      const a = pts[(i - 2 + pts.length) % pts.length];
      const b = pts[(i + 2) % pts.length];
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const nx = -Math.sin(ang); const ny = Math.cos(ang);
      const red = Math.floor(i / 12) % 2 === 0;
      ctx.fillStyle = red ? PALETTE.curbRed : PALETTE.curbWhite;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(pts[i][0] + nx * track.halfWidth * side, pts[i][1] + ny * track.halfWidth * side);
        ctx.rotate(ang);
        ctx.fillRect(-9, -5, 18, 10);
        ctx.restore();
      }
    }
    drawStartLine(world);
  }

  function drawStartLine(world) {
    const { track } = world;
    const s = track.samples[0];
    const n = track.samples[1];
    const ang = Math.atan2(n[1] - s[1], n[0] - s[0]);
    const cols = 8; const rows = 2;
    const cell = (track.halfWidth * 2) / cols;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        ctx.fillStyle = (r + c) % 2 === 0 ? PALETTE.checkerB : PALETTE.checkerA;
        ctx.save();
        ctx.translate(s[0], s[1]);
        ctx.rotate(ang);
        ctx.fillRect((r - 1) * cell + 0, -track.halfWidth + c * cell, cell, cell);
        ctx.restore();
      }
    }
  }

  function drawSkids(world) {
    ctx.strokeStyle = 'rgba(20,20,22,0.45)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (const mark of world.skidMarks) {
      ctx.globalAlpha = Math.min(0.8, mark.life / 4);
      ctx.beginPath();
      ctx.moveTo(mark.x - Math.cos(mark.angle) * 12, mark.y - Math.sin(mark.angle) * 12);
      ctx.lineTo(mark.x + Math.cos(mark.angle) * 12, mark.y + Math.sin(mark.angle) * 12);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawCar(car, isPlayer) {
    ctx.save();
    ctx.translate(car.x, car.y);
    // Soft shadow, offset down and right.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(3, 5, CAR_HALF_LENGTH + 2, CAR_HALF_WIDTH + 3, car.angle, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(car.angle);
    // Wheels, the fronts turned with the steering.
    ctx.fillStyle = '#14161a';
    const steer = car.steer * 0.38;
    for (const [wx, wy, front] of [
      [11, -11, true], [11, 11, true], [-11, -11, false], [-11, 11, false],
    ]) {
      ctx.save();
      ctx.translate(wx, wy);
      if (front) ctx.rotate(steer);
      ctx.fillRect(-5, -2.5, 10, 5);
      ctx.restore();
    }
    // Body: nose, cabin, rear wing — one silhouette per car, told apart by
    // colour and by the wing the car wears.
    ctx.fillStyle = car.def.color;
    ctx.strokeStyle = car.def.dark;
    ctx.lineWidth = 2;
    roundRect(ctx, -CAR_HALF_LENGTH, -CAR_HALF_WIDTH, CAR_HALF_LENGTH * 2, CAR_HALF_WIDTH * 2, 6);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = car.def.dark;
    ctx.fillRect(CAR_HALF_LENGTH - 3, -CAR_HALF_WIDTH - 2, 4, CAR_HALF_WIDTH * 2 + 4);
    ctx.fillRect(-CAR_HALF_LENGTH - 1, -CAR_HALF_WIDTH - 3, 4, CAR_HALF_WIDTH * 2 + 6);
    ctx.fillStyle = '#20242c';
    ctx.beginPath();
    ctx.ellipse(1, 0, 7.5, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.slot + 1), 1, 0.5);
    // Headlight dots at the nose.
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.arc(CAR_HALF_LENGTH - 2, -5, 1.8, 0, Math.PI * 2);
    ctx.arc(CAR_HALF_LENGTH - 2, 5, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (isPlayer) {
      // A small marker over the player's car, so it is never lost in a pack.
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(car.x - 7, car.y - 30);
      ctx.lineTo(car.x + 7, car.y - 30);
      ctx.lineTo(car.x, car.y - 20);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawParticles(world) {
    for (const p of world.particles) {
      const t = p.life / p.maxLife;
      if (p.kind === 'spark') {
        ctx.strokeStyle = PALETTE.spark;
        ctx.globalAlpha = t;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.08, p.y - p.vy * 0.08);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.kind === 'dust' ? PALETTE.dirt : PALETTE.smoke;
        ctx.globalAlpha = t * 0.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - t * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---- HUD ---------------------------------------------------------------

  function panel(x, y, w, h) {
    ctx.fillStyle = 'rgba(16,19,26,0.78)';
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function drawHud(world, view) {
    const player = world.cars[0];
    const position = playerPosition(world);
    // Top-left: lap.
    panel(16, 14, 190, 64);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '600 13px ' + FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('LAP', 32, 38);
    ctx.fillStyle = world.lapFlash > 0 ? PALETTE.gold : PALETTE.text;
    const lapScale = world.lapFlash > 0 ? 1 + world.lapFlash * 0.12 : 1;
    ctx.font = `800 ${Math.round(30 * lapScale)}px ${FONT}`;
    ctx.fillText(`${Math.min(player.lap, RACE_LAPS)}/${RACE_LAPS}`, 32, 68);
    // Top-centre: position.
    panel(545, 14, 190, 64);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '600 13px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('POSITION', 640, 38);
    ctx.fillStyle = position === 1 ? PALETTE.gold : PALETTE.text;
    ctx.font = '800 30px ' + FONT;
    ctx.fillText(ORDINALS[position - 1], 640, 68);
    // Top-right: speed.
    panel(1074, 14, 190, 64);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '600 13px ' + FONT;
    ctx.textAlign = 'right';
    ctx.fillText('SPEED', 1248, 38);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '800 30px ' + FONT;
    ctx.fillText(`${speedKmh(player)}`, 1208, 68);
    ctx.font = '600 13px ' + FONT;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('km/h', 1248, 68);
    // Speed bar under the readout.
    const barW = 158;
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(1090, 70, barW, 4);
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(1090, 70, barW * Math.min(1, Math.abs(player.speed) / 580), 4);

    // Bottom-left: lap times.
    panel(16, 628, 260, 76);
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '600 13px ' + FONT;
    ctx.fillText('LAST LAP', 32, 654);
    ctx.fillText('BEST LAP', 32, 682);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '700 15px ' + FONT;
    const last = player.lapTimes[player.lapTimes.length - 1];
    ctx.fillText(formatTime(last ?? null), 130, 654);
    ctx.fillText(formatTime(player.bestLap), 130, 682);

    drawMinimap(world);

    // Centre messages: countdown lights, lap calls, finish, wrong way.
    if (world.phase === PHASE_COUNTDOWN) {
      const elapsed = COUNTDOWN_SECONDS - world.countdown;
      ctx.textAlign = 'center';
      for (let i = 0; i < 3; i += 1) {
        const lit = elapsed > 0.2 + i * 1.0;
        ctx.fillStyle = lit ? '#ff3b30' : 'rgba(255,255,255,0.18)';
        ctx.beginPath();
        ctx.arc(580 + i * 60, 130, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.fillStyle = PALETTE.text;
      ctx.font = '800 26px ' + FONT;
      ctx.fillText('READY…', 640, 190);
    } else if (world.messageTimer > 0 && world.message) {
      ctx.textAlign = 'center';
      ctx.font = '800 44px ' + FONT;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillText(world.message, 642, 182);
      ctx.fillStyle = world.message === 'FINISH!' ? PALETTE.gold : PALETTE.text;
      ctx.fillText(world.message, 640, 180);
    }
    if (player.wrongWay > 1 && world.phase === PHASE_RACING) {
      ctx.textAlign = 'center';
      ctx.font = '800 34px ' + FONT;
      ctx.fillStyle = '#ff3b30';
      ctx.fillText('WRONG WAY', 640, 250);
    }
    if (view.muted) {
      ctx.textAlign = 'right';
      ctx.fillStyle = PALETTE.muted;
      ctx.font = '600 13px ' + FONT;
      ctx.fillText('MUTED (M)', 1264, 110);
    }
  }

  function drawMinimap(world) {
    const { track } = world;
    const b = track.bounds;
    const w = 216; const h = 132;
    const x0 = 1280 - w - 16; const y0 = 720 - h - 16;
    panel(x0, y0, w, h);
    const sx = (w - 24) / (b.maxX - b.minX);
    const sy = (h - 24) / (b.maxY - b.minY);
    const s = Math.min(sx, sy);
    const ox = x0 + 12 + ((w - 24) - (b.maxX - b.minX) * s) / 2;
    const oy = y0 + 12 + ((h - 24) - (b.maxY - b.minY) * s) / 2;
    const px = (x) => ox + (x - b.minX) * s;
    const py = (y) => oy + (y - b.minY) * s;
    ctx.strokeStyle = '#c8cdd8';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(px(track.samples[0][0]), py(track.samples[0][1]));
    for (let i = 1; i < track.samples.length; i += 1) ctx.lineTo(px(track.samples[i][0]), py(track.samples[i][1]));
    ctx.closePath();
    ctx.stroke();
    for (const car of world.cars) {
      ctx.fillStyle = car.def.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px(car.x), py(car.y), car.isPlayer ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // ---- screens -------------------------------------------------------------

  function drawMiniTrack(trackIndex, x, y, w, h) {
    const track = buildTrackForPreview(trackIndex);
    const b = track.bounds;
    const s = Math.min((w - 16) / (b.maxX - b.minX), (h - 16) / (b.maxY - b.minY));
    const ox = x + 8 + (w - 16 - (b.maxX - b.minX) * s) / 2;
    const oy = y + 8 + (h - 16 - (b.maxY - b.minY) * s) / 2;
    ctx.strokeStyle = '#c8cdd8';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(ox + (track.samples[0][0] - b.minX) * s, oy + (track.samples[0][1] - b.minY) * s);
    for (let i = 1; i < track.samples.length; i += 1) {
      ctx.lineTo(ox + (track.samples[i][0] - b.minX) * s, oy + (track.samples[i][1] - b.minY) * s);
    }
    ctx.closePath();
    ctx.stroke();
    // The start line, as a white tick on the preview.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ox + (track.samples[0][0] - b.minX) * s - 4, oy + (track.samples[0][1] - b.minY) * s - 4, 8, 8);
  }

  // A light cache: the preview only needs the centreline and the bounds.
  const previewCache = new Map();
  function buildTrackForPreview(trackIndex) {
    if (!previewCache.has(trackIndex)) {
      // Import-free: rebuild from the same points the world uses.
      const { buildTrack } = previewTrackModule;
      previewCache.set(trackIndex, buildTrack(TRACKS[trackIndex].points));
    }
    return previewCache.get(trackIndex);
  }

  function drawTitle(world, view) {
    // The world behind the menu: the grid at the start line, dimmed.
    drawWorldScene(world);
    ctx.fillStyle = 'rgba(10,12,18,0.62)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.gold;
    ctx.font = '800 58px ' + FONT;
    ctx.fillText('EMBER CIRCUIT', 640, 108);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '600 19px ' + FONT;
    ctx.fillText('Three laps. Four cars. One finish line that means something.', 640, 140);

    // Track cards.
    buttons.tracks = [];
    TRACKS.forEach((track, i) => {
      const x = 90 + i * 380; const y = 176; const w = 360; const h = 150;
      const selected = view.trackIndex === i;
      ctx.fillStyle = selected ? 'rgba(242,201,76,0.16)' : 'rgba(16,19,26,0.82)';
      roundRect(ctx, x, y, w, h, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? PALETTE.gold : PALETTE.panelEdge;
      ctx.lineWidth = selected ? 3 : 1.5;
      ctx.stroke();
      drawMiniTrack(i, x + 10, y + 8, w - 20, 92);
      ctx.fillStyle = PALETTE.text;
      ctx.font = '800 19px ' + FONT;
      ctx.fillText(track.name, x + w / 2, y + 122);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = '500 13px ' + FONT;
      ctx.fillText(track.blurb, x + w / 2, y + 143);
      buttons.tracks.push({ x, y, w, h, index: i });
    });

    // Car chips.
    buttons.cars = [];
    CARS.forEach((car, i) => {
      const x = 90 + i * 290; const y = 356; const w = 270; const h = 108;
      const selected = view.carIndex === i;
      ctx.fillStyle = selected ? 'rgba(242,201,76,0.16)' : 'rgba(16,19,26,0.82)';
      roundRect(ctx, x, y, w, h, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? PALETTE.gold : PALETTE.panelEdge;
      ctx.lineWidth = selected ? 3 : 1.5;
      ctx.stroke();
      // The car's silhouette, drawn flat.
      ctx.save();
      ctx.translate(x + 46, y + 54);
      ctx.fillStyle = car.color;
      ctx.strokeStyle = car.dark;
      ctx.lineWidth = 2;
      roundRect(ctx, -34, -16, 68, 32, 10);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#20242c';
      ctx.beginPath();
      ctx.ellipse(2, 0, 13, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.textAlign = 'left';
      ctx.fillStyle = PALETTE.text;
      ctx.font = '800 18px ' + FONT;
      ctx.fillText(car.name, x + 92, y + 40);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = '500 13px ' + FONT;
      ctx.fillText(car.blurb, x + 92, y + 62);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = '600 12px ' + FONT;
      ctx.fillText(`TOP ${Math.round(car.topSpeed * 0.55)} km/h · GRIP ${car.grip.toFixed(1)}`, x + 92, y + 86);
      buttons.cars.push({ x, y, w, h, index: i });
    });

    // Start button.
    buttons.start = { x: 490, y: 500, w: 300, h: 58 };
    ctx.fillStyle = PALETTE.gold;
    roundRect(ctx, 490, 500, 300, 58, 12);
    ctx.fill();
    ctx.fillStyle = '#1a1405';
    ctx.font = '800 24px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('START RACE', 640, 537);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '500 14px ' + FONT;
    ctx.fillText('Arrows / WASD to drive · Space to drift · P pause · R restart · M mute', 640, 596);
    const best = view.best && view.best[view.trackIndex];
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '600 14px ' + FONT;
    ctx.fillText(
      best ? `Best on ${TRACKS[view.trackIndex].name}: ${formatTime(best.total)}  ·  best lap ${formatTime(best.lap)}` : 'No finish on this track yet — set the first time.',
      640, 626,
    );
  }

  function drawResults(world, view) {
    ctx.fillStyle = 'rgba(10,12,18,0.72)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    const order = standings(world);
    const playerPos = order.indexOf(world.cars[0]) + 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = playerPos === 1 ? PALETTE.gold : PALETTE.text;
    ctx.font = '800 46px ' + FONT;
    ctx.fillText(
      playerPos === 1 ? 'YOU WIN!' : `P${playerPos} — ${world.cars[0].def.driver} takes ${ORDINALS[playerPos - 1]}`,
      640, 108,
    );
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '600 17px ' + FONT;
    ctx.fillText(`${TRACKS[world.trackIndex].name} · ${RACE_LAPS} laps · your best lap ${formatTime(world.cars[0].bestLap)}`, 640, 140);
    // The table.
    const x = 340; const y = 180; const w = 600; const rowH = 62;
    panel(x, y, w, rowH * order.length + 46);
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '600 13px ' + FONT;
    ctx.fillText('POS', x + 24, y + 30);
    ctx.fillText('DRIVER', x + 90, y + 30);
    ctx.fillText('BEST LAP', x + 360, y + 30);
    ctx.fillText('TOTAL', x + 480, y + 30);
    order.forEach((car, i) => {
      const ry = y + 46 + i * rowH;
      if (car.isPlayer) {
        ctx.fillStyle = 'rgba(242,201,76,0.14)';
        ctx.fillRect(x + 8, ry - 4, w - 16, rowH - 8);
      }
      ctx.fillStyle = i === 0 ? PALETTE.gold : PALETTE.text;
      ctx.font = '800 22px ' + FONT;
      ctx.fillText(ORDINALS[i], x + 24, ry + 34);
      ctx.fillStyle = car.def.color;
      ctx.beginPath();
      ctx.arc(x + 78, ry + 26, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.text;
      ctx.font = '700 17px ' + FONT;
      ctx.fillText(`${car.def.driver} · ${car.def.name}`, x + 98, ry + 32);
      ctx.font = '600 15px ' + FONT;
      ctx.fillText(formatTime(car.bestLap), x + 360, ry + 32);
      ctx.fillText(car.finished ? formatTime(car.finishTime) : '—', x + 480, ry + 32);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '500 15px ' + FONT;
    ctx.fillText('ENTER — back to the menu · R — race again on this track', 640, y + rowH * order.length + 86);
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(10,12,18,0.66)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.text;
    ctx.font = '800 44px ' + FONT;
    ctx.fillText('PAUSED', 640, 340);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '600 17px ' + FONT;
    ctx.fillText('P or ENTER to resume · R to restart', 640, 380);
  }

  // ---- the scene -----------------------------------------------------------

  function drawWorldScene(world) {
    const player = world.cars[0];
    const b = world.track.bounds;
    // The camera looks ahead of the car, so speed reads in the frame.
    const lookX = player.x + player.vx * 0.32;
    const lookY = player.y + player.vy * 0.32;
    let camX = lookX - FIELD.width / 2;
    let camY = lookY - FIELD.height / 2;
    const margin = 150;
    const minCamX = b.minX - margin;
    const maxCamX = b.maxX + margin - FIELD.width;
    const minCamY = b.minY - margin;
    const maxCamY = b.maxY + margin - FIELD.height;
    camX = maxCamX > minCamX ? Math.min(maxCamX, Math.max(minCamX, camX)) : (b.minX + b.maxX) / 2 - FIELD.width / 2;
    camY = maxCamY > minCamY ? Math.min(maxCamY, Math.max(minCamY, camY)) : (b.minY + b.maxY) / 2 - FIELD.height / 2;
    const shakeX = world.shake > 0 ? (Math.random() - 0.5) * world.shake * 22 : 0;
    const shakeY = world.shake > 0 ? (Math.random() - 0.5) * world.shake * 22 : 0;
    ctx.save();
    ctx.translate(-Math.round(camX + shakeX), -Math.round(camY + shakeY));
    drawGround(world);
    drawAsphalt(world);
    drawSkids(world);
    for (const car of world.cars) drawCar(car, car.isPlayer);
    drawParticles(world);
    ctx.restore();
  }

  return {
    /** Paint `view`: { world, screen, trackIndex, carIndex, best, muted }. */
    draw(view) {
      fitCanvas();
      applyLogical();
      ctx.clearRect(0, 0, FIELD.width, FIELD.height);
      ctx.fillStyle = PALETTE.backdrop;
      ctx.fillRect(0, 0, FIELD.width, FIELD.height);
      const world = view.world;
      if (view.screen === SCREEN_TITLE) drawTitle(world, view);
      else if (view.screen === SCREEN_OVER) drawResults(world, view);
      else {
        drawWorldScene(world);
        drawHud(world, view);
        if (view.screen === SCREEN_PAUSED) drawPaused();
      }
    },
    toLogical,
    get buttons() {
      return buttons;
    },
  };
}

// The preview builder lives outside the closure so the title can draw a track
// it has never raced on. It is the same spline code the world uses.
import { buildTrack } from './track.js';
const previewTrackModule = { buildTrack };
