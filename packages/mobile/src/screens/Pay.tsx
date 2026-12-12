import {
  PAY_TYPE_LABELS,
  istDate,
  monthLabel,
  type LectureCounts,
  type Payslip,
  type PayslipDetail,
} from '@coaching/types';
import { View } from 'react-native';
import { useGet } from '../hooks';
import { formatDate, rupees } from '../logic';
import { useNav } from '../nav';
import { space, useTheme } from '../theme';
import {
  Badge,
  Card,
  Divider,
  Empty,
  ErrorNote,
  IconTile,
  ListItem,
  Notice,
  Row,
  Screen,
  Section,
  Skeleton,
  Stat,
  T,
} from '../ui';

const hours = (minutes: number) => `${(minutes / 60).toFixed(1)} h`;

/** A teacher's own pay: classes counted so far this month, and approved payslips. */
export function TeacherPayScreen() {
  const nav = useNav();
  const month = istDate(new Date()).slice(0, 7);
  const now = useGet<LectureCounts>(`/me/classes-held?month=${month}`);
  const slips = useGet<{ items: Payslip[] }>('/me/payslips');
  const c = now.data;
  return (
    <Screen
      onRefresh={() => {
        void now.refetch();
        void slips.refetch();
      }}
    >
      <Section title={`${monthLabel(month)} so far`}>
        <Card>
          {!c ? (
            <Skeleton height={60} />
          ) : (
            <>
              <Row>
                <Stat label="At the centre" value={`${c.offline}`} />
                <Stat label="Online" value={`${c.online}`} />
                <Stat label="Hours" value={hours(c.offlineMinutes + c.onlineMinutes)} />
              </Row>
              {c.unmarked ? (
                <View style={{ marginTop: space.md }}>
                  <Notice tone="warn" icon="alert-circle">
                    {`${c.unmarked} ${c.unmarked === 1 ? 'class is' : 'classes are'} not marked yet. Mark attendance so ${c.unmarked === 1 ? 'it counts' : 'they count'} for your pay.`}
                  </Notice>
                </View>
              ) : null}
            </>
          )}
        </Card>
      </Section>

      <Section title="Payslips">
        {slips.isError ? (
          <ErrorNote message="Couldn't load your payslips." onRetry={() => void slips.refetch()} />
        ) : !slips.data ? (
          <Skeleton />
        ) : slips.data.items.length ? (
          <Card padded={false}>
            {slips.data.items.map((p) => (
              <ListItem
                key={p.id}
                left={
                  <IconTile name="wallet-outline" tone={p.status === 'paid' ? 'good' : 'info'} />
                }
                title={monthLabel(p.month)}
                subtitle={`${rupees(p.net)} · ${p.status === 'paid' && p.paidOn ? `paid ${formatDate(p.paidOn)}` : 'approved'}`}
                onPress={() => nav.push(monthLabel(p.month), () => <PayslipScreen id={p.id} />)}
              />
            ))}
          </Card>
        ) : (
          <Empty
            icon="wallet-outline"
            title="No payslips yet"
            body="Your payslip shows here once the month is approved."
          />
        )}
      </Section>
    </Screen>
  );
}

export function PayslipScreen({ id }: { id: number }) {
  const theme = useTheme();
  const q = useGet<PayslipDetail>(`/payslips/${id}`);
  const p = q.data;
  const line = (label: string, value: string, strong = false) => (
    <Row key={label} style={{ justifyContent: 'space-between', marginBottom: 6 }}>
      <T v={strong ? 'body' : 'small'} style={strong ? { fontWeight: '700' } : undefined}>
        {label}
      </T>
      <T v={strong ? 'body' : 'small'} style={strong ? { fontWeight: '700' } : undefined}>
        {value}
      </T>
    </Row>
  );
  return (
    <Screen>
      {q.isError ? (
        <ErrorNote message="Couldn't load the payslip." onRetry={() => void q.refetch()} />
      ) : null}
      {!p ? (
        <Skeleton height={320} />
      ) : (
        <>
          <Card style={{ backgroundColor: theme.brand[700] }}>
            <T v="caption" color="#ffffffcc">
              Net pay, {monthLabel(p.month)}
            </T>
            <T v="title" color="#ffffff" style={{ marginTop: 4 }}>
              {rupees(p.net)}
            </T>
            <View style={{ marginTop: space.sm, flexDirection: 'row' }}>
              <Badge
                label={p.status === 'paid' ? 'Paid' : 'Approved'}
                tone={p.status === 'paid' ? 'good' : 'info'}
              />
            </View>
          </Card>
          <Section title="Breakdown">
            <Card>
              <T v="caption">{PAY_TYPE_LABELS[p.payType]}</T>
              <Divider />
              {p.lines
                .filter((l) => l.kind !== 'deduction')
                .map((l) =>
                  line(
                    l.quantity !== null && l.rate !== null
                      ? `${l.label} (${l.quantity} × ${rupees(l.rate)})`
                      : l.label,
                    rupees(l.amount),
                  ),
                )}
              {line('Gross', rupees(p.gross), true)}
              <Divider />
              {p.lines
                .filter((l) => l.kind === 'deduction')
                .map((l) => line(l.label, `− ${rupees(l.amount)}`))}
              {line(`TDS ${p.rule.tdsPercent}%`, `− ${rupees(p.tds)}`)}
              {p.advances ? line('Advance taken back', `− ${rupees(p.advances)}`) : null}
              <Divider />
              {line('Net pay', rupees(p.net), true)}
              {p.advanceOutstanding ? (
                <T v="caption" style={{ marginTop: space.sm }}>
                  {`${rupees(p.advanceOutstanding)} of advances still to be taken back.`}
                </T>
              ) : null}
              {p.paidOn ? (
                <T v="caption" style={{ marginTop: space.sm }}>
                  {`Paid ${formatDate(p.paidOn)}${p.reference ? ` · Ref ${p.reference}` : ''}`}
                </T>
              ) : null}
            </Card>
          </Section>
          <Section title="Classes counted">
            <Card>
              <Row>
                <Stat
                  label="At the centre"
                  value={`${p.lectures.offline} · ${hours(p.lectures.offlineMinutes)}`}
                />
                <Stat
                  label="Online"
                  value={`${p.lectures.online} · ${hours(p.lectures.onlineMinutes)}`}
                />
              </Row>
              {p.lectures.substitute || p.lectures.cancelled || p.lectures.unmarked ? (
                <T v="caption" style={{ marginTop: space.md }}>
                  {[
                    p.lectures.substitute ? `${p.lectures.substitute} covering for others` : '',
                    p.lectures.cancelled ? `${p.lectures.cancelled} cancelled` : '',
                    p.lectures.unmarked ? `${p.lectures.unmarked} not marked, so not paid` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </T>
              ) : null}
            </Card>
          </Section>
        </>
      )}
    </Screen>
  );
}
