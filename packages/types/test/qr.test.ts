import { describe, expect, it } from 'vitest';
import { attendanceSettingsSchema, parseQrText, qrPayload } from '../src';

describe('QR attendance codes', () => {
  it('reads a scanned code and a typed one', () => {
    expect(parseQrText(qrPayload(42, '012345'))).toEqual({ sessionId: 42, code: '012345' });
    expect(parseQrText(' 012 345 ')).toEqual({ sessionId: null, code: '012345' });
  });

  it('refuses anything else', () => {
    expect(parseQrText('hello')).toBeNull();
    expect(parseQrText('12345')).toBeNull();
    expect(parseQrText('CATT1:42:12345')).toBeNull();
    expect(parseQrText('CATT2:42:123456')).toBeNull();
    expect(parseQrText('https://example.com/CATT1:42:123456')).toBeNull();
  });

  it('defaults the QR settings', () => {
    const s = attendanceSettingsSchema.parse({});
    expect(s.qrLateAfterMinutes).toBe(10);
    expect(s.qrMarkRestAbsent).toBe(true);
  });
});
