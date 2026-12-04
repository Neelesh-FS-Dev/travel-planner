export interface Mail { to: string; subject: string; text: string }

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Captures mail in memory. Tests use this to read magic-link tokens. */
export class MemoryMailer implements Mailer {
  sent: Mail[] = [];
  async send(mail: Mail) {
    this.sent.push(mail);
  }
}

/**
 * Development mailer: prints the message to stdout. Never used in production, where a real transactional
 * provider must be configured; the API refuses to start without one (see server.ts).
 */
export class ConsoleMailer implements Mailer {
  async send(mail: Mail) {
    process.stdout.write(`[dev-mail] to=${mail.to} subject=${mail.subject}\n${mail.text}\n`);
  }
}

/**
 * Production mailer: POSTs each message as JSON to a transactional-email relay (any provider with a webhook API).
 * The relay URL and bearer token come from the environment. Tokens are never logged.
 */
export class WebhookMailer implements Mailer {
  constructor(private readonly url: string, private readonly token: string, private readonly fetchFn: typeof fetch = fetch) {}
  async send(mail: Mail) {
    const res = await this.fetchFn(this.url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.token}` },
      body: JSON.stringify(mail),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`mail relay responded ${res.status}`);
  }
}
