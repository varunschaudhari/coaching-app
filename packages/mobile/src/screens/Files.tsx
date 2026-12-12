import type { FileRef } from '@coaching/types';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActionSheetIOS, Alert, Platform, Pressable, View } from 'react-native';
import { errorMessage, openFile, uploadFile, useApi, type PickedFile } from '../api';
import { ink, radius, space } from '../theme';
import { Button, Icon, Row, T, type IconName } from '../ui';

function iconName(mime: string): IconName {
  if (mime.startsWith('image/')) return 'image-outline';
  if (mime === 'application/pdf') return 'document-text-outline';
  if (mime.includes('sheet') || mime.includes('excel')) return 'grid-outline';
  return 'document-outline';
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Attachments that open in the phone's viewer when tapped; a cross removes one when onRemove is given. */
export function FileList({
  files,
  onRemove,
}: {
  files: FileRef[];
  onRemove?: (id: number) => void;
}) {
  const api = useApi();
  const [opening, setOpening] = useState<number | null>(null);
  if (!files.length) return null;
  const open = async (f: FileRef) => {
    setOpening(f.id);
    try {
      await openFile(api, f);
    } catch (e) {
      Alert.alert('Could not open the file', errorMessage(e));
    } finally {
      setOpening(null);
    }
  };
  return (
    <View style={{ gap: space.sm }}>
      {files.map((f) => (
        <Pressable
          key={f.id}
          onPress={() => void open(f)}
          accessibilityRole="button"
          accessibilityLabel={`Open ${f.name}`}
          style={({ pressed }) => [
            {
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.md,
              padding: space.md,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: ink[200],
              backgroundColor: pressed ? ink[50] : '#fff',
            },
          ]}
        >
          <Icon name={iconName(f.mime)} size={22} color={ink[500]} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <T v="small" numberOfLines={1} style={{ fontWeight: '600', color: ink[800] }}>
              {f.name}
            </T>
            <T v="caption">{opening === f.id ? 'Opening…' : size(f.size)}</T>
          </View>
          {onRemove ? (
            <Pressable
              onPress={() => onRemove(f.id)}
              hitSlop={10}
              accessibilityLabel={`Remove ${f.name}`}
            >
              <Icon name="close-circle" size={20} color={ink[400]} />
            </Pressable>
          ) : (
            <Icon name="open-outline" size={18} color={ink[400]} />
          )}
        </Pressable>
      ))}
    </View>
  );
}

async function pickPhoto(camera: boolean): Promise<PickedFile[]> {
  const perm = camera
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert(
      camera ? 'Camera not allowed' : 'Photos not allowed',
      'You can allow it in your phone settings.',
    );
    return [];
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };
  const res = camera
    ? await ImagePicker.launchCameraAsync(opts)
    : await ImagePicker.launchImageLibraryAsync({
        ...opts,
        allowsMultipleSelection: true,
        selectionLimit: 5,
      });
  if (res.canceled) return [];
  return res.assets.map((a, i) => ({
    uri: a.uri,
    name: a.fileName ?? `photo-${Date.now()}-${i}.jpg`,
    mime: a.mimeType ?? 'image/jpeg',
    size: a.fileSize ?? null,
  }));
}

async function pickDocument(): Promise<PickedFile[]> {
  const res = await DocumentPicker.getDocumentAsync({
    multiple: true,
    copyToCacheDirectory: true,
    type: [
      'application/pdf',
      'image/*',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.*',
    ],
  });
  if (res.canceled) return [];
  return res.assets.map((a) => ({
    uri: a.uri,
    name: a.name,
    mime: a.mimeType ?? 'application/octet-stream',
    size: a.size ?? null,
  }));
}

/** "Add a photo or file": asks where from, uploads and hands back the stored files. */
export function AttachButton({
  onAdded,
  disabled,
}: {
  onAdded: (files: FileRef[]) => void;
  disabled?: boolean;
}) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const upload = async (pick: () => Promise<PickedFile[]>) => {
    try {
      const picked = await pick();
      if (!picked.length) return;
      setBusy(true);
      const out: FileRef[] = [];
      for (const p of picked) out.push(await uploadFile(api, p));
      onAdded(out);
    } catch (e) {
      Alert.alert('Could not attach the file', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const choose = () => {
    const options = ['Take a photo', 'Choose photos', 'Choose a file'];
    const run = (i: number) => {
      if (i === 0) void upload(() => pickPhoto(true));
      if (i === 1) void upload(() => pickPhoto(false));
      if (i === 2) void upload(pickDocument);
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: [...options, 'Cancel'], cancelButtonIndex: 3 },
        run,
      );
    } else {
      Alert.alert('Attach', undefined, [
        ...options.map((label, i) => ({ text: label, onPress: () => run(i) })),
        { text: 'Cancel', style: 'cancel' as const },
      ]);
    }
  };
  return (
    <Row>
      <Button
        label={busy ? 'Uploading…' : 'Add a photo or file'}
        icon="attach"
        variant="secondary"
        size="md"
        loading={busy}
        disabled={disabled || busy}
        onPress={choose}
      />
    </Row>
  );
}
