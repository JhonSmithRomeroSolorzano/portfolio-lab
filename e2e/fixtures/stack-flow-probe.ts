import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { useStackFlow } from "../../src/features/portfolio/useStackFlow";

function Probe() {
  const flow = useStackFlow();
  return createElement(
    "div",
    null,
    createElement("div", {
      id: "drawing",
      ref: flow.target,
      "data-playing": flow.playing,
      "data-step": flow.step,
      "data-tour": flow.tour,
    }),
    createElement(
      "button",
      { id: "explore", onClick: () => flow.setKeyboardFocus(true) },
      "Explore",
    ),
    createElement(
      "button",
      { id: "leave", onClick: () => flow.setKeyboardFocus(false) },
      "Leave",
    ),
  );
}

const root = createRoot(document.getElementById("probe")!);
root.render(createElement(Probe));
document
  .getElementById("unmount")
  ?.addEventListener("click", () => root.unmount());
