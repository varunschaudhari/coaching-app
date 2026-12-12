import type { UserPreferences } from '@coaching/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderTemplate, TEMPLATES, type TemplateKey } from '../src/notify/templates';
import { TEMPLATE_TRANSLATIONS } from '../src/notify/translations';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

describe('Message translations', () => {
  it('use the same placeholders as the English templates', () => {
    for (const [locale, dict] of Object.entries(TEMPLATE_TRANSLATIONS)) {
      for (const [key, tr] of Object.entries(dict)) {
        const en = TEMPLATES[key as TemplateKey];
        expect(placeholders(tr.text), `${locale} ${key}`).toEqual(placeholders(en.text));
        expect(placeholders(tr.title), `${locale} ${key} title`).toEqual(placeholders(en.title));
      }
    }
  });

  it('cover every message that goes to families in both languages', () => {
    expect(Object.keys(TEMPLATE_TRANSLATIONS.hi).sort()).toEqual(
      Object.keys(TEMPLATE_TRANSLATIONS.mr).sort(),
    );
    expect(Object.keys(TEMPLATE_TRANSLATIONS.hi)).toContain('fee.reminder');
  });

  it('keeps the WhatsApp template in English and falls back for staff messages', () => {
    const params = { student: 'Kabir', amount: '₹500', receiptNo: 'R-1', institute: 'Apex' };
    const hi = renderTemplate('fee.paid', params, 'hi');
    expect(hi.title).toBe('भुगतान मिला');
    expect(hi.text).toContain('Kabir के लिए ₹500 मिल गए');
    expect(hi.whatsapp).toBe('fee_paid');
    expect(renderTemplate('followup.due', { count: '2' }, 'mr').title).toBe('Follow-ups due');
    expect(renderTemplate('fee.paid', params, 'xx').title).toBe('Payment received');
  });
});

describeDb('Language preference', () => {
  let t: ApiTestContext;
  beforeAll(async () => {
    t = await createApiTestContext();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('saves the app language for each person', async () => {
    expect(await t.ok<UserPreferences>('parent', 'GET', '/me/preferences')).toEqual({
      locale: 'en',
    });
    await t.ok('parent', 'PUT', '/me/preferences', { locale: 'fr' }, 400);
    await t.ok('parent', 'PUT', '/me/preferences', { locale: 'hi' }, 200);
    await t.ok('parent', 'PUT', '/me/preferences', { locale: 'mr' }, 200);
    expect(await t.ok<UserPreferences>('parent', 'GET', '/me/preferences')).toEqual({
      locale: 'mr',
    });
    expect(await t.ok<UserPreferences>('student', 'GET', '/me/preferences')).toEqual({
      locale: 'en',
    });
  });

  it("sends push messages in the person's language and WhatsApp in English", async () => {
    await t.ok(
      'parent',
      'POST',
      '/me/push-tokens',
      { token: 'ExponentPushToken[parent]', platform: 'android' },
      204,
    );
    const pushBefore = t.providers.push.sent.length;
    const waBefore = t.providers.whatsapp.sent.length;
    await t.services.notifier.notify({
      template: 'fee.paid',
      params: { student: 'Kabir Rao', amount: '₹5,000', receiptNo: 'R-0001', institute: 'Apex' },
      userIds: [t.users.parent.id],
    });
    await t.runJobs();
    const push = t.providers.push.sent.slice(pushBefore);
    expect(push).toHaveLength(1);
    expect(push[0]!.message.title).toBe('पेमेंट मिळाले');
    expect(push[0]!.message.body).toContain('Kabir Rao साठी ₹5,000 मिळाले');
    const wa = t.providers.whatsapp.sent.slice(waBefore);
    expect(wa).toHaveLength(1);
    expect(wa[0]!.template).toBe('fee_paid');
    expect(wa[0]!.text).toContain('We received ₹5,000 for Kabir Rao');
  });
});
