/**
 * Input helpers for finds. The API accepts {first_name, last_name, domain} or {full_name, domain}; the domain may be
 * a website link or an address at the company. These helpers clean the input the same way, so result rows of a list
 * can be matched back to the n8n items they came from.
 */

/** "https://www.Amazon.com/jobs", "maya@amazon.com" or "amazon.com." -> "amazon.com"; "" when it is no domain. */
export function cleanDomain(input: unknown): string {
	if (input === undefined || input === null) return '';
	let s = String(input).trim().toLowerCase();
	if (!s || s.length > 300) return '';
	if (s.includes('@')) s = s.slice(s.lastIndexOf('@') + 1);
	s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
	s = s.split(/[/?#\s]/)[0];
	s = s.replace(/:\d+$/, '').replace(/\.$/, '');
	s = s.replace(/^www\d?\./, '');
	return /^[a-z0-9¡-￿-]+(\.[a-z0-9¡-￿-]+)+$/.test(s) ? s : '';
}

/** Letters only, no accents, lower case: "Anna-Lena Müller" -> "annalenamuller". */
export function foldName(value: unknown): string {
	return String(value ?? '')
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z]/g, '');
}

/** One person at one company, the same key for the input and for a result row. */
export function personKey(name: string, domain: string): string {
	return `${cleanDomain(domain)}|${foldName(name)}`;
}

export interface PersonInput {
	first_name?: string;
	last_name?: string;
	full_name?: string;
	domain: string;
}

/** Builds the API body for one person, or returns what is missing. */
export function readPerson(
	format: string,
	values: { firstName?: unknown; lastName?: unknown; fullName?: unknown; domain?: unknown },
): { person: PersonInput; key: string } | { missing: string } {
	const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
	const domain = str(values.domain);
	if (format === 'fullName') {
		const full = str(values.fullName);
		if (!full) return { missing: 'Full Name is empty' };
		if (!domain) return { missing: 'Company Domain is empty' };
		return { person: { full_name: full, domain }, key: personKey(full, domain) };
	}
	const first = str(values.firstName);
	const last = str(values.lastName);
	if (!first) return { missing: 'First Name is empty' };
	if (!last) return { missing: 'Last Name is empty' };
	if (!domain) return { missing: 'Company Domain is empty' };
	return { person: { first_name: first, last_name: last, domain }, key: personKey(first + last, domain) };
}
