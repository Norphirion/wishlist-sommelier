/**
 * A minimal protobuf codec, for the store's `/um/` services.
 *
 * Since December 2026 the store no longer hands its pages a web API token: they
 * call `store.steampowered.com/um/<Service>/<Method>/` with the session cookies,
 * and those endpoints only speak protobuf. Only the wire format is needed here;
 * field numbers come from Steam's own message definitions (SteamDatabase).
 */

export type Bytes = number[];

function varint(value: number | bigint): Bytes {
	const out: Bytes = [];
	let n = BigInt(value);
	do {
		let byte = Number(n & 0x7fn);
		n >>= 7n;
		if (n) byte |= 0x80;
		out.push(byte);
	} while (n);
	return out;
}

const key = (field: number, wire: number) => varint((field << 3) | wire);

/** Unsigned integer or boolean (varint). */
export const uint = (field: number, value: number | bigint | string | boolean): Bytes =>
	[...key(field, 0), ...varint(typeof value === 'boolean' ? Number(value) : BigInt(value))];

/** 64-bit fixed field (a SteamID in some messages). */
export function fixed64(field: number, value: string | bigint): Bytes {
	const out = key(field, 1);
	let n = BigInt(value);
	for (let i = 0; i < 8; i++) {
		out.push(Number(n & 0xffn));
		n >>= 8n;
	}
	return out;
}

/** Embedded message or raw bytes. */
export const message = (field: number, body: Bytes): Bytes => [...key(field, 2), ...varint(body.length), ...body];

export const string = (field: number, value: string): Bytes => message(field, [...new TextEncoder().encode(value)]);

/** A decoded message: each field number with its raw values, in order. */
export type Fields = Record<number, (bigint | Uint8Array | number)[]>;

export function decode(buf: Uint8Array): Fields {
	const out: Fields = {};
	const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	let i = 0;
	const readVarint = () => {
		let result = 0n;
		let shift = 0n;
		for (;;) {
			const byte = buf[i++];
			result |= BigInt(byte & 0x7f) << shift;
			if (!(byte & 0x80)) return result;
			shift += 7n;
		}
	};
	while (i < buf.length) {
		const k = Number(readVarint());
		const field = k >> 3;
		const wire = k & 7;
		let value: bigint | Uint8Array | number;
		if (wire === 0) value = readVarint();
		else if (wire === 1) { value = view.getBigUint64(i, true); i += 8; }
		else if (wire === 2) { const n = Number(readVarint()); value = buf.subarray(i, i + n); i += n; }
		else if (wire === 5) { value = view.getUint32(i, true); i += 4; }
		else throw new Error(`protobuf: unsupported wire type ${wire}`);
		(out[field] ??= []).push(value);
	}
	return out;
}

/** Readers for a decoded message's first value of a field. */
export const num = (f: Fields, field: number): number => {
	const v = f[field]?.[0];
	return v == null || v instanceof Uint8Array ? 0 : Number(v);
};
export const bool = (f: Fields, field: number): boolean => num(f, field) !== 0;
export const text = (f: Fields, field: number): string => {
	const v = f[field]?.[0];
	return v instanceof Uint8Array ? new TextDecoder().decode(v) : '';
};
export const sub = (f: Fields, field: number): Fields | null => {
	const v = f[field]?.[0];
	return v instanceof Uint8Array ? decode(v) : null;
};
export const subs = (f: Fields, field: number): Fields[] =>
	(f[field] ?? []).filter((v): v is Uint8Array => v instanceof Uint8Array).map(decode);

function base64(bytes: Bytes): string {
	let s = '';
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s);
}

/** Calls a store `/um/` service with the session cookies (GET; the store refuses POST on some). */
export async function callService(path: string, request: Bytes): Promise<Fields> {
	const res = await fetch(`/um/${path}/?input_protobuf_encoded=${encodeURIComponent(base64(request))}`, { credentials: 'include' });
	if (!res.ok) throw new Error(`${path}: HTTP ${res.status} (eresult ${res.headers.get('x-eresult') ?? '?'})`);
	return decode(new Uint8Array(await res.arrayBuffer()));
}
