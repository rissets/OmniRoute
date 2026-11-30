/** DigiPod (formerly HelloDigi) publishes literal model IDs, not reasoning aliases. */
export function isDigiPodCatalogModel(id: string, owner?: unknown): boolean {
  const prefix = id.split("/", 1)[0].toLowerCase();
  const provider = typeof owner === "string" ? owner.toLowerCase() : "";
  return (
    prefix === "digipod" ||
    prefix === "hellodigi" ||
    provider === "digipod" ||
    provider === "hellodigi"
  );
}
