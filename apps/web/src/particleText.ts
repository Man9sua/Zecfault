import { punctuation } from "./ascii.js";

const radius = 11;
const returnTimeMs = 95;

function splitGlyphs(art: HTMLPreElement) {
  const fragment = document.createDocumentFragment();
  let cursor = 0;
  const glyphs = punctuation.cells.map(({ offset, char, x, y }) => {
    if (offset > cursor) fragment.append(punctuation.done.slice(cursor, offset));
    const node = document.createElement("span");
    node.textContent = char;
    fragment.append(node);
    cursor = offset + 1;
    return { node, x, y, dx: 0, dy: 0, vx: 0, vy: 0 };
  });
  fragment.append(punctuation.done.slice(cursor));
  art.replaceChildren(fragment);
  return glyphs;
}

export function particleText(art: HTMLPreElement) {
  let glyphs: ReturnType<typeof splitGlyphs> = [];
  let pointer: { x: number; y: number; clientX: number; clientY: number } | undefined;
  let raf = 0;
  let previous = 0;

  function restore() {
    if (!glyphs.length) return;
    art.textContent = punctuation.done;
    glyphs = [];
  }

  function draw(now: number) {
    const dt = previous ? Math.min(64, now - previous) : 16;
    previous = now;
    const decay = Math.exp(-dt / returnTimeMs);
    let moving = false;
    for (const g of glyphs) {
      const x = pointer ? g.x - pointer.x : 0;
      const y = pointer ? g.y - pointer.y : 0;
      const r = Math.hypot(x, y);
      const force = r > 0 && r < radius ? (4.5 * (1 - r / radius) ** 2) / r : 0;
      const tx = x * force;
      const ty = y * force;
      if (!force && !g.dx && !g.dy && !g.vx && !g.vy) continue;
      g.dx = tx + (g.dx - tx + g.vx * dt) * decay;
      g.dy = ty + (g.dy - ty + g.vy * dt) * decay;
      g.vx *= decay;
      g.vy *= decay;
      const remaining = Math.hypot(g.dx - tx, g.dy - ty) + Math.hypot(g.vx, g.vy) * returnTimeMs;
      if (remaining > 0.01) {
        moving = true;
      } else {
        g.dx = tx;
        g.dy = ty;
        g.vx = g.vy = 0;
      }
      g.node.style.translate = g.dx || g.dy ? `${g.dx.toFixed(3)}em ${g.dy.toFixed(3)}em` : "";
    }
    raf = moving ? requestAnimationFrame(draw) : 0;
    if (!moving && !pointer) restore();
  }

  function wake() {
    if (raf) return;
    previous = 0;
    raf = requestAnimationFrame(draw);
  }
  function move({ clientX, clientY }: Pick<PointerEvent, "clientX" | "clientY">) {
    const bounds = art.getBoundingClientRect();
    if (!glyphs.length) glyphs = splitGlyphs(art);
    pointer = {
      clientX,
      clientY,
      x: ((clientX - bounds.left) / bounds.width) * punctuation.width,
      y: ((clientY - bounds.top) / bounds.height) * punctuation.height,
    };
    wake();
    return pointer;
  }
  function burst(event: PointerEvent) {
    if (event.button !== 0) return;
    const origin = move(event);
    for (const g of glyphs) {
      const angle = Math.atan2(g.y - origin.y, g.x - origin.x) + Math.random() - 0.5;
      const speed = 0.08 + Math.random() * 0.14;
      g.vx = Math.cos(angle) * speed;
      g.vy = Math.sin(angle) * speed;
    }
  }
  function resize() {
    if (pointer) move(pointer);
  }
  function release() {
    pointer = undefined;
    if (glyphs.length) wake();
  }

  art.addEventListener("pointermove", move);
  art.addEventListener("pointerdown", burst);
  art.addEventListener("pointerleave", release);
  art.addEventListener("pointercancel", release);
  window.addEventListener("resize", resize);
  window.addEventListener("blur", release);
  return () => {
    cancelAnimationFrame(raf);
    art.removeEventListener("pointermove", move);
    art.removeEventListener("pointerdown", burst);
    art.removeEventListener("pointerleave", release);
    art.removeEventListener("pointercancel", release);
    window.removeEventListener("resize", resize);
    window.removeEventListener("blur", release);
    restore();
  };
}
