"use client";

import { useEffect, useState } from "react";
import { inputClass } from "@/components/Field";

/** Starts from the stored zone and switches to the browser's zone for new filters that still say UTC. */
export function TimezoneInput({ defaultValue }: { defaultValue: string }) {
  const [value, setValue] = useState(defaultValue);
  useEffect(() => {
    if (defaultValue === "UTC") {
      const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (browser) setValue(browser);
    }
  }, [defaultValue]);
  return (
    <input
      id="timezone"
      name="timezone"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      autoComplete="off"
      className={inputClass}
    />
  );
}
