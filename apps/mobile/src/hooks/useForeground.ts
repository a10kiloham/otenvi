/**
 * Run something each time the app comes back to the front (not on the first start).
 *
 * iOS keeps the app alive in the background for days. Coming back to the front is therefore the
 * moment to catch up with what changed meanwhile: a newer version of the app, a different network.
 */
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

export function useForeground(fn: () => void): void {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    let was = AppState.currentState;
    const sub = AppState.addEventListener('change', (now) => {
      // `inactive` is only the app switcher or a system pop-up passing over: the app has not been away
      if (now === 'active' && was === 'background') latest.current();
      if (now === 'active' || now === 'background') was = now;
    });
    return () => sub.remove();
  }, []);
}
