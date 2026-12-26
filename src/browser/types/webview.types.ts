import type {
  ShouldStartLoadRequest,
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
  WebViewNavigation,
  WebViewProgressEvent,
  WebViewRenderProcessGoneEvent,
  WebViewTerminatedEvent,
} from 'react-native-webview/lib/WebViewTypes';

export type {
  ShouldStartLoadRequest,
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
  WebViewNavigation,
  WebViewProgressEvent,
  WebViewRenderProcessGoneEvent,
  WebViewTerminatedEvent,
};

/** Imperative commands the UI chrome may issue to the WebView engine. */
export type LoadUrlOptions = {
  /** The user asked for this page (or it has to come back): loads it even when the tab is already on it. */
  requested?: boolean;
  /** Load it in a new WebView: this one's page process is gone. */
  newWebView?: boolean;
};

export interface BrowserEngineCommands {
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
  stopLoading: () => void;
  loadUrl: (url: string, options?: LoadUrlOptions) => void;
  goHome: () => void;
}
