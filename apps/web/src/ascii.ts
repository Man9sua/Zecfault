const cols = 82,
  rows = 42;
const ink = [" .:;,-", "+=x*/", "80OQH$", "@#%&MW"] as const;
const alphabet = ink.join("").trim();
const sample = (k: number) => {
  const n = Math.sin(k * 37.13 + 21.79) * 43758.5453;
  return n - Math.floor(n);
};

function hook() {
  const points: [number, number][] = [];
  function curve(
    x: number,
    y: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    ex: number,
    ey: number,
  ) {
    for (let i = 0; i <= 64; i++) {
      const t = i / 64,
        u = 1 - t;
      const at = (p: number, a: number, b: number, e: number) =>
        u ** 3 * p + 3 * u * u * t * a + 3 * u * t * t * b + t ** 3 * e;
      points.push([at(x, ax, bx, ex), at(y, ay, by, ey)]);
    }
  }
  curve(21.5, 13.7, 21.5, 1.1, 43.4, 1.2, 43.4, 13.2);
  curve(43.4, 13.2, 43.4, 21.8, 32.2, 19.1, 32.2, 28.6);
  return points;
}

interface Cell {
  offset: number;
  char: string;
  x: number;
  y: number;
  start: number;
  end: number;
}

function grid() {
  const line = hook();
  const cells: Cell[] = [];
  let last = 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = (col + 0.5) * 0.6,
        y = row + 0.5;
      const stem = Math.min(5.55 - y * 0.088 - Math.abs(x - 7), y - 0.5, 29.3 - y);
      let nearest = Infinity;
      if (x > 15 && y < 31) {
        for (const [a, b] of line) nearest = Math.min(nearest, (x - a) ** 2 + (y - b) ** 2);
      }
      const arc = Math.min(4.55 - Math.sqrt(nearest), x < 26 ? 14.4 - y : 29.3 - y);
      const dot = 4.65 - Math.hypot(Math.min(Math.abs(x - 7), Math.abs(x - 32.2)), y - 37);
      const depth = Math.max(stem, arc, dot);
      if (depth < -0.15) continue;
      const offset = row * (cols + 1) + col;
      const light = 0.52 * Math.sin(x * 0.6 + y * 0.38) + 0.85 * sample(offset);
      const level = depth < 0.45 ? 0 : depth + light < 1.6 ? 1 : depth + light < 3 ? 2 : 3;
      const set = ink[level];
      const char = set[Math.floor(sample(offset + 18) * set.length)];
      if (!char || char === " ") continue;
      const start = Math.max(0, row * 30 + col * 3.8 + sample(offset + 754) * 150 - 65);
      const end = start + 150 + sample(offset + 121) * 175;
      last = Math.max(last, end);
      cells.push({ offset, char, x, y, start, end });
    }
  }
  const blank = Array.from(Array(rows).fill(" ".repeat(cols)).join("\n"));
  function frame(ms: number) {
    const out = blank.slice();
    for (const { offset, start, end, char } of cells) {
      if (ms < start) continue;
      out[offset] =
        ms >= end
          ? char
          : (alphabet[Math.floor(sample(offset + Math.floor(ms / 42)) * alphabet.length)] ?? char);
    }
    return out.join("");
  }
  return { frame, last, done: frame(last), cells, width: cols * 0.6, height: rows };
}
export const punctuation = grid();
