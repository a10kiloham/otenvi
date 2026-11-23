/**
 * EAS Build hook (runs on the builder after `pnpm install`).
 *
 * Changes one thing in expo-camera's iOS source: how the `zoom` prop (0..1) becomes a zoom factor.
 * As published, 0 always means factor 1. On a combined back camera (dual wide, triple) factor 1 is
 * the ultra wide lens, and the usual view is at the first switch-over factor (2 on today's phones).
 * With this change 0 means that factor on those cameras, so the app gets the usual view exactly
 * while iOS stays free to go to the macro lens up close (see src/lib/close-up-lens.ts).
 *
 * For the change to be compiled, expo-camera must be built from source and not taken prebuilt:
 * package.json → expo.autolinking.ios.buildFromSource.
 *
 * The build stops if the lines to replace are not found (a new expo-camera version): a build
 * without the change would open that camera on the ultra wide view.
 */
const fs = require('node:fs');
const path = require('node:path');

const dir = path.dirname(require.resolve('expo-camera/package.json', { paths: [path.resolve(__dirname, '..')] }));
const file = path.join(dir, 'ios', 'Current', 'CameraSessionManager.swift');
const src = fs.readFileSync(file, 'utf8');

const OLD = `      let minZoom = 1.0
      device.videoZoomFactor = minZoom * pow(device.activeFormat.videoMaxZoomFactor / minZoom, delegate.zoom)
`;
const NEW = `      // Otenvi: on a combined camera that starts at its ultra wide lens, zoom 0 is the wide lens.
      var minZoom: CGFloat = 1.0
      if device.deviceType == .builtInDualWideCamera || device.deviceType == .builtInTripleCamera,
        let first = device.virtualDeviceSwitchOverVideoZoomFactors.first {
        minZoom = CGFloat(truncating: first)
      }
      let maxZoom = max(device.activeFormat.videoMaxZoomFactor, minZoom)
      device.videoZoomFactor = minZoom * pow(maxZoom / minZoom, delegate.zoom)
`;

if (src.includes(NEW)) {
  console.log(`[eas-post-install] expo-camera zoom change already in ${file}`);
} else if (src.split(OLD).length === 2) {
  fs.writeFileSync(file, src.replace(OLD, NEW));
  console.log(`[eas-post-install] expo-camera zoom change written to ${file}`);
} else {
  console.error(`[eas-post-install] the zoom lines were not found in ${file}; expo-camera has changed. Stopping the build.`);
  process.exit(1);
}
