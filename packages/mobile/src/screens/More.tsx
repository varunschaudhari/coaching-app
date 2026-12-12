import Constants from 'expo-constants';
import type { ReactNode } from 'react';
import { Alert, Linking, View } from 'react-native';
import { useFamily } from '../hooks';
import type { AppRole } from '../logic';
import { useNav } from '../nav';
import { useSession, useUser } from '../session';
import { space, useTheme } from '../theme';
import { Avatar, Card, IconTile, ListItem, Row, Screen, Section, T, type IconName } from '../ui';

export interface MoreLink {
  label: string;
  icon: IconName;
  render: () => ReactNode;
  badge?: number;
}

export function MoreScreen({ role, links }: { role: AppRole; links: MoreLink[] }) {
  const user = useUser();
  const { signOut } = useSession();
  const { children } = useFamily();
  const theme = useTheme();
  const nav = useNav();
  const phone = theme.institute.phone;
  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'You will need a new code to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);
  const version = Constants.expoConfig?.version ?? '';

  return (
    <Screen title="More">
      <Card>
        <Row>
          <Avatar name={user.name} size={52} />
          <View style={{ flex: 1 }}>
            <T v="heading">{user.name}</T>
            <T v="small">+91 {user.phone.replace(/^\+?91/, '')}</T>
            <T v="caption">
              {role === 'parent' ? 'Parent' : role === 'teacher' ? 'Teacher' : 'Student'}
            </T>
          </View>
        </Row>
      </Card>

      {role === 'parent' && children.length ? (
        <Section title={children.length === 1 ? 'Your child' : 'Your children'}>
          <Card padded={false}>
            {children.map((c) => (
              <ListItem
                key={c.id}
                left={<Avatar name={c.name} size={36} />}
                title={c.name}
                subtitle={[c.admissionNo, c.classLevel, c.batches.map((b) => b.name).join(', ')]
                  .filter(Boolean)
                  .join(' · ')}
              />
            ))}
          </Card>
        </Section>
      ) : null}

      {links.length ? (
        <Section title="Also here">
          <Card padded={false}>
            {links.map((l) => (
              <ListItem
                key={l.label}
                left={<IconTile name={l.icon} tone="brand" size={36} />}
                title={l.label}
                right={
                  l.badge ? (
                    <T v="small" color={theme.brand[700]} style={{ fontWeight: '700' }}>
                      {l.badge}
                    </T>
                  ) : undefined
                }
                onPress={() => nav.push(l.label, l.render)}
              />
            ))}
          </Card>
        </Section>
      ) : null}

      <Section title={theme.institute.name || theme.appName}>
        <Card padded={false}>
          {phone ? (
            <ListItem
              left={<IconTile name="call-outline" tone="good" size={36} />}
              title="Call the office"
              subtitle={phone}
              onPress={() => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`)}
            />
          ) : null}
          <ListItem
            left={<IconTile name="log-out-outline" tone="bad" size={36} />}
            title="Sign out"
            onPress={confirmSignOut}
          />
        </Card>
      </Section>
      <T v="caption" style={{ textAlign: 'center', marginTop: space.xl }}>
        {theme.appName}
        {version ? ` · version ${version}` : ''}
      </T>
    </Screen>
  );
}
