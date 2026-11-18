import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { KeyboardAvoid } from '@/components/KeyboardAvoid';
import { errorMessage } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { invalidateContainers, useContainer } from '@/api/queries';
import { ContainerForm, containerBody, type ContainerFormValue } from '@/components/ContainerForm';
import { headerAction } from '@/components/HeaderAction';
import { Button, Loading, Screen } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { space } from '@/lib/theme';
import { toast } from '@/lib/toast';

export default function EditContainerScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useContainer(id);
  const [v, setV] = useState<ContainerFormValue | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (c.data && !v) {
      const k = c.data;
      const parent = k.crumbs[k.crumbs.length - 2];
      setV({ name: k.name, kind: k.kind, parent_id: k.parent_id, parent_name: parent?.name ?? null, content_hint: k.content_hint ?? '', zone_code: k.zone_code ?? '', label_size_id: k.label_size_id, description: k.description ?? '' });
    }
  }, [c.data, v]);
  if (!v || !c.data) return <Screen><Loading /></Screen>;
  const save = async () => {
    if (!v.name.trim()) return toast('Name is required', { kind: 'error' });
    setSaving(true);
    try {
      const body = containerBody(v);
      const { parent_id, ...rest } = body;
      await endpoints.updateContainer(id!, rest);
      if (parent_id !== c.data!.parent_id) await endpoints.moveContainer(id!, parent_id);
      invalidateContainers(qc, [id, c.data!.parent_id, parent_id]);
      haptic.success();
      toast('Saved', { kind: 'success' });
      router.back();
    } catch (e) {
      haptic.error();
      toast(errorMessage(e), { kind: 'error' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ ...headerAction({ title: 'Save', loading: saving, onPress: save }) }} />
      <KeyboardAvoid>
        <ScrollView contentContainerStyle={{ paddingVertical: space.lg, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          <ContainerForm value={v} onChange={setV} />
          <Button title="Save changes" variant="primary" icon="checkmark" loading={saving} onPress={save} style={{ marginTop: space.lg }} />
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
