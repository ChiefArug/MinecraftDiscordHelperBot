import type { Loader } from '../graphql/graphql.ts';

export const clamp = (string: string, length: number = 2000) => {
	if (string.length <= length) {
		return string;
	} else {
		return string.substring(0, length - 3) + '...';
	}
};

export const clampInside = (pre: string, post: string, content: string, length: number = 2000) => {
	const extra = pre.length + post.length;
	if (content.length <= length - extra) {
		return pre + content + post;
	} else {
		return pre + content.substring(0, length - (extra + 3)) + '...' + post;
	}
};

/**
 * Returns a new promise that will resolve in the future
 * @param ms The number of milliseconds in the future that this will resolve in. If this is 0 the promise will resolve immediately.
 * @param aborter An optional aborter to reject the promise early with reason `'Timed out'`. If this is already aborted, the promise will immediately reject unless ms is 0.
 */
export const sleep = (ms: number, aborter?: AbortSignal): Promise<void> => {
	if (ms === 0) return Promise.resolve();
	if (aborter !== undefined && aborter.aborted) return Promise.reject('Timed out');
	return new Promise((res, rej) => {
		const timer = setTimeout(res, ms);
		if (aborter !== undefined) {
			aborter.addEventListener('abort', () => {
				clearTimeout(timer);
				rej('Timed out');
			});
		}
	});
}

// helper function so we only need one ts-expect-error
// for some reason webstorm doesn't think this exists, even though it does.
export const regexEscape = (str: string): string => {
	// @ts-expect-error
	return RegExp.escape(str);
}

export type ListEntries<A extends readonly any[]> = (A)[keyof A & number];


export type LoaderVersion = [Loader, string];

export const checkSuccess = (name: string): (res: Response) => Promise<Response> => {
	return (res) => {
		if (!res.ok)
			return Promise.reject(`${name} returned ${res.statusText}`)
		return Promise.resolve(res);
	}
}

export const isNotUndefined = (t: any) => t !== undefined

// TODO: expand this with more realistic data
// must have prime length
const toCheck = [
	'stu', 'b60bc5b6-d5fc-49ab-8bc5-b6d5fc09abe3', 'ghi',	'def',
	'ghjserhtbh', 'vw', 'chiefarug/mods/stuff', 'f23v.fwef3f',
	'pqr', 'WAIFU', '6789', 'sfsdgsdgg', 'jkl', 'chiefarug',	'abc',
	'45', 'waifu_bot',	'waifu',	'28ru23frf',	'xyz',	'rick',
	'c521dbfa30654ae60f959e6b457740f0',	'mno',	'cw/2dwefsdfsf/', '0123',
];
let check = 0;
/**
 * Checks if a regex matches a suspicious number of strings.
 * @param r The regex to test
 * @returns If the regex matches at least two randomly selected strings out of five
 */
export const isRegexSafe = (r: RegExp): boolean => {
	let failed = false;
	for (let i = 0; i < 5; i++) {
		check += 7;
		check %= toCheck.length;
		const target = toCheck[check];
		if (r.test(target)) {
			if (failed)
				return false;
			failed = true;
		}
	}
	return true;
}

/**
 * Get the first n elements of an iterable efficiently
 * @param iterable The iterable to fetch from
 * @param n The number of elements
 * @param filter Select elements that match the filter first
 */
export const first = <T>(iterable: Iterable<T>, n: number, filter: ((t: T) => boolean) = _ => true): T[] => {
	const iter = iterable[Symbol.iterator]();
	const out = [];
	const spares = [];
	// select ones that match the filter
	while (out.length < n) {
		const v = iter.next();
		if (v.done) break;
		if (filter(v.value)) out.push(v.value);
		else if (spares.length < (n - out.length)) spares.push(v.value);
	}
	// fill with spares
	for (let i = 0; out.length < n && i < spares.length; i++)
		out.push(spares[i]);
	return out;
}

/**
 * Get two indices between min and max that are gap apart and contain target, while optimising for the maximum number of indices either side of target.
 *
 * @param target The target index to always include
 * @param max The maximum index
 * @param min The minimum index
 * @param padding The padding to try and put on either side of the target.
 * @return two indices guaranteed to be between min and max and contain target.
 */
export const pairInRange = (target: number, max: number, min: number = 0, padding: number = 12): [number, number] => {
	return [
		Math.max(min, target - padding),
		Math.min(max, target + padding),
	]
};

/**
 * Get the maximum of a list according to some numerical value
 * @param list The list to calculate the maximum of
 * @param extract The value to use to compare the items in the list
 */
export const max: <T>(list: T[], extract?: (t: T) => number) => T = (list, extract) => {
	if (extract !== undefined) return list.reduce((a, b) => extract(a) > extract(b) ? a : b);
	return list.reduce((a, b) => a > b ? a : b);
}

/**
 * Get the kth element of l, unless either l or k is undefined
 * @param l
 * @param k
 * @return undefined if either parameter is undefined, l[k] otherwise
 */
export const optionalIndex = <K extends string | number | symbol, V>(l: Record<K,V>, k: K | undefined): V | undefined => k ? l[k] : undefined;

/**
 * Like {@link fetch} but with a timeout.
 */
export const timeoutFetch = async (input: RequestInfo | URL, ms: number, init?: RequestInit<RequestInitCfProperties>): Promise<Response> => {
	const r: Response | undefined = await fetch(input, Object.assign({ signal: AbortSignal.timeout(ms) }, init)).catch(
		(reason) =>
			new Promise((res, rej) => {
				// if we failed for any reason other than timing out, re-fail.
				if (reason instanceof DOMException && reason.name === 'TimeoutError')
					res(undefined)
				else
					rej(reason);
			}),
	);

	return r ?? new Response(null, { status: 522, statusText: `Timed out (${ms}ms) while fetching` });
}

/**
 * Run a promise with a specified timeout.
 *
 * **WILL NOT INTERRUPT A PROMISE**
 * The promise will continue to execute, however the wrapper promise around it will resolve early.
 * @param promise The promise to run with the timeout
 * @param ms Number of milliseconds before the operation is considered to have timed out
 * @return A promise that will reject with any errors `promise` rejects with, resolves to the value of `promise` if it resolved within the timeout or `undefined` if the timeout was reached.
 */
export const timeout = async <T>(promise: Promise<T>, ms: number): Promise<T | undefined> => {
	return new Promise((res, rej) => {
		const aborter = AbortSignal.timeout(ms);
		const aborted = () => res(undefined);
		aborter.addEventListener('abort', aborted);
		promise.then((r) => {
			aborter.removeEventListener('abort', aborted);
			res(r);
		}, rej);
	})
}
