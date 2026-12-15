"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { AddressAutofill as AddressAutofillComponent } from "@mapbox/search-js-react";

/** Loaded in the browser only: @mapbox/search-js-react reads `document` when the module is evaluated. */
const AddressAutofill = dynamic(
  () => import("@mapbox/search-js-react").then((mod) => ({ default: mod.AddressAutofill })),
  { ssr: false }
);

export function AddressAutofillLazy(props: ComponentProps<typeof AddressAutofillComponent>) {
  return <AddressAutofill {...props} />;
}
