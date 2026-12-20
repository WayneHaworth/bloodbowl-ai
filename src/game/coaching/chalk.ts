import { onPitch, sameSquare, type BotView, type Square } from '../../engine/index.ts';

export type Ink = 'move' | 'threat' | 'ring' | 'zone' | 'ghost';
export interface Mark {
  ink: Ink;
  points: Square[];
  player?: string;
}

export const address = (p: Square) => p.x + ',' + p.y;

// A small drawing vocabulary, with no game actions or executable input.
// Require the visible position code so a delayed message cannot mark a new turn.
export function readDrawing(source: string, code: string, view: BotView) {
  const lines = source.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.shift() !== code) throw Error('Position changed. Use the current code on the first line.');
  if (!lines.length || lines.length > 24 || source.length > 2000) throw Error('Enter 1 to 24 short lines.');
  const square = (word: string) => {
    const p = view.players.find(q => q.id === word && q.location === 'pitch');
    if (p?.pos) return p.pos;
    const xy = /^(\d+),(\d+)$/.exec(word);
    const pos = xy && { x: Number(xy[1]), y: Number(xy[2]) };
    if (!pos || !onPitch(view.format, pos)) throw Error('Unknown player or square: ' + word);
    return pos;
  };
  const marks: Mark[] = [];
  const notes: string[] = [];
  for (const line of lines) {
    const [ink, ...args] = line.split(/\s+/);
    if (ink === 'note' && args.length) notes.push(args.join(' '));
    else if (ink === 'ghost' && args.length === 2 && view.players.some(p => p.id === args[0])) {
      marks.push({ ink, player: args[0]!, points: [square(args[1]!)] });
    } else if ((ink === 'ring' || ink === 'zone') && args.length) {
      marks.push({ ink, points: args.map(square) });
    } else if ((ink === 'threat' || ink === 'move') && args.length >= 2) {
      const points = args.map(square);
      if (points.some((p, i) => i && sameSquare(p, points[i - 1]!))) throw Error('Choose two different squares.');
      marks.push({ ink, points });
    } else throw Error('Check this line: ' + line);
  }
  return { marks, text: notes.join(' ') };
}

export function drawInk(ctx: CanvasRenderingContext2D, marks: readonly Mark[], cell: number,
  corner: (s: Square) => Square) {
  ctx.save();
  ctx.scale(cell, cell);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.shadowColor = '#090d10';
  ctx.shadowBlur = cell * .07;
  for (const { ink, points } of marks) {
    const colour = { move: '#82ffbd', threat: '#ff6858', ring: '#ffda79', zone: '#ff735e', ghost: '#abffdc' }[ink];
    ctx.strokeStyle = ctx.fillStyle = colour;
    ctx.lineWidth = .08;
    const path = points.map(s => {
      const { x, y } = corner(s);
      return { x: x / cell + .5, y: y / cell + .5 };
    });
    if (ink === 'zone') {
      for (const p of path) {
        ctx.fillStyle = '#ff624451';
        ctx.fillRect(p.x - .49, p.y - .49, .98, .98);
        ctx.lineWidth = .025;
        ctx.strokeRect(p.x - .47, p.y - .47, .94, .94);
      }
      continue;
    }
    if (ink === 'ring' || ink === 'ghost') {
      ctx.save();
      if (ink === 'ghost') ctx.setLineDash([.12, .12]);
      for (const p of path) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, .47, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }
    if (path.length < 2) continue;
    const tip = path.at(-1)!, prev = path.at(-2)!;
    const angle = Math.atan2(tip.y - prev.y, tip.x - prev.x);
    ctx.save();
    if (ink === 'threat') ctx.setLineDash([.22, .15]);
    ctx.beginPath();
    for (const p of path) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.translate(tip.x, tip.y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(-.62, -.19);
    ctx.lineTo(-.36, 0);
    ctx.lineTo(-.62, .19);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
