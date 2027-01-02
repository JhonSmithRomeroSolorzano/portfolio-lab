import { useEffect, useRef, useState } from "react";
import { useClientReady } from "../hooks/useClientReady";
import {
  useMotionPreference,
  useReducedMotion,
} from "../hooks/useReducedMotion";
import { setMotionPreference } from "../motion/motion-preference";

export function MotionSettings() {
  const ready = useClientReady();
  const preference = useMotionPreference();
  const reduced = useReducedMotion();
  const [saved, setSaved] = useState(true);
  const disclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const dismissOutside = (event: PointerEvent | FocusEvent) => {
      const panel = disclosure.current;
      if (
        panel?.open &&
        event.target instanceof Node &&
        !panel.contains(event.target)
      )
        panel.open = false;
    };
    // Clicking non-focusable help can leave the panel open with focus on body.
    const escape = (event: KeyboardEvent) => {
      const panel = disclosure.current;
      if (event.key !== "Escape" || event.defaultPrevented || !panel?.open)
        return;
      event.preventDefault();
      panel.open = false;
      panel.querySelector("summary")?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  return (
    <details ref={disclosure} className="motion-settings">
      <summary aria-label="Motion settings" title="Motion settings">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path d="M3 7h6m6 0h6M3 17h10m6 0h2" />
          <circle cx="12" cy="7" r="3" />
          <circle cx="16" cy="17" r="3" />
        </svg>
        <span>Motion</span>
      </summary>
      <div className="motion-settings-panel">
        <fieldset
          disabled={!ready}
          aria-describedby="motion-preference-status motion-preference-help"
        >
          <legend>Animation preference</legend>
          <label>
            <input
              type="radio"
              name="animation-preference"
              value="system"
              checked={preference === "system"}
              onChange={() => setSaved(setMotionPreference("system"))}
            />
            Follow device
          </label>
          <label>
            <input
              type="radio"
              name="animation-preference"
              value="reduce"
              checked={preference === "reduce"}
              onChange={() => setSaved(setMotionPreference("reduce"))}
            />
            Reduce animation
          </label>
        </fieldset>
        <p role="status" id="motion-preference-status">
          {!ready
            ? "Enable JavaScript to change this setting."
            : reduced
              ? "Reduced motion is on."
              : "Animations follow your device."}
          {!saved && " Applied for this visit; browser storage is unavailable."}
        </p>
        <p id="motion-preference-help">
          Your device’s reduced-motion setting is always respected.
        </p>
      </div>
    </details>
  );
}
