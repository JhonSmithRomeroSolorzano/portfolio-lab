import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { useClientReady } from "../../shared/hooks/useClientReady";
import { ExperimentBoundary } from "./ExperimentBoundary";

type Props = {
  id: string;
  title: string;
  titleId?: string;
  load: () => Promise<ComponentType>;
  entryAliases?: readonly string[];
};

const NO_ALIASES: readonly string[] = [];
const landingInputs = [
  "wheel",
  "touchstart",
  "pointerdown",
  "pointermove",
  "keydown",
] as const;

/** Keep career content independent of the optional interactive downloads. */
export function DeferredExperiment({
  id,
  title,
  titleId,
  load,
  entryAliases = NO_ALIASES,
}: Props) {
  const ready = useClientReady();
  const container = useRef<HTMLDivElement>(null);
  const [requested, setRequested] = useState(false);
  const started = useRef(false);
  const anchorUninterrupted = useRef(true);
  const [Experiment, setExperiment] = useState<ComponentType>();
  const [failed, setFailed] = useState(false);

  const request = useCallback(() => {
    if (started.current) return;
    started.current = true;
    if (container.current?.contains(document.activeElement)) {
      document.getElementById(id)?.focus({ preventScroll: true });
    }
    setRequested(true);
  }, [id]);

  useEffect(() => {
    if (requested) return;
    const enter = () => {
      const hash = window.location.hash;
      if (hash === `#${id}` || entryAliases.includes(hash)) {
        request();
      }
    };
    enter();
    window.addEventListener("hashchange", enter);
    if (typeof IntersectionObserver === "undefined") {
      request();
      return () => window.removeEventListener("hashchange", enter);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          request();
          observer.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    if (container.current) observer.observe(container.current);
    return () => {
      observer.disconnect();
      window.removeEventListener("hashchange", enter);
    };
  }, [id, entryAliases, request, requested]);

  useLayoutEffect(() => {
    if (!requested || failed || !anchorUninterrupted.current) return;
    const target = document.getElementById(id);
    const ownsLanding = () =>
      window.location.hash === `#${id}` && document.activeElement === target;
    // A nearby download may become the destination before it resolves.
    // Once mounted, only the focused destination needs alignment tracking.
    if (!target || (Experiment && !ownsLanding())) return;

    let frame = 0;
    let observer: ResizeObserver | undefined;
    let active = true;
    const release = () => {
      active = false;
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
      target.removeEventListener("blur", leave);
      landingInputs.forEach((type) =>
        window.removeEventListener(type, interrupt),
      );
    };
    const interrupt = () => {
      anchorUninterrupted.current = false;
      release();
    };
    const leave = (event: FocusEvent) => {
      // A tab losing window focus alone is not a new destination.
      if (event.relatedTarget) interrupt();
    };
    target.addEventListener("blur", leave);
    // Hover is exploration too, even while the anchor retains focus.
    landingInputs.forEach((type) =>
      window.addEventListener(type, interrupt, { passive: true }),
    );
    if (!Experiment) return release;

    const align = () => {
      frame = 0;
      if (!active) return;
      if (ownsLanding())
        target.scrollIntoView({ behavior: "instant", block: "start" });
      else interrupt();
    };
    const schedule = () => {
      if (active && !frame) frame = requestAnimationFrame(align);
    };
    // A neighboring download can move the destination after this one mounts.
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(schedule);
      observer.observe(target.closest("main") ?? target);
    }
    schedule();
    return release;
  }, [requested, failed, Experiment, id]);

  useEffect(() => {
    if (!requested) return;
    let current = true;
    load().then(
      (component) => {
        if (current) setExperiment(() => component);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [requested, load]);

  return (
    <div ref={container} className="deferred-experiment" data-experiment={id}>
      {Experiment ? (
        <ExperimentBoundary title={title} titleId={titleId}>
          <Experiment />
        </ExperimentBoundary>
      ) : (
        <div className="experiment-placeholder">
          {titleId && <h3 id={titleId}>{title}</h3>}
          <p role="status">
            {failed
              ? `${title} couldn’t load. Check your connection and reload to try again.`
              : requested
                ? `Loading ${title}…`
                : !ready
                  ? `${title} becomes interactive when JavaScript loads. Your résumé and contact links are ready above.`
                  : `${title} is ready to explore.`}
          </p>
          {failed ? (
            <button
              type="button"
              onClick={() => {
                window.location.hash = id;
                window.location.reload();
              }}
            >
              Reload page
            </button>
          ) : (
            !requested &&
            ready && (
              <button type="button" onClick={request}>
                Load {title}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
