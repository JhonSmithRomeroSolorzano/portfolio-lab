import {
  approachSculptureView,
  sculpturePoints,
  type SculptureForm,
} from "../../../domain/playground/signal-sculpture";
import { observeCanvas } from "../../../shared/canvas/observe-canvas";
import { createSculptureProjection } from "./projection";
import { createSculptureMorph } from "./morph";

/** Canvas owns pixels and the clock; React owns controls, not per-frame state. */
export function createSculptureRenderer(
  canvas: HTMLCanvasElement,
  onUnavailable: () => void = () => {},
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  const count = window.matchMedia("(max-width: 600px)").matches ? 720 : 1800;
  const projection = createSculptureProjection(count);
  let form: SculptureForm = "monogram";
  const morph = createSculptureMorph(sculpturePoints(form, count));
  let points = morph.sample(1);
  let elapsed = 0;
  let transition = 1;
  let pulse = 10;
  let playing = false;
  let disposed = false;
  let frame = 0;
  let previous = 0;
  let width = 1;
  let height = 1;
  let pointer = { x: 0, y: 0 };
  let pointerTarget = { x: 0, y: 0 };
  let colors: string[] = [];

  function draw() {
    if (!ctx || disposed) return;
    ctx.clearRect(0, 0, width, height);
    // A full, slow turn makes the monogram's perspective/depth perceptible.
    // The same paused clock keeps rotation frozen between explicit plays.
    const tilt = elapsed * (form === "monogram" ? 0.24 : 0.14);
    const projected = projection.sample(
      points,
      width,
      height,
      tilt,
      pointer,
      pulse,
    );
    for (const p of projected) {
      ctx.fillStyle = colors[p.i % 19 === 0 ? 1 : 0];
      const radius = (width < 600 ? 1 : 1.2) + (p.depth + 0.6) * 0.65;
      ctx.globalAlpha = 0.035;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = Math.min(0.95, 0.4 + (p.depth + 0.6) * 0.45);
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function tick(now: number) {
    const dt = previous ? Math.min((now - previous) / 1000, 0.05) : 0;
    previous = now;
    pointer = approachSculptureView(pointer, pointerTarget, dt);
    elapsed += dt;
    pulse += dt;
    if (transition < 1) {
      transition = Math.min(1, transition + dt / 1.8);
      points = morph.sample(transition);
    }
    draw();
    if (playing) frame = requestAnimationFrame(tick);
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
    previous = 0;
    // Preserve frozen pixels; a later Play eases back from the saved view.
    pointerTarget = { x: 0, y: 0 };
  }
  const stopObserving = observeCanvas(canvas, ctx, (nextWidth, nextHeight) => {
    width = nextWidth;
    height = nextHeight;
    const css = getComputedStyle(canvas);
    colors = ["--accent", "--lab-trace"].map((name) =>
      css.getPropertyValue(name).trim(),
    );
    draw();
  });
  function dispose() {
    if (disposed) return;
    disposed = true;
    pause();
    stopObserving();
    canvas.removeEventListener("contextlost", lost);
  }
  function lost(event: Event) {
    // This visit keeps its SVG fallback; do not restore an unused context.
    event.preventDefault();
    dispose();
    onUnavailable();
  }
  canvas.addEventListener("contextlost", lost);
  return {
    settle() {
      points = morph.sample(1);
      transition = 1;
      pointer = { x: 0, y: 0 };
      pointerTarget = { x: 0, y: 0 };
      elapsed = 0;
      pulse = 10;
      draw();
    },
    setForm(next: SculptureForm, instant: boolean) {
      if (next === form && !instant) return;
      form = next;
      morph.retarget(sculpturePoints(next, count), instant);
      transition = instant ? 1 : 0;
      draw();
    },
    play() {
      if (playing || disposed) return;
      playing = true;
      frame = requestAnimationFrame(tick);
    },
    pause,
    pulse() {
      pulse = 0;
    },
    pointer(x: number, y: number) {
      pointerTarget = { x, y };
    },
    reset() {
      pause();
      elapsed = 0;
      pulse = 10;
      pointer = { x: 0, y: 0 };
      pointerTarget = { x: 0, y: 0 };
    },
    dispose,
  };
}
