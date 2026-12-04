import * as React from 'react';

/** Set the tab title while this page is shown (the static HTML per page sets it on first load). */
export function useDocumentTitle(title: string | undefined): void {
  React.useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}
