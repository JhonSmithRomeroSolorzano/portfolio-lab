import assert from "node:assert/strict";
import test from "node:test";
import {
  morphPoint,
  sculptureForms,
  sculpturePoints,
  type SculpturePoint,
} from "../src/domain/playground/signal-sculpture";
import { createSculptureMorph } from "../src/features/playground/signal-sculpture/morph";

// Original allocating formula, independent of the output-buffer implementation.
function reference(
  from: SculpturePoint,
  to: SculpturePoint,
  progress: number,
  index: number,
) {
  const t = Math.max(0, Math.min(1, progress));
  const ease = t * t * (3 - 2 * t);
  const scatter = Math.sin(Math.PI * t) * 0.24;
  return {
    x: from.x + (to.x - from.x) * ease + Math.sin(index * 2.3) * scatter,
    y: from.y + (to.y - from.y) * ease + Math.cos(index * 1.7) * scatter,
    z: from.z + (to.z - from.z) * ease + Math.sin(index) * scatter,
  };
}

test("morph output buffers preserve the allocating API and exact coordinates", () => {
  const from = Object.freeze({ x: -0.7, y: 0.3, z: -0.1 });
  const to = Object.freeze({ x: 0.8, y: -0.2, z: 0.4 });
  const out = { x: 0, y: 0, z: 0 };
  for (const t of [-1, 0, 0.001, 0.4, 0.999, 1, 2])
    for (const index of [0, 1, 719, 1799, 2399]) {
      const expected = reference(from, to, t, index);
      assert.deepEqual(morphPoint(from, to, t, index), expected);
      assert.equal(morphPoint(from, to, t, index, out), out);
      assert.deepEqual(out, expected);
    }
  assert.notEqual(morphPoint(from, to, 0.5, 1), morphPoint(from, to, 0.5, 1));
});

test("morph storage retains exact geometry and bounded identities through interrupted transitions", () => {
  for (const count of [1, 720, 1800, 2400]) {
    const forms = sculptureForms.map((form) =>
      Object.freeze(
        sculpturePoints(form, count).map((point) => Object.freeze(point)),
      ),
    );
    const before = structuredClone(forms);
    const morph = createSculptureMorph(forms[0]);
    const buffer = morph.sample(1);
    const identities = [...buffer];
    let expected = structuredClone(forms[0]);
    // Retarget before completion, settle for reduced motion, reset instantly,
    // then start again from both settled and partially morphed forms.
    const journeys = [
      { target: 1, instant: false, samples: [0, 0.03, 0.2, 0.43] },
      { target: 2, instant: false, samples: [0, 0.01, 0.67] },
      { target: 1, instant: false, samples: [0, 0.75, 1, 1] },
      { target: 0, instant: true, samples: [1] },
      { target: 2, instant: false, samples: [0.2, 1] },
      { target: 1, instant: true, samples: [1] },
      { target: 0, instant: false, samples: [0, 0.5, 0.999, 1] },
    ];
    for (const { target, instant, samples } of journeys) {
      const start = structuredClone(expected);
      morph.retarget(forms[target], instant);
      if (instant) expected = structuredClone(forms[target]);
      assert.deepEqual(
        buffer,
        expected,
        "retarget must not jump unless instant",
      );
      for (const progress of samples) {
        expected =
          progress < 1
            ? forms[target].map((p, i) => reference(start[i], p, progress, i))
            : structuredClone(forms[target]);
        const actual = morph.sample(progress);
        assert.equal(actual, buffer);
        assert.deepEqual(actual, expected);
        actual.forEach((point, i) => assert.equal(point, identities[i]));
      }
    }
    assert.deepEqual(
      forms,
      before,
      "authored destinations must remain untouched",
    );
    assert.throws(() => morph.retarget([], false), RangeError);
    assert.deepEqual(
      morph.sample(1),
      expected,
      "rejected targets preserve the scene",
    );
  }
  assert.throws(() => createSculptureMorph([]), RangeError);
  assert.throws(
    () =>
      createSculptureMorph(
        Array.from({ length: 2401 }, () => ({ x: 0, y: 0, z: 0 })),
      ),
    RangeError,
  );
});
