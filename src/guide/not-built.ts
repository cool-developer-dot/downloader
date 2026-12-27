import type { GUIDE_SCREENS } from './placement';

/**
 * Guide features the app does not have (yet). They are left off their screen: a control that does nothing would be
 * worse than none. Taking an id out of this list makes TypeScript ask its screen for the control, and the guide's
 * place and wording are already there.
 */
export const NOT_BUILT = {
  // Reading text out of a picture needs an on-device text recogniser, which is not in the app.
  3: ['xCopyFromImage'],
  38: ['xCopyTextFromImage'],
  // VidoraX never keeps a password: sign-in headers are typed for one address, not saved as accounts.
  11: ['f487'],
  // Taking a photo after a wrong PIN needs the camera in the background, which only a native module can do.
  28: ['f913'],
  // RAR is a closed format: reading it needs its own native library.
  57: ['f838'],
  // Joining two songs without a pause needs the player's own playlist, which expo-video does not offer.
  23: ['f642'],
  // Drawing on every frame of a video is work for the native editor, which has no watermark step.
  24: ['xWatermark'],
  54: ['f683'],
  // A waveform and a moving visualizer need the decoded sound, which the player keeps to itself.
  50: ['f650', 'xVisualizer'],
  // Finding TVs and players on the home network (DLNA) needs a native network module.
  52: ['xDlna'],
  // Watching a folder of the phone needs Android's All files access, which Google Play limits.
  42: ['f944'],
  // The home screen has the downloads widget; music has no widget of its own.
  47: ['f660'],
  // An FTP server is a native network service; files go out through Android's share sheet and the page on the Wi-Fi, which
  // report no speed of their own.
  62: ['f887', 'f889'],
} as const satisfies { [N in keyof typeof GUIDE_SCREENS]?: readonly string[] };

/**
 * The guide names one control twice on the same screen (same name, same action), because two of its lists did. It is
 * drawn once: the entry left out here is the other one's twin.
 */
export const DRAWN_ONCE = {
  // Private Folder is f686 in the same card.
  28: ['f459'],
  // PDF Viewer is f264, under the PDF heading.
  60: ['f867'],
} as const satisfies { [N in keyof typeof GUIDE_SCREENS]?: readonly string[] };
