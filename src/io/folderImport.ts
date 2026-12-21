/**
 * Import dalla cartella scelta sul computer: legge solo i file .md nuovi o modificati,
 * importa le carte e ricorda la firma dei file per non rileggerli la volta successiva.
 * Usato dal pulsante "Importa" (con anteprima) e da "Sincronizza" (diretto).
 */
import { applyImport, planImport, type ImportPlan, type ImportSummary } from './importer';
import { bundleResolver, ensureFolderPermission, folderSupported, getImportFolder, parseBundle, saveFolderState, scanImportFolder, type Bundle } from './files';

export interface FolderPlan {
  folderName: string;
  changed: string[];
  total: number;
  plan: ImportPlan;
  bundle: Bundle;
  state: Record<string, string>;
}

/** Ultimo riepilogo, mostrato nella pagina di import quando si tocca "Dettagli". */
export let lastFolderSummary: (ImportSummary & { files: string[]; at: number }) | null = null;

/** null = nessuna cartella configurata (o browser senza supporto). */
export async function planFolderImport(): Promise<FolderPlan | null> {
  if (!folderSupported()) return null;
  const h = await getImportFolder();
  if (!h) return null;
  if (!(await ensureFolderPermission(h))) throw new Error('Permesso di lettura della cartella negato.');
  const scan = await scanImportFolder(h);
  const parsed = await parseBundle(scan.bundle, scan.changed);
  const plan = await planImport(parsed.cards, parsed.errors);
  return { folderName: h.name, changed: scan.changed, total: scan.total, plan, bundle: scan.bundle, state: scan.state };
}

export async function applyFolderImport(fp: FolderPlan, onProgress?: (d: number, t: number) => void): Promise<ImportSummary> {
  const summary = await applyImport(fp.plan, bundleResolver(fp.bundle), onProgress);
  await saveFolderState(fp.state);
  lastFolderSummary = { ...summary, files: fp.changed, at: Date.now() };
  return summary;
}
