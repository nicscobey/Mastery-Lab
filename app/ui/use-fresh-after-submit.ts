"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

/**
 * With Cache Components, Next.js keeps visited pages mounted but hidden
 * (React <Activity>), so a form keeps its typed values and action state when
 * the user navigates away and back. That's wrong for forms that submit and
 * move on (create, sign in, join): returning should show a blank form, and a
 * password shouldn't linger in a hidden page.
 *
 * Usage: render the form with `key={generation}` and call `markSubmitted`
 * from its onSubmit. When the page is hidden after a submission, the key
 * changes and React remounts the form fresh.
 * See node_modules/next/dist/docs/01-app/02-guides/preserving-ui-state.md.
 */
export function useFreshAfterSubmit() {
  const [generation, setGeneration] = useState(0);
  const submitted = useRef(false);

  useLayoutEffect(() => {
    // The cleanup runs when Activity hides the page (and on unmount).
    return () => {
      if (submitted.current) {
        submitted.current = false;
        setGeneration((g) => g + 1);
      }
    };
  }, []);

  const markSubmitted = useCallback(() => {
    submitted.current = true;
  }, []);
  return { generation, markSubmitted };
}
