export function base64(bytes: Uint8Array) {
  let data = "";
  for (const byte of bytes) data += String.fromCharCode(byte);
  return btoa(data);
}
export function base64url(bytes: Uint8Array) {
  return base64(bytes).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
