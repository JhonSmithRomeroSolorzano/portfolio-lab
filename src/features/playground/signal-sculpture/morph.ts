import {
  morphPoint,
  type SculpturePoint,
} from "../../../domain/playground/signal-sculpture";

/** Own mutable frame storage separately from authored destinations and snapshots. */
export function createSculptureMorph(initial: readonly SculpturePoint[]) {
  if (!initial.length || initial.length > 2400)
    throw new RangeError("Invalid sculpture morph count.");
  const points = initial.map((point) => ({ ...point }));
  const from = initial.map((point) => ({ ...point }));
  let destination = initial;
  function sample(progress: number): readonly SculpturePoint[] {
    for (let i = 0; i < points.length; i++) {
      if (progress < 1)
        morphPoint(from[i], destination[i], progress, i, points[i]);
      else Object.assign(points[i], destination[i]);
    }
    return points;
  }
  return {
    sample,
    retarget(next: readonly SculpturePoint[], instant: boolean) {
      if (next.length !== points.length)
        throw new RangeError("Sculpture morph count changed.");
      // A new form can interrupt any frame. Snapshot before reusing its storage.
      for (let i = 0; i < points.length; i++) Object.assign(from[i], points[i]);
      destination = next;
      if (instant) sample(1);
    },
  };
}
