// Canvas drawing shared by the simulated demo (main.js) and the live client (live.js).
import { LEVEL, SUB, KIND } from '../src/sim.js';

export const COLORS = ['#ff6b6b', '#4dabf7', '#ffd43b', '#69db7c', '#da77f2', '#ffa94d', '#3bc9db', '#f783ac'];

export function draw(canvas, bodies, { me = null, ghost = null } = {}) {
  const g = canvas.getContext('2d');
  const k = canvas.width / (LEVEL.width / SUB);
  g.setTransform(k, 0, 0, k, 0, 0);
  g.clearRect(0, 0, LEVEL.width / SUB, LEVEL.height / SUB);
  const goal = LEVEL.goal;
  for (const s of LEVEL.solids) {
    const isGoal = s.y === goal.top;
    g.fillStyle = isGoal ? '#2f9e44' : '#3a3f4b';
    g.fillRect(s.x / SUB, s.y / SUB, s.w / SUB, s.h / SUB);
  }
  g.fillStyle = '#69db7c';
  g.font = '12px system-ui';
  g.fillText('GOAL', goal.x / SUB + 8, goal.top / SUB - 6);

  for (const b of bodies) {
    const x = b.x / SUB;
    const y = b.y / SUB;
    if (b.kind === KIND.CRATE) {
      g.fillStyle = '#8d6e4f';
      g.fillRect(x, y, b.w / SUB, b.h / SUB);
      g.strokeStyle = '#5b4632';
      g.lineWidth = 2;
      g.strokeRect(x + 1, y + 1, b.w / SUB - 2, b.h / SUB - 2);
      g.fillStyle = '#f1e3d3';
      g.fillText('×2', x + 16, y + 24);
      continue;
    }
    g.fillStyle = COLORS[(b.id - 1) % COLORS.length];
    g.fillRect(x, y, b.w / SUB, b.h / SUB);
    g.fillStyle = '#111';
    g.font = 'bold 13px system-ui';
    g.fillText(String(b.id), x + 8, y + 17);
    g.font = '12px system-ui';
    if (b.id === me) {
      g.strokeStyle = '#fff';
      g.lineWidth = 2;
      g.strokeRect(x - 1, y - 1, b.w / SUB + 2, b.h / SUB + 2);
    }
  }
  if (ghost) {
    g.setLineDash([4, 3]);
    g.lineWidth = 1.5;
    for (const b of ghost) {
      g.strokeStyle = b.kind === KIND.CRATE ? '#d0b090' : COLORS[(b.id - 1) % COLORS.length];
      g.strokeRect(b.x / SUB, b.y / SUB, b.w / SUB, b.h / SUB);
    }
    g.setLineDash([]);
  }
}

