import { LIVE_PROVIDER_LABELS, type ClassSession, type LiveJoin } from '@coaching/types';
import { Alert, Linking, View } from 'react-native';
import { useApi } from '../api';
import { useFamily, useWrite } from '../hooks';
import { formatTime, liveJoinState, nowHhmm, todayIst } from '../logic';
import { useUser } from '../session';
import { space } from '../theme';
import { Button, Row, T } from '../ui';

/** Opens the meeting app, after showing the passcode if there is one. */
async function openMeeting(join: LiveJoin) {
  const go = () =>
    Linking.openURL(join.url).catch(() =>
      Alert.alert(
        "Couldn't open the class",
        `Install ${LIVE_PROVIDER_LABELS[join.provider]} or open this link in a browser:\n\n${join.url}`,
      ),
    );
  if (!join.passcode) return go();
  Alert.alert('Passcode', `The meeting app may ask for a passcode. It is ${join.passcode}.`, [
    { text: 'Join class', onPress: () => void go() },
  ]);
}

/**
 * The Join button for an online class. Students and parents join from about 15
 * minutes before the start (the server has the real window); teachers start it any time.
 * Each join is logged, which is how attendance can fill itself in.
 */
export function LiveJoinButton({
  session,
  compact = false,
}: {
  session: Pick<
    ClassSession,
    'id' | 'date' | 'startTime' | 'endTime' | 'status' | 'live' | 'subjectName'
  >;
  compact?: boolean;
}) {
  const api = useApi();
  const user = useUser();
  const { childId } = useFamily();
  const teacher = user.role !== 'student' && user.role !== 'parent';
  const join = useWrite(
    () =>
      api.post<LiveJoin>(
        `/sessions/${session.id}/live/join`,
        user.role === 'parent' && childId ? { studentId: childId } : {},
      ),
    { onDone: (j) => void openMeeting(j) },
  );
  if (!session.live) return null;
  const { state, opensAt } = liveJoinState(session, todayIst(), nowHhmm());
  if (state === 'over' || state === 'later') return null;
  const provider = LIVE_PROVIDER_LABELS[session.live.provider];

  return (
    <View style={{ marginTop: compact ? space.sm : space.md, gap: 4 }}>
      <Button
        label={teacher ? `Start on ${provider}` : `Join on ${provider}`}
        icon="videocam-outline"
        size={compact ? 'md' : 'lg'}
        variant={state === 'open' ? 'primary' : 'secondary'}
        loading={join.isPending}
        onPress={() => join.mutate(undefined)}
      />
      {!teacher && state === 'soon' ? (
        <Row style={{ justifyContent: 'center' }}>
          <T v="caption">
            You can join from about {formatTime(opensAt)}. The class starts at{' '}
            {formatTime(session.startTime)}.
          </T>
        </Row>
      ) : null}
    </View>
  );
}
