import { createContext, useContext, useMemo } from 'react';

/** True for every screen inside the five tabs: the tab bar already stands on the bottom inset there. */
export const InsideTabs = createContext(false);

type Edge = 'top' | 'bottom' | 'left' | 'right';

/** The safe-area edges a screen asked for, without the bottom one where the tab bar is under it (it left an empty strip). */
export function useScreenEdges(edges: Edge[]): Edge[] {
  const insideTabs = useContext(InsideTabs);
  const key = edges.join();
  return useMemo(() => (key ? (key.split(',') as Edge[]) : []).filter((edge) => !insideTabs || edge !== 'bottom'), [insideTabs, key]);
}
