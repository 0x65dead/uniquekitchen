import type { EmailBrand, RenderedEmail } from './email';
import { escapeHtml } from './email';

export type AuthEmailKind = 'verification'|'reset';
export interface AuthEmailPayload { url:string; name:string; }
export function isAuthEmailTemplate(value:string): value is `auth.${AuthEmailKind}` { return value==='auth.verification'||value==='auth.reset'; }
export function renderAuthEmail(template:`auth.${AuthEmailKind}`, payload:unknown, brand:EmailBrand):RenderedEmail {
  const p=payload as Partial<AuthEmailPayload>; const url=typeof p.url==='string'?p.url:''; const name=typeof p.name==='string'?p.name:brand.name;
  const verification=template==='auth.verification';
  const subject=verification?`Verify your ${brand.name} email`:`Reset your ${brand.name} password`;
  const heading=verification?'Verify your email':'Reset your password';
  const body=verification?'Confirm your email address to finish setting up your account.':'Use the secure link below to choose a new password. This link expires after 60 minutes.';
  const action=verification?'Verify email':'Reset password';
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head><body style="margin:0;background:#faf7f2;font-family:Arial,sans-serif;color:#171310"><div style="max-width:600px;margin:30px auto;background:#fff;border:1px solid #e5ddd1;border-radius:10px;padding:28px"><div style="font-weight:700;color:#16362c">${escapeHtml(name)}</div><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(body)}</p><p><a href="${escapeHtml(url)}" style="display:inline-block;background:#16362c;color:#fff;padding:13px 22px;border-radius:6px;text-decoration:none">${escapeHtml(action)}</a></p><p style="color:#6b615a;font-size:13px">If you did not request this, you can ignore this email.</p></div></body></html>`;
  const text=`${heading}\n\n${body}\n\n${action}: ${url}\n\nIf you did not request this, you can ignore this email.`;
  return {subject,html,text};
}
