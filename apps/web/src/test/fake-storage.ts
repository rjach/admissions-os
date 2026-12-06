/**
 * A fake XMLHttpRequest for the browser-to-storage upload, at the network
 * boundary. A test stubs the global with it, then drives the request the way
 * the browser would: progress, then load, error or abort.
 */
export class FakeStorageRequest {
  static last: FakeStorageRequest | undefined;
  /** When set, every request finishes with this status as soon as it is sent. */
  static autoFinishWith: number | undefined;
  readonly upload = new EventTarget();
  private readonly events = new EventTarget();
  status = 0;
  method = '';
  url = '';
  withCredentials = true;
  body: FormData | undefined;

  constructor() {
    FakeStorageRequest.last = this;
  }
  addEventListener(type: string, listener: () => void) {
    this.events.addEventListener(type, listener);
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  send(body: FormData) {
    this.body = body;
    const status = FakeStorageRequest.autoFinishWith;
    if (status !== undefined) queueMicrotask(() => this.finish(status));
  }
  abort() {
    this.events.dispatchEvent(new Event('abort'));
  }
  progress(loaded: number, total: number) {
    this.upload.dispatchEvent(
      Object.assign(new Event('progress'), { lengthComputable: true, loaded, total }),
    );
  }
  finish(status: number) {
    this.status = status;
    this.events.dispatchEvent(new Event('load'));
  }
  fail() {
    this.events.dispatchEvent(new Event('error'));
  }
}

/** The request the code under test made last. */
export function lastStorageRequest(): FakeStorageRequest {
  if (!FakeStorageRequest.last) throw new Error('No storage request was made');
  return FakeStorageRequest.last;
}
