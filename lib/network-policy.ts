export type Connection = EventTarget & {
  saveData?: boolean;
  effectiveType?: string;
};

export const browserConnection = () =>
  typeof navigator === 'undefined'
    ? undefined
    : (navigator as Navigator & { connection?: Connection }).connection;

export function constrainedConnection() {
  const connection = browserConnection();
  return (
    !!connection?.saveData ||
    /^(slow-2g|2g|3g)$/.test(connection?.effectiveType ?? '')
  );
}
