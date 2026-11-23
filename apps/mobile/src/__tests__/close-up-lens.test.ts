import { describe, expect, it } from 'vitest';
import { closeUpLens } from '@/lib/close-up-lens';

const lens = (name: string) => ({ deviceType: `AVCaptureDeviceTypeBuiltIn${name}`, localizedName: name });

describe('closeUpLens', () => {
  it('leaves the camera alone until the phone has said what it has', () => {
    expect(closeUpLens(undefined)).toEqual({ zoom: 0 });
    expect(closeUpLens([])).toEqual({ zoom: 0 });
  });

  it('leaves a phone with one back camera alone', () => {
    expect(closeUpLens([lens('WideAngleCamera')])).toEqual({ zoom: 0 });
    expect(closeUpLens([lens('WideAngleCamera'), lens('TelephotoCamera'), lens('DualCamera')])).toEqual({ zoom: 0 });
  });

  it('takes the combined wide and ultra wide camera, at the usual view', () => {
    const got = closeUpLens([lens('WideAngleCamera'), lens('UltraWideCamera'), lens('DualWideCamera'), lens('TripleCamera')]);
    expect(got).toEqual({ selectedLens: 'AVCaptureDeviceTypeBuiltInDualWideCamera', zoom: 0 });
  });

  it('takes the triple camera when that is the only combined one', () => {
    expect(closeUpLens([lens('WideAngleCamera'), lens('TripleCamera')]).selectedLens).toBe('AVCaptureDeviceTypeBuiltInTripleCamera');
  });
});
