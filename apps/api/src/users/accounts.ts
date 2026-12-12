import { generateOneTimePassword, hashPassword } from '../auth/crypto';

/** A one-time password and its hash. The plain text goes back to the admin once and is never kept. */
export async function issueOneTimePassword() {
  const oneTimePassword = generateOneTimePassword();
  return { oneTimePassword, passwordHash: await hashPassword(oneTimePassword) };
}
