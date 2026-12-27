import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import type { ClientFiles, FileName } from './importa';

export interface MudletProfile {
  nome: string;
  percorso: string;
  modificato: number;
}
export type ClientData = ClientFiles & { profili: string | null; abbreviazioni: string | null };
export interface LastImport {
  quando: string;
  /** File cambiati dopo: annullando si perdono quelle modifiche. */
  cambiati: string[];
}

export interface Backend {
  profiles(): Promise<MudletProfile[]>;
  chooseFile(): Promise<string | null>;
  readMudlet(percorso: string): Promise<string[]>;
  clientData(): Promise<ClientData>;
  clientRunning(): Promise<boolean>;
  save(nuovi: Partial<Record<FileName, string>>, letti: ClientFiles): Promise<void>;
  last(): Promise<LastImport | null>;
  undo(forza: boolean): Promise<void>;
}

export const backend: Backend = {
  profiles: () => invoke('trova_profili'),
  chooseFile: () =>
    open({
      multiple: false,
      filters: [{ name: 'Mudlet', extensions: ['xml', 'mpackage', 'zip'] }],
    }),
  readMudlet: (percorso) => invoke('leggi_mudlet', { percorso }),
  clientData: () => invoke('dati_client'),
  clientRunning: () => invoke('client_aperto'),
  save: (nuovi, { automazioni, pulsanti, script }) =>
    invoke('importa', { nuovi, letti: { automazioni, pulsanti, script } }),
  last: () => invoke('ultima_importazione'),
  undo: (forza) => invoke('annulla', { forza }),
};

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
