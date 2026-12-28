/**
 * One switch for every browser our tools open.
 *
 * When Chrome closes, it looks for keys it left in the system's key store and reads every one of them. On a machine
 * with many old keys that takes ten seconds a browser and slows everything else down, measurements included. A tool
 * has no keys to tidy up, so the search stays off. Chrome only honours the last list of this kind, so Playwright's
 * own names are repeated here.
 */
const PLAYWRIGHT = [
  "AvoidUnnecessaryBeforeUnloadCheckSync", "DestroyProfileOnBrowserClose", "HttpsUpgrades",
  "HttpsFirstBalancedModeAutoEnable", "LensOverlay", "MediaRouter", "PaintHolding",
  "SuppressFullscreenFromUnfocusedView", "ThirdPartyStoragePartitioning", "AvoidCorsURLLoaderRestartOnRedirect",
  "TcpPortRandomizationWin", "OptimizationHints", "NetworkTimeServiceQuerying", "AimEnabled", "PreconnectToSearch",
  "msForceBrowserSignIn", "msEdgeUpdateLaunchServicesPreferredVersion",
];
export const QUIET = `--disable-features=${[...PLAYWRIGHT, "UnexportableKeyDeletion"].join(",")}`;
