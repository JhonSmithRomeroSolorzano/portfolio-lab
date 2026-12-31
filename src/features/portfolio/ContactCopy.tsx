import { useLayoutEffect, useRef, useState } from "react";
import { useClientReady } from "../../shared/hooks/useClientReady";
import { verifiedContactDetails } from "./data/profile";

const contactText = verifiedContactDetails
  .filter(({ kind }) => kind === "email" || kind === "phone")
  .map(({ label }) => label)
  .join("\n");

export function ContactCopy() {
  const ready = useClientReady();
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [attempt, setAttempt] = useState<{
    status: "idle" | "copying" | "copied" | "manual";
  }>({ status: "idle" });
  const { status } = attempt;

  // A missing clipboard can fail synchronously, even on consecutive attempts.
  // Select once per denial, never on an unrelated parent render.
  useLayoutEffect(() => {
    if (
      attempt.status === "manual" &&
      document.activeElement === button.current
    ) {
      field.current?.focus();
      field.current?.select();
    }
  }, [attempt]);

  async function copy() {
    if (status === "copying") return;
    setAttempt({ status: "copying" });
    try {
      await navigator.clipboard.writeText(contactText);
      setAttempt({ status: "copied" });
    } catch {
      setAttempt({ status: "manual" });
    }
  }

  return (
    <div className="contact-copy">
      <button
        ref={button}
        disabled={!ready}
        aria-disabled={status === "copying"}
        onClick={copy}
      >
        {status === "copying" ? "Copying…" : "Copy contact details"}
      </button>
      <p role="status">
        {status === "copied"
          ? "Email and phone copied."
          : status === "manual"
            ? "Clipboard unavailable. Copy the email and phone below."
            : !ready
              ? "Use the contact links above, or enable JavaScript to copy both details."
              : ""}
      </p>
      {status === "manual" && (
        <textarea
          aria-label="Contact details to copy"
          readOnly
          rows={2}
          value={contactText}
          spellCheck={false}
          ref={field}
        />
      )}
    </div>
  );
}
