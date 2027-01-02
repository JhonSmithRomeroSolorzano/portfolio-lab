import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  EAST,
  NORTH,
  SOUTH,
  WEST,
  PUZZLES,
  portNames,
  traceRoute,
} from "../../../domain/playground/route-puzzle";

import { canTurn } from "./route-transitions";
import { useRouteProgress } from "./useRouteProgress";

const rotationsLabel = (count: number) =>
  `${count} ${count === 1 ? "rotation" : "rotations"}`;

export function RoutePuzzle() {
  const instructions = useRef<HTMLDivElement>(null);
  const records = useRef<HTMLElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const save = useRef<HTMLParagraphElement>(null);
  const syncFocus = useRef<{
    button: HTMLButtonElement;
    fallback: HTMLElement;
  } | null>(null);
  const beforeSync = useCallback(() => {
    const button = document.activeElement;
    const fallback =
      button === next.current
        ? save.current
        : instructions.current?.contains(button)
          ? records.current
          : null;
    syncFocus.current =
      button instanceof HTMLButtonElement && fallback
        ? { button, fallback }
        : null;
  }, []);
  const {
    progress,
    status,
    notice,
    hint,
    canUndo,
    select,
    reset,
    turn,
    undo,
    giveHint,
  } = useRouteProgress(beforeSync);
  const level = progress.level;
  const board = progress.boards[level];
  const { tiles, moves } = board;
  const atLimit = !canTurn(board);
  const [focused, setFocused] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const pendingTile = useRef<number | null>(null);
  useLayoutEffect(() => {
    // Focus must expose the updated tile label and selected puzzle.
    const index = pendingTile.current;
    const prior = syncFocus.current;
    pendingTile.current = null;
    syncFocus.current = null;
    if (index !== null) buttons.current[index]?.focus();
    else if (
      prior &&
      (!prior.button.isConnected || prior.button.disabled) &&
      (document.activeElement === document.body ||
        document.activeElement === prior.button)
    ) {
      // A remote move can remove Next or a hint, or disable Undo or Hint.
      prior.fallback.focus({ preventScroll: true });
    }
  }, [progress]);
  const route = traceRoute(tiles);
  return (
    <div className="route-game">
      <div className="route-instructions" ref={instructions}>
        <span className="play-kicker">05 / A LITTLE LOGIC</span>
        <h3 id="route-title">
          Make a <br />
          <em>connection.</em>
        </h3>
        <p>
          One signal. A tangle of paths. Connect the left edge of the top-left
          tile to the right edge of the bottom-right tile.
        </p>
        <p className="play-help" id="route-help">
          Click or press Space to turn a tile. Arrow keys move between tiles. No
          clock. Take your time.
        </p>
        <label className="play-field" htmlFor="route-level">
          Choose a puzzle
          <select
            id="route-level"
            value={level}
            onChange={(e) => select(Number(e.target.value))}
          >
            {PUZZLES.map((p, i) => (
              <option key={p.name} value={i}>
                {p.name}
                {traceRoute(progress.boards[i].tiles).won ? " — connected" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="play-actions">
          <button
            onClick={() => {
              if (undo()) pendingTile.current = focused;
            }}
            disabled={!canUndo}
          >
            Undo turn
          </button>
          <button onClick={() => reset()}>Start again</button>
          <button onClick={giveHint} disabled={route.won}>
            Give me a hint
          </button>
        </div>
        <details className="route-records">
          <summary ref={records}>Your puzzle records</summary>
          <p>
            {
              progress.records.filter(
                (record) =>
                  record.unassisted !== null || record.assisted !== null,
              ).length
            }{" "}
            of {PUZZLES.length} puzzles completed with recorded attempts.
          </p>
          <dl>
            <div>
              <dt>Best unassisted</dt>
              <dd>
                {progress.records[level].unassisted === null
                  ? "Not yet"
                  : rotationsLabel(progress.records[level].unassisted)}
              </dd>
            </div>
            <div>
              <dt>Best with hints</dt>
              <dd>
                {progress.records[level].assisted === null
                  ? "Not yet"
                  : rotationsLabel(progress.records[level].assisted)}
              </dd>
            </div>
          </dl>
          <p>
            {progress.boards[level].rotations === null
              ? "This earlier save has no rotation history. Start again when you want to record a personal best."
              : `This attempt: ${rotationsLabel(progress.boards[level].rotations!)} · ${progress.boards[level].assisted ? "with hints" : "unassisted"}.`}
          </p>
          <p>
            Undo keeps your rotation count. A hint marks the whole attempt as
            assisted. Records stay in this browser and survive Start again.
          </p>
        </details>
        <div className="route-hint">
          <p role="status" aria-atomic="true">
            {hint &&
              `One possible path: turn row ${Math.floor(hint.index / 4) + 1}, column ${(hint.index % 4) + 1} until it connects ${portNames(hint.ports)}.`}
          </p>
          {hint && (
            <button onClick={() => buttons.current[hint.index]?.focus()}>
              Go to hinted tile →
            </button>
          )}
        </div>
      </div>
      <div className="route-console">
        <div className="route-score">
          <span>{PUZZLES[level].name}</span>
          <span>
            {moves} {moves === 1 ? "turn" : "turns"}
          </span>
        </div>
        <div
          className={`route-board ${route.won ? "is-connected" : ""}`}
          role="group"
          aria-label="Connection puzzle"
          aria-describedby="route-help"
        >
          <span className="route-port route-in" aria-hidden="true">
            IN →
          </span>
          {tiles.map((tile, i) => (
            <button
              key={i}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              tabIndex={focused === i ? 0 : -1}
              onFocus={() => setFocused(i)}
              aria-disabled={atLimit || undefined}
              onClick={() => turn(i)}
              onKeyDown={(e) => {
                if (e.altKey || e.ctrlKey || e.metaKey) return;
                const row = Math.floor(i / 4),
                  col = i % 4;
                const next =
                  e.key === "ArrowRight"
                    ? row * 4 + Math.min(col + 1, 3)
                    : e.key === "ArrowLeft"
                      ? row * 4 + Math.max(col - 1, 0)
                      : e.key === "ArrowDown"
                        ? Math.min(row + 1, 3) * 4 + col
                        : e.key === "ArrowUp"
                          ? Math.max(row - 1, 0) * 4 + col
                          : e.key === "Home"
                            ? row * 4
                            : e.key === "End"
                              ? row * 4 + 3
                              : null;
                if (next !== null) {
                  e.preventDefault();
                  buttons.current[next]?.focus();
                }
              }}
              className={`route-tile ${route.cells.includes(i) ? "has-signal" : ""} ${hint?.index === i ? "is-hinted" : ""}`}
              aria-label={`Row ${Math.floor(i / 4) + 1}, column ${(i % 4) + 1}: ${portNames(tile)}${hint?.index === i ? ", hinted tile" : ""}${route.cells.includes(i) ? ", signal connected" : ""}. Rotate clockwise.`}
            >
              <svg viewBox="0 0 64 64" aria-hidden="true">
                {[
                  [NORTH, 32, 0],
                  [EAST, 64, 32],
                  [SOUTH, 32, 64],
                  [WEST, 0, 32],
                ].map(([port, x, y]) =>
                  tile & port ? (
                    <path key={port} d={`M32 32 L${x} ${y}`} />
                  ) : null,
                )}
                <circle cx="32" cy="32" r="5" />
              </svg>
            </button>
          ))}
          <span className="route-port route-out" aria-hidden="true">
            → OUT
          </span>
        </div>
        <p
          className="route-feedback"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {route.won
            ? `Connection made in ${moves} ${moves === 1 ? "turn" : "turns"}. IN and OUT are connected.`
            : `${route.cells.length} of 16 tiles carry the signal. Find a path to OUT.`}
          {atLimit &&
            " Turn limit reached. Choose Start again to reset this board."}
        </p>
        {route.won && (
          <button
            className="route-next"
            ref={next}
            onClick={() => {
              if (select((level + 1) % PUZZLES.length)) pendingTile.current = 0;
            }}
          >
            {level === PUZZLES.length - 1
              ? "Return to first puzzle"
              : "Next puzzle"}{" "}
            →
          </button>
        )}
        <p className="route-save" ref={save} tabIndex={-1} role="status">
          {notice ||
            (status === "saved"
              ? canUndo
                ? "Progress saved in this browser. Undo is available for this visit."
                : "Progress saved in this browser."
              : status === "unavailable"
                ? "Progress is available for this visit only; browser storage is unavailable."
                : status === "invalid"
                  ? "Saved progress could not be read. Your next move will start a fresh save."
                  : "Your first move saves progress in this browser. No account needed.")}
        </p>
        <span className="route-footnote">
          A browser puzzle, made for a small pause.
        </span>
      </div>
    </div>
  );
}
