import type { MyFees, OnlineOrder, Receipt, StudentFee } from '@coaching/types';
import { useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { errorMessage, useApi } from '../api';
import { ChildSwitcher, useForChild, useGet } from '../hooks';
import { formatDate, openInstalments, paymentOutcome, rupees } from '../logic';
import { useNav } from '../nav';
import { space, tones, useTheme } from '../theme';
import {
  Badge,
  Button,
  Card,
  Divider,
  Empty,
  ErrorNote,
  IconTile,
  ListItem,
  Notice,
  Progress,
  Row,
  Screen,
  Section,
  Skeleton,
  T,
} from '../ui';

/** Opens the hosted checkout in the phone's browser and comes back with the outcome. */
function usePay() {
  const api = useApi();
  const qc = useQueryClient();
  const nav = useNav();
  const [busyId, setBusyId] = useState<number | null>(null);
  const pay = async (fee: StudentFee) => {
    setBusyId(fee.id);
    try {
      const returnUrl = Linking.createURL('payment');
      const order = await api.post<OnlineOrder>('/payments/online/order', {
        studentFeeId: fee.id,
        returnUrl,
      });
      if (!order.checkoutUrl) throw new Error('Online payment is not ready yet.');
      const res = await WebBrowser.openAuthSessionAsync(order.checkoutUrl, returnUrl);
      const out =
        res.type === 'success'
          ? paymentOutcome(res.url)
          : { status: 'cancelled' as const, receiptId: null };
      await qc.invalidateQueries({ queryKey: ['/me/fees'] });
      if (out.status === 'paid') {
        Alert.alert(
          'Payment received',
          `${rupees(order.amount)} was paid. Your receipt is ready.`,
          [
            { text: 'OK' },
            ...(out.receiptId
              ? [
                  {
                    text: 'View receipt',
                    onPress: () => nav.push('Receipt', () => <ReceiptScreen id={out.receiptId!} />),
                  },
                ]
              : []),
          ],
        );
      } else if (out.status === 'failed') {
        Alert.alert(
          'Payment not completed',
          'The payment did not go through. If money was taken from your account, it will show here within a few minutes.',
        );
      }
    } catch (e) {
      Alert.alert('Could not start the payment', errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };
  return { pay, busyId };
}

export function FeesScreen() {
  const q = useGet<MyFees>('/me/fees');
  const me = useForChild(q.data?.students);
  const nav = useNav();
  const theme = useTheme();
  const { pay, busyId } = usePay();
  const fees = (me?.fees ?? []).filter((f) => f.status === 'active');

  return (
    <Screen title="Fees" onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <ChildSwitcher />
      {q.isError ? (
        <ErrorNote message="Couldn't load fees." onRetry={() => void q.refetch()} />
      ) : null}
      {q.isPending ? (
        <Skeleton height={160} />
      ) : !me ? (
        <Empty icon="wallet-outline" title="No fees yet" />
      ) : (
        <>
          <Card style={{ backgroundColor: theme.brand[600], borderColor: theme.brand[600] }}>
            <T v="label" color={theme.onBrand} style={{ opacity: 0.8 }}>
              Due now
            </T>
            <T v="display" color={theme.onBrand} style={{ marginTop: 4 }}>
              {rupees(me.dueNow)}
            </T>
            <T v="small" color={theme.onBrand} style={{ opacity: 0.85 }}>
              {me.dueNow
                ? 'Overdue and the next instalment, GST included.'
                : 'Nothing is due right now.'}
            </T>
          </Card>
          {!q.data?.onlineEnabled ? (
            <Notice>Online payment isn't switched on yet. Please pay at the front desk.</Notice>
          ) : null}
          {fees.map((f) => {
            const open = openInstalments(f.instalments);
            const paidPct = f.total ? (f.paid / f.total) * 100 : 100;
            return (
              <Card key={f.id}>
                <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ flex: 1 }}>
                    <T v="heading">{f.title}</T>
                    <T v="caption">
                      {rupees(f.paid)} of {rupees(f.total)} paid · GST {f.gstRatePercent}% included
                    </T>
                  </View>
                  {f.balance ? null : <Badge label="Paid" tone="good" />}
                </Row>
                <View style={{ marginVertical: space.md }}>
                  <Progress value={paidPct} color={tones.good.solid} />
                </View>
                {open.map((i, idx) => (
                  <View key={i.id}>
                    {idx ? <Divider /> : null}
                    <Row style={{ justifyContent: 'space-between' }}>
                      <View>
                        <T v="body" style={{ fontWeight: '600' }}>
                          {i.label}
                        </T>
                        <T v="caption" color={i.overdue ? tones.bad.fg : undefined}>
                          {i.overdue ? 'Overdue since ' : 'Due '}
                          {formatDate(i.dueOn)}
                        </T>
                      </View>
                      <T v="body" style={{ fontWeight: '700' }}>
                        {rupees(i.balance)}
                      </T>
                    </Row>
                  </View>
                ))}
                {f.balance && q.data?.onlineEnabled ? (
                  <Button
                    label="Pay online"
                    icon="card-outline"
                    style={{ marginTop: space.lg }}
                    loading={busyId === f.id}
                    disabled={busyId !== null}
                    onPress={() => void pay(f)}
                  />
                ) : null}
              </Card>
            );
          })}
          <Section title="Receipts">
            <Card padded={false}>
              {me.receipts.length ? (
                me.receipts.map((r) => (
                  <ListItem
                    key={r.id}
                    left={<IconTile name="receipt-outline" tone="good" />}
                    title={rupees(r.total)}
                    subtitle={`${r.receiptNo} · ${formatDate(r.issuedOn)}`}
                    onPress={() => nav.push('Receipt', () => <ReceiptScreen id={r.id} />)}
                  />
                ))
              ) : (
                <Empty icon="receipt-outline" title="No receipts yet" />
              )}
            </Card>
          </Section>
        </>
      )}
    </Screen>
  );
}

export function ReceiptScreen({ id }: { id: number }) {
  const q = useGet<Receipt>(`/receipts/${id}`);
  const r = q.data;
  return (
    <Screen>
      {q.isError ? (
        <ErrorNote message="Couldn't load the receipt." onRetry={() => void q.refetch()} />
      ) : null}
      {!r ? (
        <Skeleton height={300} />
      ) : (
        <Card>
          <T v="label">{r.institute.legalName || r.institute.name}</T>
          {r.institute.gstin ? <T v="caption">GSTIN {r.institute.gstin}</T> : null}
          <Divider />
          <Row style={{ justifyContent: 'space-between' }}>
            <View>
              <T v="caption">Receipt</T>
              <T v="heading">{r.receiptNo}</T>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <T v="caption">Date</T>
              <T v="body">{formatDate(r.issuedOn)}</T>
            </View>
          </Row>
          {r.cancelled ? (
            <View style={{ marginTop: space.md }}>
              <Badge label="Cancelled" tone="bad" />
            </View>
          ) : null}
          <Divider />
          <T v="body" style={{ fontWeight: '600' }}>
            {r.student.name}
          </T>
          <T v="caption">
            {r.student.admissionNo} · {r.feeTitle}
          </T>
          <Divider />
          {r.lines.map((l) => (
            <Row key={l.label} style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <T v="small">{l.label}</T>
              <T v="small">{rupees(l.amount)}</T>
            </Row>
          ))}
          <Row style={{ justifyContent: 'space-between' }}>
            <T v="small">Taxable value</T>
            <T v="small">{rupees(r.taxable)}</T>
          </Row>
          {r.igst ? (
            <Row style={{ justifyContent: 'space-between' }}>
              <T v="small">IGST {r.gstRatePercent}%</T>
              <T v="small">{rupees(r.igst)}</T>
            </Row>
          ) : (
            <>
              <Row style={{ justifyContent: 'space-between' }}>
                <T v="small">CGST {r.gstRatePercent / 2}%</T>
                <T v="small">{rupees(r.cgst)}</T>
              </Row>
              <Row style={{ justifyContent: 'space-between' }}>
                <T v="small">SGST {r.gstRatePercent / 2}%</T>
                <T v="small">{rupees(r.sgst)}</T>
              </Row>
            </>
          )}
          <Divider />
          <Row style={{ justifyContent: 'space-between' }}>
            <T v="heading">Total</T>
            <T v="heading">{rupees(r.total)}</T>
          </Row>
          <T v="caption" style={{ marginTop: 4 }}>
            {r.amountInWords}
          </T>
          <T v="caption" style={{ marginTop: space.md }}>
            Paid by {r.mode === 'online' ? 'online payment' : r.mode.replace('_', ' ')}
            {r.reference ? ` · ${r.reference}` : ''}
          </T>
        </Card>
      )}
    </Screen>
  );
}
