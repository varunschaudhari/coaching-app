import Constants from 'expo-constants';
import type { ReactNode } from 'react';
import { Alert, Linking, View } from 'react-native';
import { LOCALE_LABELS, LOCALES } from '@coaching/i18n';
import { ROLE_LABELS } from '@coaching/types';
import { useFamily } from '../hooks';
import { useI18n } from '../i18n';
import type { AppRole } from '../logic';
import { useNav } from '../nav';
import { useSession, useUser } from '../session';
import { space, useTheme, type TileTone } from '../theme';
import {
  Avatar,
  Card,
  IconTile,
  ListItem,
  Row,
  Screen,
  Section,
  Segmented,
  T,
  type IconName,
} from '../ui';

export interface MoreLink {
  label: string;
  icon: IconName;
  render: () => ReactNode;
  badge?: number;
}

const LINK_TONES: TileTone[] = ['violet', 'green', 'amber', 'sky', 'rose', 'teal', 'orange'];

export function MoreScreen({ role, links }: { role: AppRole; links: MoreLink[] }) {
  const user = useUser();
  const { signOut } = useSession();
  const { children } = useFamily();
  const theme = useTheme();
  const nav = useNav();
  const { t, locale, setLocale } = useI18n();
  const phone = theme.institute.phone;
  const confirmSignOut = () =>
    Alert.alert(t('mobile.signOutTitle'), t('mobile.signOutBody'), [
      { text: t('mobile.cancel'), style: 'cancel' },
      { text: t('mobile.signOut'), style: 'destructive', onPress: () => void signOut() },
    ]);
  const version = Constants.expoConfig?.version ?? '';

  return (
    <Screen title={t('mobile.more')}>
      <Card>
        <Row>
          <Avatar name={user.name} size={52} />
          <View style={{ flex: 1 }}>
            <T v="heading">{user.name}</T>
            <T v="small">+91 {user.phone.replace(/^\+?91/, '')}</T>
            <T v="caption">
              {user.role === role ? t(`mobile.role.${role}`) : ROLE_LABELS[user.role]}
            </T>
          </View>
        </Row>
      </Card>

      {role === 'parent' && children.length ? (
        <Section title={t(children.length === 1 ? 'mobile.yourChild' : 'mobile.yourChildren')}>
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
        <Section title={t('mobile.alsoHere')}>
          <Card padded={false}>
            {links.map((l, i) => (
              <ListItem
                key={l.label}
                left={<IconTile name={l.icon} tone={LINK_TONES[i % LINK_TONES.length]} size={40} />}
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

      <Section title={t('mobile.language')}>
        <Card>
          <Segmented
            value={locale}
            onChange={setLocale}
            options={LOCALES.map((l) => ({ value: l, label: LOCALE_LABELS[l] }))}
          />
          <T v="caption" style={{ marginTop: space.sm }}>
            {t('mobile.languageHint')}
          </T>
        </Card>
      </Section>

      <Section title={theme.institute.name || theme.appName}>
        <Card padded={false}>
          {phone ? (
            <ListItem
              left={<IconTile name="call-outline" tone="green" size={40} />}
              title={t('mobile.callOffice')}
              subtitle={phone}
              onPress={() => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`)}
            />
          ) : null}
          <ListItem
            left={<IconTile name="log-out-outline" tone="rose" size={40} />}
            title={t('mobile.signOut')}
            onPress={confirmSignOut}
          />
        </Card>
      </Section>
      <T v="caption" style={{ textAlign: 'center', marginTop: space.xl }}>
        {theme.appName}
        {version ? ` · ${t('mobile.version', { version })}` : ''}
      </T>
    </Screen>
  );
}
