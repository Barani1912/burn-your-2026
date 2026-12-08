import { createSeededRng } from './edge';

/**
 * Draws the shared aged-map / rusted parchment paper texture onto a 2D canvas.
 * Used identically by Compose (PaperForm), Burning (shaderBurn), and Replay Preview (Released)
 * so the paper look, color, grain, and ruled lines match 1:1 across every stage.
 */
export function drawAgedParchmentPaper(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  seed: number,
  scale = 1.5
): void {
  const w = Math.max(1, Math.round(cssWidth * scale));
  const h = Math.max(1, Math.round(cssHeight * scale));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }

  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  // Rich rusted / aged-map parchment base (#b88752 -> #d9b07a -> #e7c89b)
  ctx.fillStyle = '#bd8d57';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  const rad = ctx.createRadialGradient(
    cssWidth * 0.5,
    cssHeight * 0.46,
    18,
    cssWidth * 0.5,
    cssHeight * 0.5,
    Math.max(cssWidth, cssHeight) * 0.72
  );
  rad.addColorStop(0, 'rgba(235, 206, 162, 0.92)');
  rad.addColorStop(0.55, 'rgba(211, 170, 118, 0.78)');
  rad.addColorStop(1, 'rgba(164, 114, 62, 0.85)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  // Subtle rusted edge darkening for authentic old-paper depth
  const edgeShade = ctx.createLinearGradient(0, 0, 0, cssHeight);
  edgeShade.addColorStop(0, 'rgba(92, 52, 22, 0.16)');
  edgeShade.addColorStop(0.1, 'rgba(92, 52, 22, 0)');
  edgeShade.addColorStop(0.9, 'rgba(92, 52, 22, 0)');
  edgeShade.addColorStop(1, 'rgba(84, 46, 18, 0.2)');
  ctx.fillStyle = edgeShade;
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  // Horizontal ruled lines (30px rhythm matching textarea line-height)
  const compact = cssHeight < 290;
  const padTop = compact ? 18 : 26;
  const lineH = 30;

  ctx.strokeStyle = 'rgba(54, 30, 14, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = padTop + lineH; y <= cssHeight - 10; y += lineH) {
    ctx.moveTo(0, y - 0.5);
    ctx.lineTo(cssWidth, y - 0.5);
  }
  ctx.stroke();

  // Organic parchment fiber flecks (light + dark aged specks)
  const rng = createSeededRng((seed ^ 0x517cc1b7) >>> 0);
  for (let i = 0; i < 480; i += 1) {
    const x = rng() * cssWidth;
    const y = rng() * cssHeight;
    const len = 1 + rng() * 2.4;
    const roll = rng();
    if (roll > 0.65) {
      ctx.fillStyle = 'rgba(255, 240, 212, 0.24)';
    } else if (roll > 0.25) {
      ctx.fillStyle = 'rgba(98, 56, 24, 0.12)';
    } else {
      ctx.fillStyle = 'rgba(66, 36, 14, 0.16)';
    }
    ctx.fillRect(x, y, len, 1);
  }

  ctx.restore();
}
