/**
 * Which back camera to use so that the phone goes to its macro lens by itself when held close.
 *
 * The plain wide camera (the library's default) never does that. The phone's combined cameras do:
 * iOS swaps between their lenses on its own, and falls back to the ultra wide lens (the one that
 * focuses at a few centimetres) when the subject is too near for the wide one.
 *
 * A combined camera starts at the ultra wide view; the usual "1x" view is at twice that. The app's
 * build changes the camera library so that zoom 0 means the usual view on such a camera
 * (`scripts/eas-post-install.cjs`, in builds from 1.2.0 on), so nothing is asked for here.
 * Build 1.1.0 had no such change and used zoom 0.146, which came to between 2.02 and 2.15 times.
 */
export interface Lens { deviceType: string }

/** In order of preference. The dual wide camera is on every phone that has a macro lens. */
const COMBINED = ['AVCaptureDeviceTypeBuiltInDualWideCamera', 'AVCaptureDeviceTypeBuiltInTripleCamera'];

export interface CloseUp { selectedLens?: string; zoom: number }

export function closeUpLens(lenses: Lens[] | undefined): CloseUp {
  const found = COMBINED.find((type) => lenses?.some((l) => l.deviceType === type));
  return found ? { selectedLens: found, zoom: 0 } : { zoom: 0 };
}
