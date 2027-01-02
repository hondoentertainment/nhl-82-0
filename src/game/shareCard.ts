import { POSITIONS } from '../config/constants';
import type { SeasonChase } from '../types/game';
import { chaseHeadline } from './schedule';

export interface ShareCardInput {
  wins: number;
  losses: number;
  gradeLabel: string;
  modeLabel: string;
  rosterNames: string[];
  chase: SeasonChase;
  /** Everyone gets these spins, so the card must not show who was picked. */
  sharedDraft?: boolean;
  challengeCode?: string | null;
}

const STRIP = { x: 430, y: 196, columns: 41, pitch: 17, width: 13, height: 30, row: 42 };

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  // arcTo draws far outside the box when the radius is larger than half a side.
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawShareCard(input: ShareCardInput): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const grad = ctx.createLinearGradient(0, 0, 0, 630);
  grad.addColorStop(0, '#041018');
  grad.addColorStop(0.55, '#0a2436');
  grad.addColorStop(1, '#163a55');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1200, 630);

  ctx.fillStyle = '#d4a84b';
  ctx.font = '600 26px Oswald, Impact, sans-serif';
  ctx.fillText('NATIONAL HOCKEY LEAGUE', 72, 78);

  ctx.fillStyle = '#f4fbff';
  ctx.font = '700 110px Oswald, Impact, sans-serif';
  ctx.fillText('82-0', 72, 190);

  ctx.fillStyle = '#c9dcea';
  ctx.font = '600 28px Barlow, sans-serif';
  ctx.fillText(input.modeLabel, 72, 240);

  ctx.fillStyle = '#f4fbff';
  ctx.font = '700 96px Oswald, Impact, sans-serif';
  ctx.fillText(`${input.wins}-${input.losses}`, 72, 345);

  ctx.fillStyle = '#d4a84b';
  roundRect(ctx, 72, 368, 300, 52, 999);
  ctx.fill();
  ctx.fillStyle = '#06141f';
  ctx.font = '700 24px Oswald, Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(input.gradeLabel, 222, 403);
  ctx.textAlign = 'left';

  if (input.challengeCode) {
    const badge = `CODE ${input.challengeCode}`;
    ctx.font = '700 22px Barlow, sans-serif';
    const bw = Math.max(180, ctx.measureText(badge).width + 36);
    ctx.fillStyle = 'rgba(6, 20, 31, 0.85)';
    roundRect(ctx, 1200 - 72 - bw, 54, bw, 44, 999);
    ctx.fill();
    ctx.strokeStyle = '#d4a84b';
    ctx.lineWidth = 2;
    roundRect(ctx, 1200 - 72 - bw, 54, bw, 44, 999);
    ctx.stroke();
    ctx.fillStyle = '#d4a84b';
    ctx.textAlign = 'center';
    ctx.fillText(badge, 1200 - 72 - bw / 2, 83);
    ctx.textAlign = 'left';
  }

  input.chase.games.forEach((game, i) => {
    const x = STRIP.x + (i % STRIP.columns) * STRIP.pitch;
    const y = STRIP.y + Math.floor(i / STRIP.columns) * STRIP.row;
    // A loss is a short red stub, so it reads without the colour too.
    const height = game.won ? STRIP.height : STRIP.height / 2;
    ctx.fillStyle = i < input.chase.perfectStart ? '#d4a84b' : game.won ? '#7fb2d6' : '#e0334f';
    ctx.fillRect(x, y + STRIP.height - height, STRIP.width, height);
  });
  ctx.fillStyle = '#f4fbff';
  ctx.font = '600 30px Oswald, Impact, sans-serif';
  ctx.fillText(chaseHeadline(input.chase), STRIP.x, 330, 690);
  ctx.fillStyle = '#c9dcea';
  ctx.font = '600 24px Barlow, sans-serif';
  ctx.fillText(`Best streak: ${input.chase.bestStreak} straight wins`, STRIP.x, 368);

  if (input.sharedDraft) {
    ctx.fillStyle = '#f4fbff';
    ctx.font = '700 44px Oswald, Impact, sans-serif';
    ctx.fillText('Same spins for everyone. Your turn.', 72, 510);
  }

  const tileWidth = 340;
  const names = input.sharedDraft ? [] : input.rosterNames;
  names.forEach((name, i) => {
    const x = 72 + (i % 3) * (tileWidth + 18);
    const y = 446 + Math.floor(i / 3) * 66;
    ctx.fillStyle = 'rgba(4, 16, 24, 0.6)';
    roundRect(ctx, x, y, tileWidth, 54, 10);
    ctx.fill();
    ctx.fillStyle = '#e8c97a';
    ctx.font = '700 20px Barlow, sans-serif';
    ctx.fillText(POSITIONS[i] ?? '', x + 16, y + 34);
    ctx.fillStyle = '#f4fbff';
    ctx.font = '600 23px Barlow, sans-serif';
    ctx.fillText(name, x + 62, y + 35, tileWidth - 76);
  });

  ctx.fillStyle = 'rgba(201, 220, 234, 0.65)';
  ctx.font = '600 20px Barlow, sans-serif';
  ctx.fillText('Can you go 82-0?  nhl82.vercel.app', 72, 606);

  return canvas;
}

export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to export share card'));
    }, 'image/png');
  });
}
