// IndexedDB finto in memoria per i test.
import 'fake-indexeddb/auto';
import { Blob as NodeBlob } from 'node:buffer';

// Il Blob di jsdom non sopravvive alla copia di IndexedDB (fake-indexeddb usa structuredClone di Node):
// nei test si usa quello di Node, come accade nel browser con i Blob veri.
globalThis.Blob = NodeBlob as unknown as typeof Blob;
