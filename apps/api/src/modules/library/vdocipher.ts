import type { AppConfig } from '../../config';

export interface VdoPlayback {
  otp: string;
  playbackInfo: string;
  /** True when no API secret is set: the player shows a test-mode screen. */
  testMode: boolean;
}

/**
 * VdoCipher, for DRM-protected recorded lectures. Each play asks VdoCipher for a one-time
 * playback token with the viewer's name and phone burned into the stream as a moving
 * watermark. Without an API secret (development and tests) it hands out a stub token, and
 * production refuses VdoCipher lectures until the secret is set.
 */
export class VdoCipher {
  readonly testMode: boolean;

  constructor(
    private readonly config: Pick<AppConfig, 'vdocipher' | 'isProduction'>,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.testMode = !config.vdocipher.apiSecret;
  }

  get enabled(): boolean {
    return !this.testMode || !this.config.isProduction;
  }

  async playback(
    videoId: string,
    watermark: string,
    ttlSeconds = 4 * 60 * 60,
  ): Promise<VdoPlayback> {
    if (this.testMode) return { otp: `stub_otp_${videoId}`, playbackInfo: 'stub', testMode: true };
    const annotate = JSON.stringify([
      {
        type: 'rtext',
        text: watermark,
        alpha: '0.55',
        color: '0xFFFFFF',
        size: '14',
        interval: '6000',
      },
    ]);
    const res = await this.fetchImpl(
      `https://dev.vdocipher.com/api/videos/${encodeURIComponent(videoId)}/otp`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          authorization: `Apisecret ${this.config.vdocipher.apiSecret}`,
        },
        body: JSON.stringify({ ttl: ttlSeconds, annotate }),
      },
    );
    if (!res.ok) throw new Error(`VdoCipher OTP failed: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { otp: string; playbackInfo: string };
    return { otp: body.otp, playbackInfo: body.playbackInfo, testMode: false };
  }
}
