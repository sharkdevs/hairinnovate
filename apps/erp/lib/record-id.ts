// The same ids the API accepts (zod's uuid: RFC 9562 version and variant, or the nil and max ids), so a
// hand-edited return address is dropped here rather than reaching the API as a malformed id.
const recordId =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;

export function savedRecordId(value: string | string[] | undefined) {
  const id = Array.isArray(value) ? value[0] : value;
  return id && recordId.test(id) ? id : undefined;
}
