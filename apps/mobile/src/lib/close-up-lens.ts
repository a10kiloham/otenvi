/**
 * Which back camera to use so that the phone goes to its macro lens by itself when held close.
 *
 * The plain wide camera (the library's default) never does that. The phone's combined cameras do:
 * iOS swaps between their lenses on its own, and falls back to the ultra wide lens (the one that
 * focuses at a few centimetres) when the subject is too near for the wide one.
 *
 * A combined camera starts at the ultra wide view (its zoom factor 1); the usual "1x" view is at
 * factor 2. The library takes zoom as 0..1 and sets the factor to `max ^ zoom`, without telling us
 * `max`. For photos it is 189 on current phones and 123.75 on some; 0.146 gives a factor of 2.02
 * to 2.15, so always on the wide lens and at most a little tighter than "1x".
 */
export interface Lens { deviceType: string }

/** In order of preference. The dual wide camera is on every phone that has a macro lens. */
const COMBINED = ['AVCaptureDeviceTypeBuiltInDualWideCamera', 'AVCaptureDeviceTypeBuiltInTripleCamera'];

export const COMBINED_ZOOM = 0.146;

export interface CloseUp { selectedLens?: string; zoom: number }

export function closeUpLens(lenses: Lens[] | undefined): CloseUp {
  const found = COMBINED.find((type) => lenses?.some((l) => l.deviceType === type));
  return found ? { selectedLens: found, zoom: COMBINED_ZOOM } : { zoom: 0 };
}
