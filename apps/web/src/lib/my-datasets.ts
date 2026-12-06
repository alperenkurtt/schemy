// The datasets this browser uploaded. Until accounts exist (stage 4) the
// server never lists uploads, so the browser keeps its own list of ids.
// Storage can be unavailable (private mode, blocked site data): every access is guarded.

export type DatasetRef = { id: string; name: string; sample: boolean };

const KEY = "schemy.datasets.v1";

export const SAMPLE_DATASETS: DatasetRef[] = [
  { id: "outdoor", name: "Outdoor Store", sample: true },
  { id: "northwind", name: "Northwind", sample: true },
];

export function loadUploads(): DatasetRef[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list)
      ? list.filter((d) => typeof d?.id === "string" && typeof d?.name === "string")
          .map((d) => ({ id: d.id, name: d.name, sample: false }))
      : [];
  } catch {
    return [];
  }
}

export function saveUploads(list: DatasetRef[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.map(({ id, name }) => ({ id, name }))));
  } catch {
    // Not fatal: the dataset just won't be remembered after a reload.
  }
}
