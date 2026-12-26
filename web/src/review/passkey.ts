// The team's access keys in the browser (passkeys, WebAuthn): what the API's options say (JSON,
// bytes as base64url) made into what navigator.credentials wants, and its answer back. The
// conversions are written here: PublicKeyCredential.parseRequestOptionsFromJSON() and toJSON()
// are missing from browsers still in use. The API decides everything (lacarte.api.team_keys): this
// module only asks the device.

/** What the API sends (webauthn.generate_*_options, as JSON). */
export type KeyOptions = {
  challenge: string;
  user?: { id: string; name: string; displayName: string };
  allowCredentials?: { id: string; type: "public-key" }[];
  excludeCredentials?: { id: string; type: "public-key" }[];
  [other: string]: unknown;
};

/** Why the device gave no answer: cancelled, too late or no gesture (`silent`, the browser does
 * not say which), the key there already (`known`), or anything else. */
export class KeyError extends Error {
  readonly why: "silent" | "known" | "other";
  constructor(why: KeyError["why"]) {
    super(why);
    this.why = why;
  }
}

/** Whether this browser, on this page, knows access keys (a secure context only). */
export const canUseKeys = (): boolean =>
  typeof window.PublicKeyCredential === "function" && !!navigator.credentials;

export function bytes(b64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob(b64url.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function base64url(buffer: ArrayBuffer): string {
  let raw = "";
  for (const b of new Uint8Array(buffer)) raw += String.fromCharCode(b);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const described = (list: KeyOptions["allowCredentials"]) =>
  (list ?? []).map((c) => ({ ...c, id: bytes(c.id) }));

/** A question the API drew, held until the device has answered it. WebKit lets navigator.credentials
 * follow a gesture through one request, for 10 seconds (webkit.org/blog/11312): on a slow network,
 * or after two requests, Safari refuses at once (NotAllowedError, as when the person says no). What
 * was received is then kept, and the button asks the device in its own click, without the network. */
export class Held {
  private options: KeyOptions | null = null;
  private until = 0;
  constructor(options: KeyOptions | null = null) {
    this.set(options);
  }
  set(options: KeyOptions | null): KeyOptions | null {
    this.options = options;
    // A minute less than the API's own (`timeout`): the time to answer.
    this.until = Date.now() + Number(options?.timeout ?? 0) - 60_000;
    return options;
  }
  get(): KeyOptions | null {
    return this.options && Date.now() < this.until ? this.options : null;
  }
}

/** One question to the device at a time: a new one ends the one before. */
let asking: AbortController | null = null;
export function stopAsking(): void {
  asking?.abort();
  asking = null;
}

async function ask(run: (signal: AbortSignal) => Promise<Credential | null>) {
  stopAsking();
  const mine = new AbortController();
  asking = mine;
  try {
    const got = await run(mine.signal);
    if (!got) throw new KeyError("silent");
    return got as PublicKeyCredential;
  } catch (e) {
    if (e instanceof KeyError) throw e;
    const name = e instanceof DOMException ? e.name : "";
    throw new KeyError(
      name === "NotAllowedError" || name === "AbortError"
        ? "silent"
        : name === "InvalidStateError"
          ? "known"
          : "other",
    );
  } finally {
    if (asking === mine) asking = null;
  }
}

const sent = (c: PublicKeyCredential, response: Record<string, ArrayBuffer | null>) => ({
  id: c.id,
  rawId: base64url(c.rawId),
  type: c.type,
  response: Object.fromEntries(
    Object.entries(response).flatMap(([k, v]) => (v ? [[k, base64url(v)]] : [])),
  ),
});
export type KeyAnswer = ReturnType<typeof sent>;

/** The key's answer to the API's question (the fingerprint, the face or the device's code). */
export async function useKey(options: KeyOptions): Promise<KeyAnswer> {
  const publicKey = {
    ...options,
    challenge: bytes(options.challenge),
    allowCredentials: described(options.allowCredentials),
  } as PublicKeyCredentialRequestOptions;
  const c = await ask((signal) => navigator.credentials.get({ publicKey, signal }));
  const r = c.response as AuthenticatorAssertionResponse;
  return sent(c, {
    clientDataJSON: r.clientDataJSON,
    authenticatorData: r.authenticatorData,
    signature: r.signature,
    userHandle: r.userHandle,
  });
}

/** A new key made on this device, or where it keeps its passkeys. */
export async function makeKey(options: KeyOptions): Promise<KeyAnswer> {
  const publicKey = {
    ...options,
    challenge: bytes(options.challenge),
    user: { ...options.user, id: bytes(options.user?.id ?? "") },
    excludeCredentials: described(options.excludeCredentials),
  } as unknown as PublicKeyCredentialCreationOptions;
  const c = await ask((signal) => navigator.credentials.create({ publicKey, signal }));
  const r = c.response as AuthenticatorAttestationResponse;
  return sent(c, { clientDataJSON: r.clientDataJSON, attestationObject: r.attestationObject });
}
