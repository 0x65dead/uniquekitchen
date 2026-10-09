import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';

import { middleware } from '@/middleware';

describe('Content Security Policy for direct media upload', () => {
  it('allows the exact Pinata upload host without allowing arbitrary HTTPS connections', () => {
    const response = middleware(new NextRequest('https://shop.test/admin/catalogue'));
    const policy = response.headers.get('content-security-policy');
    expect(policy).toBeTruthy();

    const connect = policy
      ?.split(';')
      .map((directive) => directive.trim())
      .find((directive) => directive.startsWith('connect-src '));

    expect(connect).toContain("connect-src 'self' https://uploads.pinata.cloud");
    expect(connect).not.toContain('https: ');
    expect(connect).not.toContain('*');
  });
});
