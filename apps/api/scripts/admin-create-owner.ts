/**
 * Creates the first platform owner of the admin portal. Asks for the email,
 * name and password on standard input (never as arguments, which end up in
 * shell history and process lists) and never prints them back. Refuses when a
 * platform owner already exists: every later admin is invited from the portal.
 *
 *   pnpm --filter @aos/api admin:create-owner
 */
import { createInterface } from 'node:readline';
import { EmailSchema, NewPasswordSchema, PersonNameSchema } from '@aos/shared';
import { loadEnv } from '../src/config/env';
import { createAdminAccounts } from '../src/platform/admin-auth/admin-accounts';
import { createBreachCheck } from '../src/platform/auth/breach-check';
import { createDatabase } from '../src/platform/db/database';
import { AppError } from '../src/platform/errors';

const MUTED_PROMPT = 'Password (not shown): ';

/** Reads one line per question. Hides what is typed for the password on a terminal. */
function createPrompter() {
  const lines: string[] = [];
  const waiting: ((line: string | undefined) => void)[] = [];
  let closed = false;
  let muted = false;
  const output = process.stdout;
  const reader = createInterface({
    input: process.stdin,
    output: process.stdin.isTTY ? output : undefined,
    terminal: process.stdin.isTTY,
  });
  const originalWrite = output.write.bind(output);
  // Hide keystrokes while the password is typed. Prompts are written before muting.
  output.write = (chunk: string | Uint8Array, ...rest: unknown[]) =>
    muted ? true : originalWrite(chunk, ...(rest as []));
  reader.on('line', (line) => {
    const next = waiting.shift();
    if (next) next(line);
    else lines.push(line);
  });
  reader.on('close', () => {
    closed = true;
    for (const next of waiting.splice(0)) next(undefined);
  });
  return {
    async ask(question: string, hidden = false): Promise<string> {
      originalWrite(question);
      muted = hidden && process.stdin.isTTY;
      const answer =
        lines.shift() ??
        (closed
          ? undefined
          : await new Promise<string | undefined>((resolve) => waiting.push(resolve)));
      muted = false;
      if (hidden && process.stdin.isTTY) originalWrite('\n');
      if (answer === undefined) throw new Error('Input ended before every question was answered.');
      return answer;
    },
    close: () => {
      reader.close();
    },
  };
}

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  if (!env.ADMIN_ORIGIN) throw new Error('ADMIN_ORIGIN is not set, so the admin portal is off.');
  const prompter = createPrompter();
  const db = createDatabase(env.DATABASE_URL);
  try {
    const email = EmailSchema.safeParse(await prompter.ask('Email: '));
    const name = PersonNameSchema.safeParse(await prompter.ask('Name: '));
    const password = NewPasswordSchema.safeParse(await prompter.ask(MUTED_PROMPT, true));
    if (!email.success) throw new Error('That is not a valid email address.');
    if (!name.success) throw new Error('A name is required.');
    if (!password.success) throw new Error('The password must be 12 to 128 characters.');

    const accounts = createAdminAccounts({
      adminAuth: db.adminAuth,
      clock: () => new Date(),
      encryptionKey: env.AUTH_ENCRYPTION_KEY,
      checkPasswordBreached: createBreachCheck({
        enabled: env.PASSWORD_BREACH_CHECK === 'on',
        fetch,
        logger: { warn: () => undefined },
      }),
      adminOrigin: env.ADMIN_ORIGIN,
    });
    await accounts.createFirstOwner({
      email: email.data,
      name: name.data,
      password: password.data,
    });
    process.stdout.write(
      [
        '',
        'The platform owner was created.',
        `Next: open ${env.ADMIN_ORIGIN}/sign-in and sign in with the email and password you entered.`,
        'You will be asked to set up an authenticator app before anything else is reachable.',
        '',
      ].join('\n'),
    );
  } finally {
    prompter.close();
    await db.disconnect();
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof AppError || error instanceof Error ? error.message : 'unknown error';
  process.stderr.write(`Could not create the platform owner: ${message}\n`);
  process.exit(1);
});
