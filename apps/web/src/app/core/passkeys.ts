import { inject, Injectable } from '@angular/core';
import { Api, Told } from './api';
import { tr } from './i18n';
import { SignInWays } from './sign-in-ways';

/** The person closed the window of the browser or let it run out; nothing is wrong. */
export class Cancelled extends Told {}

type Kind = typeof PublicKeyCredential;
const support = (): Kind | undefined =>
  typeof PublicKeyCredential === 'function' && 'parseRequestOptionsFromJSON' in PublicKeyCredential
    ? PublicKeyCredential
    : undefined;

/** Passkeys in the browser: its own functions talk to the device, the server checks what it says. */
@Injectable({ providedIn: 'root' })
export class Passkeys {
  private readonly api = inject(Api);
  private readonly ways = inject(SignInWays);

  readonly supported = !!support();

  on(): boolean {
    return this.ways.server.hasValue() && this.ways.on('passkey');
  }

  /** Passkeys are on, and this browser at this address can make and use them. */
  usable(): boolean {
    return this.on() && this.supported && !this.elsewhere();
  }

  /** The address passkeys of this server work under, when the page is open at another one. */
  elsewhere(): string | undefined {
    const address = this.ways.server.hasValue()
      ? this.ways.server.value()!.methods.find((m) => m.name === 'passkey')?.address
      : undefined;
    return address && address !== location.origin ? address : undefined;
  }

  /** Asks the device for a new key and sends what it says to `url`, both times with `body`. */
  async make<T>(url: string, body: object = {}): Promise<T> {
    const options = await this.api.post<PublicKeyCredentialCreationOptionsJSON>(`${url}/options`, body);
    const publicKey = support()!.parseCreationOptionsFromJSON(options);
    return this.api.post<T>(url, {
      ...body,
      answer: await said(navigator.credentials.create({ publicKey })),
    });
  }

  /** Asks the device to prove that the person has the key. */
  async use<T>(url: string): Promise<T> {
    const options = await this.api.post<PublicKeyCredentialRequestOptionsJSON>(`${url}/options`);
    const publicKey = support()!.parseRequestOptionsFromJSON(options);
    return this.api.post<T>(url, { answer: await said(navigator.credentials.get({ publicKey })) });
  }
}

async function said(asked: Promise<Credential | null>): Promise<unknown> {
  try {
    return ((await asked) as PublicKeyCredential).toJSON();
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    // The same key twice on one device.
    if (name === 'InvalidStateError') throw new Told(tr('auth.passkeyKnown'), { cause: e });
    if (name === 'NotAllowedError' || name === 'AbortError') throw new Cancelled(tr('auth.passkeyCancelled'));
    throw e;
  }
}
