import type { FileRef } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useState } from 'react';
import { Alert, Image, Pressable, View } from 'react-native';
import { errorMessage, openFile, tokenStore, uploadFile, useApi } from '../api';
import { ink, radius, space, tones, useTheme } from '../theme';
import { Button, Icon, T } from '../ui';
import { FileList } from './Files';

/** The session token, for media the phone loads itself (pictures, voice notes). */
function useAuthHeaders() {
  const token = useQuery({
    queryKey: ['session-token'],
    queryFn: tokenStore.get,
    staleTime: 60_000,
  });
  return token.data ? { authorization: `Bearer ${token.data}` } : null;
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** A photo from the API, shown inline; a tap opens it full size in the phone's viewer. */
export function RemoteImage({ file, width = 220 }: { file: FileRef; width?: number }) {
  const api = useApi();
  const headers = useAuthHeaders();
  if (!headers)
    return (
      <View
        style={{ width, height: width * 0.75, backgroundColor: ink[100], borderRadius: radius.md }}
      />
    );
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={`Open ${file.name}`}
      onPress={() =>
        void openFile(api, file).catch((e: unknown) =>
          Alert.alert('Could not open the photo', errorMessage(e)),
        )
      }
    >
      <Image
        source={{ uri: api.url(`/files/${file.id}`), headers }}
        style={{
          width,
          height: width * 0.75,
          borderRadius: radius.md,
          backgroundColor: ink[100],
        }}
        resizeMode="cover"
      />
    </Pressable>
  );
}

/** Plays a voice note from the API, with a play button and how far along it is. */
export function VoicePlayer({ file, light = false }: { file: FileRef; light?: boolean }) {
  const api = useApi();
  const headers = useAuthHeaders();
  const theme = useTheme();
  const player = useAudioPlayer(headers ? { uri: api.url(`/files/${file.id}`), headers } : null);
  const status = useAudioPlayerStatus(player);
  const fg = light ? '#fff' : theme.brand[700];
  const track = light ? 'rgba(255,255,255,0.35)' : ink[200];
  const percent = status.duration ? Math.min(1, status.currentTime / status.duration) : 0;
  const toggle = () => {
    if (status.playing) return player.pause();
    if (status.didJustFinish || (status.duration && status.currentTime >= status.duration - 0.2)) {
      void player.seekTo(0);
    }
    player.play();
  };
  return (
    <Pressable
      onPress={toggle}
      disabled={!headers}
      accessibilityRole="button"
      accessibilityLabel={status.playing ? 'Pause voice note' : 'Play voice note'}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minWidth: 180 }}
    >
      <Icon name={status.playing ? 'pause-circle' : 'play-circle'} size={34} color={fg} />
      <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: track }}>
        <View
          style={{ width: `${percent * 100}%`, height: 4, borderRadius: 2, backgroundColor: fg }}
        />
      </View>
      <T v="caption" color={light ? '#fff' : ink[600]}>
        {clock(status.playing || status.currentTime ? status.currentTime : status.duration)}
      </T>
    </Pressable>
  );
}

/** Photos inline, voice notes as players, anything else as a file row. */
export function Attachments({ files, light = false }: { files: FileRef[]; light?: boolean }) {
  const pictures = files.filter((f) => f.mime.startsWith('image/') && f.mime !== 'image/heic');
  const voice = files.filter((f) => f.mime.startsWith('audio/'));
  const other = files.filter((f) => !pictures.includes(f) && !voice.includes(f));
  if (!files.length) return null;
  return (
    <View style={{ gap: space.sm }}>
      {pictures.map((f) => (
        <RemoteImage key={f.id} file={f} />
      ))}
      {voice.map((f) => (
        <VoicePlayer key={f.id} file={f} light={light} />
      ))}
      <FileList files={other} />
    </View>
  );
}

/** Hold-free voice notes: tap to record, tap to stop, and the note uploads. Two minutes at most. */
export function VoiceRecorder({
  onAdded,
  disabled,
}: {
  onAdded: (file: FileRef) => void;
  disabled?: boolean;
}) {
  const api = useApi();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [busy, setBusy] = useState(false);
  const recording = state.isRecording;

  const start = async () => {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Microphone is off',
          'Allow the microphone in your phone’s settings to record a voice note.',
        );
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record({ forDuration: 120 });
    } catch (e) {
      Alert.alert('Could not start recording', errorMessage(e));
    }
  };

  const stop = async () => {
    setBusy(true);
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
      const uri = recorder.uri;
      if (!uri) throw new Error('The recording was empty.');
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      onAdded(
        await uploadFile(api, {
          uri,
          name: `voice-note-${stamp}.m4a`,
          mime: 'audio/mp4',
          size: null,
        }),
      );
    } catch (e) {
      Alert.alert('Could not save the voice note', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (recording) {
    return (
      <Pressable
        onPress={() => void stop()}
        accessibilityRole="button"
        accessibilityLabel="Stop recording"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          paddingHorizontal: space.md,
          paddingVertical: 10,
          borderRadius: radius.md,
          backgroundColor: tones.bad.bg,
        }}
      >
        <View
          style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: tones.bad.solid }}
        />
        <T v="small" color={tones.bad.fg} style={{ fontWeight: '600', flex: 1 }}>
          Recording {clock(state.durationMillis / 1000)}
        </T>
        <Icon name="stop-circle" size={26} color={tones.bad.solid} />
      </Pressable>
    );
  }
  return (
    <Button
      label={busy ? 'Saving…' : 'Voice note'}
      icon="mic-outline"
      variant="secondary"
      loading={busy}
      disabled={disabled || busy}
      onPress={() => void start()}
    />
  );
}
