import { base64url, base64 } from "../../shared/src/encoding.js";
export function containsMarker(rows: unknown[], marker: string) {
  const serialized = JSON.stringify(rows);
  const bytes = new TextEncoder().encode(marker);
  return [marker, base64url(bytes), base64(bytes)].some((s) => serialized.includes(s));
}
