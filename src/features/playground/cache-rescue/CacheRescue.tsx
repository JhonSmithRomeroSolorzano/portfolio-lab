import { useLayoutEffect, useRef } from "react";
import { CacheArena } from "./CacheArena";
import { ROUNDS } from "./rounds";
import { useCacheRescue } from "./useCacheRescue";

function focusPrediction(
  panel: HTMLDetailsElement | null,
  input: HTMLInputElement | null,
) {
  if (!panel || !input) return;
  panel.open = true;
  input.focus({ preventScroll: true });
  // Native focus alone may leave a partially visible field clipped.
  input.scrollIntoView({
    behavior: "instant",
    block: "center",
    inline: "nearest",
  });
}

export function CacheRescue() {
  const {
    prediction,
    predictionError,
    predictionInput,
    guess,
    round,
    shared,
    time,
    playing,
    reduced,
    arena,
    settings,
    run,
    counts,
    finished,
    unsharedReads,
    reset,
    chooseRound,
    chooseStrategy,
    togglePlayback,
  } = useCacheRescue();
  const launch = useRef<HTMLButtonElement>(null);
  const focusNextLaunch = useRef(false);
  useLayoutEffect(() => {
    if (!focusNextLaunch.current) return;
    focusNextLaunch.current = false;
    // The new challenge and cleared prediction must exist before native focus
    // reads their geometry or exposes the launch control's context.
    const control = launch.current;
    if (!control) return;
    control.focus({ preventScroll: true });
    // Some browsers retain focus without revealing it after the reset reflow.
    control.scrollIntoView({
      behavior: "instant",
      block: "center",
      inline: "nearest",
    });
  }, [round]);
  const predictionPanel = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    if (!predictionError) return;
    // Focus after the error text commits so native scrolling uses final geometry.
    focusPrediction(predictionPanel.current, predictionInput.current);
  }, [predictionError, predictionInput]);

  return (
    <div className={`cache-game ${playing ? "is-playing" : ""}`}>
      <div className="cache-intro">
        <span className="play-kicker">06 / A SMALL RESCUE MISSION</span>
        <h3 id="rescue-title">
          Beat the rush.
          <br />
          <em>Share the work.</em>
        </h3>
        <p>
          One empty cache. A crowd asking for the same thing. Deliver every
          reply using just one database read.
        </p>
        <div
          className="cache-rounds"
          role="group"
          aria-label="Choose a challenge"
        >
          {ROUNDS.map((r, i) => (
            <button
              key={r.name}
              aria-label={`Challenge ${String(i + 1).padStart(2, "0")}: ${r.name}`}
              aria-pressed={i === round}
              onClick={() => chooseRound(i)}
            >
              {String(i + 1).padStart(2, "0")}
            </button>
          ))}
        </div>
        <h4>{settings.name}</h4>
        <p className="cache-mission">{settings.note}</p>
        <div
          className="cache-strategies"
          role="group"
          aria-label="Choose a rescue strategy"
        >
          <button aria-pressed={!shared} onClick={() => chooseStrategy(false)}>
            <span aria-hidden="true">↗ ↗ ↗</span>
            <strong>Everyone fetches</strong>
            <small>Each miss starts a read</small>
          </button>
          <button aria-pressed={shared} onClick={() => chooseStrategy(true)}>
            <span aria-hidden="true">↗ → ↘</span>
            <strong>Share one fetch</strong>
            <small>Wait for one answer</small>
          </button>
        </div>
        <details className="cache-prediction" ref={predictionPanel}>
          <summary>Predict before you play</summary>
          <label htmlFor="cache-prediction">How many database reads?</label>
          <input
            ref={predictionInput}
            id="cache-prediction"
            type="number"
            inputMode="numeric"
            min="1"
            max={settings.requests}
            step="1"
            value={prediction}
            disabled={time >= 0}
            onInput={(event) => guess(event.currentTarget.value)}
            aria-invalid={!!predictionError}
            aria-describedby={
              predictionError
                ? "cache-prediction-help cache-prediction-error"
                : "cache-prediction-help"
            }
          />
          <p id="cache-prediction-help">
            Optional. Pick 1–{settings.requests}, then send the crowd. Reset or
            change strategy to make another prediction.
          </p>
          {predictionError && (
            <p id="cache-prediction-error" role="alert">
              {predictionError}
            </p>
          )}
          <p className="cache-prediction-result" role="status">
            {finished && prediction !== ""
              ? Number(prediction) === counts.queries
                ? `You called it: ${counts.queries} database ${counts.queries === 1 ? "read" : "reads"}.`
                : `You predicted ${Number(prediction)}; the model needed ${counts.queries}. ${counts.queries === 1 ? "The first fetch fills the cache; later requests reuse the answer." : "Each request arriving before the refill starts its own database read."}`
              : ""}
          </p>
        </details>
        <div className="cache-actions">
          <button
            ref={launch}
            className="cache-launch"
            onClick={() => {
              // Identical errors may not produce another React commit.
              if (!togglePlayback() && predictionError) {
                focusPrediction(
                  predictionPanel.current,
                  predictionInput.current,
                );
              }
            }}
          >
            {reduced
              ? "Send & see the result"
              : playing
                ? "Pause the rush"
                : finished
                  ? "Play again"
                  : time < 0
                    ? "Send the crowd →"
                    : "Resume the rush"}
          </button>
          <button className="cache-reset" onClick={() => reset()}>
            Reset
          </button>
        </div>
      </div>
      <div className="cache-console" ref={arena}>
        <CacheArena run={run} time={time} settings={settings} counts={counts} />
        <p
          className="cache-feedback"
          role="status"
          aria-live={playing ? "off" : "polite"}
          aria-atomic="true"
        >
          {finished
            ? counts.queries === 1
              ? `Mission complete. ${counts.done} replies, one database read.${unsharedReads > 1 ? ` Sharing avoided ${unsharedReads - 1} duplicate reads.` : " This time, both strategies need only one read: the cache refills before the next arrival."}`
              : `${counts.done} replies delivered, but ${counts.queries} database reads. Try sharing the first fetch to avoid duplicate work.`
            : time < 0
              ? "Choose a strategy, then send the crowd. Every dot is one request."
              : `${counts.done} of ${settings.requests} replies delivered. ${counts.queries} database ${counts.queries === 1 ? "read" : "reads"} started.`}
        </p>
        {finished && (
          <button
            className="cache-next"
            onClick={() => {
              focusNextLaunch.current = true;
              reset((round + 1) % ROUNDS.length);
            }}
          >
            {round === 2 ? "Back to the first challenge" : "Next challenge →"}
          </button>
        )}
        <details className="cache-how">
          <summary>Why does this work?</summary>
          <p>
            Sharing an in-flight fetch lets requests wait for one answer instead
            of repeating the same database read. Once the cache is refilled,
            later arrivals get that answer immediately.
          </p>
          <p>
            A browser model: one key, one coordinator, successful fixed-duration
            fetches, unlimited parallel reads, and instant cache hits. A
            completed refill is available to arrivals at that exact time.
            Playback is slowed for clarity; these are modeled results, not
            production measurements.
          </p>
        </details>
      </div>
    </div>
  );
}
