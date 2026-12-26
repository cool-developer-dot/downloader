/** B6 #44 from a tab's options: asks the browser's toolbar (it owns the sheet) to list the tab's earlier pages. */
type Listener = () => void;

const listeners = new Set<Listener>();

export const backHistoryRequests = {
  open(): void {
    for (const listener of [...listeners]) listener();
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
