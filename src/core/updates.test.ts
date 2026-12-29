import { describe, expect, it, vi } from 'vitest';
import { checkAtStartup, checkNow, DAY, ignore, isNewer, type UpdateIo } from './updates';

function fake(latest: string | null, installed = '0.2.0') {
  let file: string | null = null;
  const t = { now: 10 * DAY };
  const io = {
    installed: async () => installed,
    latest: vi.fn(async () => latest),
    read: async () => file,
    write: async (j: string) => void (file = j),
    now: () => t.now,
  } satisfies UpdateIo;
  return { io, t, setFile: (s: string) => (file = s) };
}

describe('avviso di versione nuova', () => {
  it('confronta le versioni come numeri', () => {
    expect(isNewer('v0.3.0', '0.2.0')).toBe(true);
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('1.0', '0.9.9')).toBe(true);
    expect(isNewer('0.2.0', '0.2.0')).toBe(false);
    expect(isNewer('0.1.9', '0.2.0')).toBe(false);
    expect(isNewer('0.3.0-beta', '0.2.0')).toBe(false);
    expect(isNewer('', '0.2.0')).toBe(false);
  });

  it('chiede una volta al giorno, ma ricorda la versione trovata', async () => {
    const { io, t } = fake('v0.3.0');
    expect(await checkAtStartup(io)).toBe('0.3.0');
    t.now += DAY - 1;
    expect(await checkAtStartup(io)).toBe('0.3.0');
    expect(io.latest).toHaveBeenCalledTimes(1);
    t.now += 1;
    await checkAtStartup(io);
    expect(io.latest).toHaveBeenCalledTimes(2);
  });

  it('tace se la versione è la stessa o non ci sono release', async () => {
    expect(await checkAtStartup(fake('v0.2.0').io)).toBeUndefined();
    expect(await checkAtStartup(fake(null).io)).toBeUndefined();
  });

  it('ignorata una versione, torna ad avvisare con la successiva', async () => {
    const { io, t } = fake('v0.3.0');
    await checkAtStartup(io);
    await ignore(io);
    expect(await checkAtStartup(io)).toBeUndefined();
    io.latest.mockResolvedValue('v0.4.0');
    t.now += DAY;
    expect(await checkAtStartup(io)).toBe('0.4.0');
  });

  it('senza rete: silenzio all’avvio e nuovo tentativo la volta dopo, errore se chiesto', async () => {
    const { io } = fake('v0.3.0');
    io.latest.mockRejectedValueOnce('GitHub non raggiungibile');
    expect(await checkAtStartup(io)).toBeUndefined();
    expect(await checkAtStartup(io)).toBe('0.3.0');
    io.latest.mockRejectedValueOnce('GitHub non raggiungibile');
    await expect(checkNow(io)).rejects.toBe('GitHub non raggiungibile');
  });

  it('il controllo a mano ripropone una versione ignorata', async () => {
    const { io } = fake('v0.3.0');
    await checkAtStartup(io);
    await ignore(io);
    expect(await checkNow(io)).toBe('0.3.0');
  });

  it('un file di stato rovinato non blocca niente', async () => {
    const f = fake('v0.3.0');
    f.setFile('{rotto');
    expect(await checkAtStartup(f.io)).toBe('0.3.0');
  });
});
