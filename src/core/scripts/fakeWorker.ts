import type { WorkerLike } from './scripts';

/**
 * Worker finto: esegue davvero il sorgente del worker (API `nebbie` + codice dell'utente) in
 * questo processo, con i messaggi asincroni come in un Worker vero.
 */
export class FakeWorker implements WorkerLike {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: { message?: string }) => void) | null = null;
  dead = false;
  private inner: { onmessage?: (ev: { data: unknown }) => void; postMessage: (m: unknown) => void };

  constructor(source: string) {
    this.inner = {
      postMessage: (m) =>
        queueMicrotask(() => {
          if (!this.dead) this.onmessage?.({ data: m });
        }),
    };
    new Function('self', source)(this.inner);
  }

  postMessage(m: unknown): void {
    queueMicrotask(() => {
      if (!this.dead) this.inner.onmessage?.({ data: m });
    });
  }

  terminate(): void {
    this.dead = true;
  }
}
