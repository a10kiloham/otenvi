/**
 * Take a photo or pick from the library (several at once when `multiple`). Returns local file URIs;
 * an empty list when the user cancels or declines the camera permission.
 */
import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';
import { toast } from '@/lib/toast';

export async function photosFrom(source: 'camera' | 'library', multiple = false): Promise<string[]> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) { toast('Camera access is off for this app (Settings → Inventory)', { kind: 'error' }); return []; }
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 });
    return r.canceled ? [] : r.assets.map((a) => a.uri).filter(Boolean);
  }
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, allowsMultipleSelection: multiple, selectionLimit: multiple ? 10 : 1 });
  return r.canceled ? [] : r.assets.map((a) => a.uri).filter(Boolean);
}

/** Ask "Take photo / Choose from library", then hand the picked URIs to `onPicked`. */
export function choosePhotos(title: string, onPicked: (uris: string[]) => void, opts: { multiple?: boolean; extra?: Array<{ text: string; onPress: () => void; destructive?: boolean }> } = {}): void {
  const go = (source: 'camera' | 'library') => { void photosFrom(source, !!opts.multiple).then((uris) => { if (uris.length) onPicked(uris); }).catch((e) => toast(String((e as Error).message ?? e), { kind: 'error' })); };
  Alert.alert(title, undefined, [
    { text: 'Take photo', onPress: () => go('camera') },
    { text: opts.multiple ? 'Choose from library (several)' : 'Choose from library', onPress: () => go('library') },
    ...(opts.extra ?? []).map((x) => ({ text: x.text, onPress: x.onPress, style: x.destructive ? ('destructive' as const) : undefined })),
    { text: 'Cancel', style: 'cancel' as const },
  ]);
}
