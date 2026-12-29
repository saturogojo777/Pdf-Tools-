import { describe, expect, it } from 'vitest';
import { detectEncryption, protectPdf, unlockPdf, verifyPassword } from '../security';
import { loadPdf } from '../pdfdoc';
import { makeEncryptedPdf, makePdf } from './fixtures';

describe('protect / unlock', () => {
  it('detects encryption without a password', async () => {
    expect(await detectEncryption(await makePdf([{}]))).toBe(false);
    expect(await detectEncryption(await makeEncryptedPdf('pw'))).toBe(true);
  });

  it('verifies passwords accurately', async () => {
    const locked = await makeEncryptedPdf('correct horse');
    expect(await verifyPassword(locked, 'correct horse')).toBe(true);
    expect(await verifyPassword(locked, 'wrong horse')).toBe(false);
  });

  it('protects a plain PDF with AES-256 and the supplied permissions', async () => {
    const plain = await makePdf([{}, {}, {}], 'To protect');
    const output = await protectPdf(plain, {
      userPassword: 'letmein',
      ownerPassword: 'owner-secret',
      permissions: { printing: false, copying: false, modifying: false, annotating: true },
    });

    expect(output.pageCount).toBe(3);
    expect(output.metrics.algorithm).toBe('AES-256');
    expect(await detectEncryption(output.bytes)).toBe(true);

    // Cannot be opened without the password...
    await expect(loadPdf(output.bytes)).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
    await expect(loadPdf(output.bytes, { password: 'letmein2' })).rejects.toMatchObject({
      code: 'WRONG_PASSWORD',
    });
    // ...but opens with either the user or the owner password.
    const withUser = await loadPdf(output.bytes, { password: 'letmein' });
    expect(withUser.getPageCount()).toBe(3);
    const withOwner = await loadPdf(output.bytes, { password: 'owner-secret' });
    expect(withOwner.getPageCount()).toBe(3);
  });

  it('refuses to protect an already encrypted document', async () => {
    const locked = await makeEncryptedPdf('pw');
    await expect(protectPdf(locked, { userPassword: 'new' })).rejects.toMatchObject({
      code: 'PASSWORD_REQUIRED',
    });
  });

  it('refuses an empty password', async () => {
    const plain = await makePdf([{}]);
    await expect(protectPdf(plain, { userPassword: '   ' })).rejects.toMatchObject({
      code: 'PASSWORD_MISMATCH',
    });
  });

  it('unlocks with the right password and produces a readable PDF', async () => {
    const locked = await makeEncryptedPdf('open-sesame', 4);
    const output = await unlockPdf(locked, { password: 'open-sesame' });

    expect(output.pageCount).toBe(4);
    expect(output.metrics.encrypted).toBe(false);
    expect(await detectEncryption(output.bytes)).toBe(false);

    const reloaded = await loadPdf(output.bytes);
    expect(reloaded.getPageCount()).toBe(4);
    // The decrypted file must not require a password any more.
    expect(await verifyPassword(output.bytes, 'anything')).toBe(true);
  });

  it('surfaces a friendly error for the wrong unlock password', async () => {
    const locked = await makeEncryptedPdf('open-sesame');
    await expect(unlockPdf(locked, { password: 'nope' })).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
  });

  it('returns an already-open document untouched instead of failing', async () => {
    // Bug: this used to throw ALREADY_UNENCRYPTED, which reads like an error for a
    // request that is simply a no-op.
    const plain = await makePdf([{}, {}]);
    const result = await unlockPdf(plain, { password: '' });

    expect(result.bytes).toBe(plain);
    expect(result.pageCount).toBe(2);
    expect(result.metrics.alreadyUnlocked).toBe(true);
    expect(result.notes.join(' ')).toMatch(/already unlocked/i);
  });
});
