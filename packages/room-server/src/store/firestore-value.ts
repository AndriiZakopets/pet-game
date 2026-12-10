// Plain JSON values to and from Firestore's REST `Value` (https://firebase.google.com/docs/firestore/reference/rest/v1/Value).
// Pure. Integers go as `integerValue` (a decimal string, int64), other numbers as `doubleValue`;
// objects as `mapValue`, arrays as `arrayValue`. A `Date` becomes a `timestampValue`, which the
// TTL policy needs (`expireAt`); it decodes to its ISO string.

export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

export type FirestoreValue =
  | { readonly nullValue: null }
  | { readonly booleanValue: boolean }
  | { readonly integerValue: string }
  | { readonly doubleValue: number }
  | { readonly stringValue: string }
  | { readonly timestampValue: string }
  | { readonly arrayValue: { readonly values?: readonly FirestoreValue[] } }
  | { readonly mapValue: { readonly fields?: Readonly<Record<string, FirestoreValue>> } };

export type Fields = Readonly<Record<string, FirestoreValue>>;

export function encodeValue(value: Json | Date): FirestoreValue {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Firestore values hold finite numbers only");
    return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === "string") return { stringValue: value };
  if (isArray(value)) return { arrayValue: { values: value.map((v) => encodeValue(v)) } };
  return { mapValue: { fields: encodeFields(value) } };
}

export function encodeFields(object: { readonly [key: string]: Json | Date }): Fields {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, value] of Object.entries(object)) fields[key] = encodeValue(value);
  return fields;
}

export function decodeValue(value: unknown): Json {
  if (typeof value !== "object" || value === null) throw new Error("not a Firestore value");
  if ("nullValue" in value) return null;
  if ("booleanValue" in value && typeof value.booleanValue === "boolean") return value.booleanValue;
  if ("integerValue" in value && typeof value.integerValue === "string") {
    const n = Number(value.integerValue);
    if (!Number.isSafeInteger(n)) throw new Error("integer out of the safe range");
    return n;
  }
  if ("doubleValue" in value && typeof value.doubleValue === "number") return value.doubleValue;
  if ("stringValue" in value && typeof value.stringValue === "string") return value.stringValue;
  if ("timestampValue" in value && typeof value.timestampValue === "string") return value.timestampValue;
  if ("arrayValue" in value && typeof value.arrayValue === "object" && value.arrayValue !== null) {
    const values = "values" in value.arrayValue ? value.arrayValue.values : [];
    if (!Array.isArray(values)) throw new Error("not a Firestore array");
    return values.map((v: unknown) => decodeValue(v));
  }
  if ("mapValue" in value && typeof value.mapValue === "object" && value.mapValue !== null) {
    return decodeFields("fields" in value.mapValue ? value.mapValue.fields : {});
  }
  throw new Error("unsupported Firestore value");
}

export function decodeFields(fields: unknown): { [key: string]: Json } {
  if (fields === undefined) return {};
  if (typeof fields !== "object" || fields === null) throw new Error("not Firestore fields");
  const object: { [key: string]: Json } = {};
  for (const [key, value] of Object.entries(fields)) object[key] = decodeValue(value);
  return object;
}

function isArray(value: Json): value is readonly Json[] {
  return Array.isArray(value);
}
