import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { errorMessage } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { invalidateContainers, useContainer } from '@/api/queries';
import { ContainerForm, containerBody, type ContainerFormValue } from '@/components/ContainerForm';
import { Button, Screen } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { space } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { usePlace } from '@/store/place';

export default function NewContainerScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { parent } = useLocalSearchParams<{ parent?: string }>();
  const place = usePlace((s) => s.place);
  const parentId = parent ?? place?.id ?? null;
  const parentQ = useContainer(parentId ?? undefined);
  const [v, setV] = useState<ContainerFormValue>({ name: '', kind: 'box', parent_id: parentId, parent_name: parent ? null : place?.name ?? null, content_hint: '', zone_code: '', label_size_id: null, description: '' });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (parentQ.data && v.parent_id === parentQ.data.id && !v.parent_name) setV((x) => ({ ...x, parent_name: parentQ.data!.name }));
  }, [parentQ.data, v.parent_id, v.parent_name]);
  const save = async () => {
    if (!v.name.trim()) return toast('Name is required', { kind: 'error' });
    setSaving(true);
    try {
      const c = await endpoints.createContainer(containerBody(v));
      invalidateContainers(qc, [v.parent_id]);
      haptic.success();
      toast(`Created ${c.name}`, { kind: 'success' });
      router.replace({ pathname: '/container/[id]', params: { id: c.id } });
    } catch (e) {
      haptic.error();
      toast(errorMessage(e), { kind: 'error' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ headerRight: () => <Button title="Create" small variant="primary" loading={saving} onPress={save} /> }} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingVertical: space.lg, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          <ContainerForm value={v} onChange={setV} />
          <Button title="Create container" variant="primary" icon="checkmark" loading={saving} onPress={save} style={{ marginTop: space.lg }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
