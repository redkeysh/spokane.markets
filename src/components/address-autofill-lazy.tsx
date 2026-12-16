"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import type { AddressAutofill as AddressAutofillComponent } from "@mapbox/search-js-react";

/**
 * Renders the children (the street input) on the server and until @mapbox/search-js-react loads in the
 * browser, then wraps them in Mapbox's AddressAutofill, which remounts them; focus and selection move to
 * the remounted input. The module reads `document` when it is evaluated, so it is only imported in the
 * browser. If it fails to load, the plain input stays. The wrapper uses `display: contents`, so it adds
 * no box to the layout.
 */
export function AddressAutofillLazy(props: ComponentProps<typeof AddressAutofillComponent>) {
  const [Autofill, setAutofill] = useState<typeof AddressAutofillComponent | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    import("@mapbox/search-js-react").then(
      (mod) => {
        if (!active) return;
        const focused = document.activeElement;
        const input = focused instanceof HTMLInputElement && box.current?.contains(focused) ? focused : null;
        const selection = input
          ? { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection }
          : null;
        flushSync(() => setAutofill(() => mod.AddressAutofill));
        if (!selection) return;
        const next = box.current?.querySelector("input");
        if (!next) return;
        next.focus();
        if (selection.start !== null && selection.end !== null) {
          next.setSelectionRange(selection.start, selection.end, selection.direction ?? undefined);
        }
      },
      () => {}
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <div ref={box} style={{ display: "contents" }}>
      {Autofill ? <Autofill {...props} /> : props.children}
    </div>
  );
}
