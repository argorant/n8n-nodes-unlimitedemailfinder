'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { BRAND, dist, fakeContext, ok, fail, waits, node: makeNode, credential } = require('./helpers');

const { cleanDomain, foldName, personKey, readPerson } = dist(`nodes/${BRAND.cls}/shared/input.js`);
const node = makeNode();
const run = (ctx) => node.execute.call(ctx);

const FOUND = {
	email: 'maya.chen@amazon.com', status: 'found', confidence: 96, pattern: 'first.last',
	domain: 'amazon.com', checked: '2026-12-01T10:00:00.000Z',
};

test('cleanDomain matches what the API accepts', () => {
	assert.equal(cleanDomain('amazon.com'), 'amazon.com');
	assert.equal(cleanDomain('https://www.Amazon.com/jobs?x=1'), 'amazon.com');
	assert.equal(cleanDomain('maya@amazon.com'), 'amazon.com');
	assert.equal(cleanDomain('amazon.com.'), 'amazon.com');
	assert.equal(cleanDomain('www2.shopify.com:443'), 'shopify.com');
	assert.equal(cleanDomain('Amazon'), '');
	assert.equal(cleanDomain(''), '');
	assert.equal(cleanDomain(undefined), '');
});

test('foldName and personKey ignore case, accents and spaces', () => {
	assert.equal(foldName('Anna-Lena Müller'), 'annalenamuller');
	assert.equal(personKey('Maya' + 'Chen', 'https://amazon.com'), personKey('maya chen', 'amazon.com'));
});

test('readPerson builds the body or names what is missing', () => {
	assert.deepEqual(readPerson('firstLast', { firstName: ' Maya ', lastName: 'Chen', domain: 'amazon.com' }).person, {
		first_name: 'Maya', last_name: 'Chen', domain: 'amazon.com',
	});
	assert.deepEqual(readPerson('fullName', { fullName: 'Maya Chen', domain: 'amazon.com' }).person, { full_name: 'Maya Chen', domain: 'amazon.com' });
	assert.equal(readPerson('firstLast', { firstName: 'Maya', lastName: '', domain: 'amazon.com' }).missing, 'Last Name is empty');
	assert.equal(readPerson('firstLast', { firstName: 'Maya', lastName: 'Chen', domain: '' }).missing, 'Company Domain is empty');
	assert.equal(readPerson('fullName', { fullName: '', domain: 'amazon.com' }).missing, 'Full Name is empty');
});

const PEOPLE = [
	{ first_name: 'Maya', last_name: 'Chen', domain: 'amazon.com' },
	{ first_name: 'Jordan', last_name: 'Ortiz', domain: 'salesforce.com' },
];

test('Email > Find posts each person and returns names plus the result', async () => {
	const ctx = fakeContext({
		items: PEOPLE.map((json) => ({ json })),
		params: (name, i) => ({ resource: 'email', operation: 'find', nameFormat: 'firstLast', firstName: PEOPLE[i].first_name, lastName: PEOPLE[i].last_name, domain: PEOPLE[i].domain })[name],
		answer: (o) => ok({ ...FOUND, email: `${o.body.first_name.toLowerCase()}@${o.body.domain}`, domain: o.body.domain }),
	});
	const [out] = await run(ctx);
	assert.equal(out.length, 2);
	assert.equal(ctx.calls[0].method, 'POST');
	assert.equal(ctx.calls[0].url, `${BRAND.app}/api/v1/find`);
	assert.deepEqual(ctx.calls[1].body, { first_name: 'Jordan', last_name: 'Ortiz', domain: 'salesforce.com' });
	assert.deepEqual(out[1].json, { first_name: 'Jordan', last_name: 'Ortiz', ...FOUND, email: 'jordan@salesforce.com', domain: 'salesforce.com' });
	assert.deepEqual(out[1].pairedItem, { item: 1 });
});

test('Email > Find with a full name sends full_name', async () => {
	const ctx = fakeContext({
		params: { resource: 'email', operation: 'find', nameFormat: 'fullName', fullName: 'Maya Chen', domain: 'https://amazon.com' },
		answer: () => ok(FOUND),
	});
	const [out] = await run(ctx);
	assert.deepEqual(ctx.calls[0].body, { full_name: 'Maya Chen', domain: 'https://amazon.com' });
	assert.equal(out[0].json.full_name, 'Maya Chen');
	assert.equal(out[0].json.email, 'maya.chen@amazon.com');
});

test('Email > Find with a missing field fails before any call', async () => {
	const ctx = fakeContext({ params: { resource: 'email', operation: 'find', nameFormat: 'firstLast', firstName: 'Maya', lastName: 'Chen', domain: '' }, answer: () => ok(FOUND) });
	await assert.rejects(run(ctx), /Company Domain is empty/);
	assert.equal(ctx.calls.length, 0);
});

test('Email > Find returns not_found as a normal item, not as an error', async () => {
	const ctx = fakeContext({
		params: { resource: 'email', operation: 'find', nameFormat: 'firstLast', firstName: 'Maya', lastName: 'Chen', domain: 'amazon.com' },
		answer: () => ok({ email: null, status: 'not_found', confidence: 0, pattern: null, domain: 'amazon.com', checked: FOUND.checked }),
	});
	const [out] = await run(ctx);
	assert.equal(out[0].json.status, 'not_found');
	assert.equal(out[0].json.email, null);
});

test('Email > Find with Continue On Fail keeps going (no mail server, then found)', async () => {
	const ctx = fakeContext({
		items: [{ json: {} }, { json: {} }],
		continueOnFail: true,
		params: (name, i) => ({ resource: 'email', operation: 'find', nameFormat: 'firstLast', firstName: 'Maya', lastName: 'Chen', domain: i === 0 ? 'amazonn.com' : 'amazon.com' })[name],
		answer: (o) => (o.body.domain === 'amazonn.com' ? fail(400, 'no_mail_server', 'amazonn.com has no mail server. Check the spelling of the domain.') : ok(FOUND)),
	});
	const [out] = await run(ctx);
	assert.match(out[0].json.error, /no mail server/);
	assert.equal(out[1].json.status, 'found');
});

test('Email > Find retries a busy answer after Retry-After', async () => {
	waits.length = 0;
	const ctx = fakeContext({
		params: { resource: 'email', operation: 'find', nameFormat: 'firstLast', firstName: 'Maya', lastName: 'Chen', domain: 'amazon.com' },
		answer: (_, n) => (n === 1 ? fail(503, 'busy', 'The finder is busy right now.', { 'Retry-After': '20' }) : ok(FOUND)),
	});
	const [out] = await run(ctx);
	assert.equal(out[0].json.status, 'found');
	assert.deepEqual(waits, [20000]);
});

test('Email > Find without Continue On Fail throws a readable error', async () => {
	const ctx = fakeContext({
		params: { resource: 'email', operation: 'find', nameFormat: 'firstLast', firstName: 'Priya', lastName: 'Nair', domain: 'hubspot.com' },
		answer: () => fail(401, 'unauthorized', 'x'),
	});
	await assert.rejects(run(ctx), /API key is missing, wrong or revoked/);
});

function listCtx({ items, extra = {}, statusSeq = ['running', 'done'], jobExtra = {}, format = 'firstLast' }) {
	let polls = 0;
	let sent = [];
	const ctx = fakeContext({
		items,
		params: (name, i) => ({
			resource: 'list', operation: 'find', nameFormat: format,
			firstName: items[i].json.first_name, lastName: items[i].json.last_name, fullName: items[i].json.full_name,
			domain: items[i].json.domain, name: 'Trade show leads', waitForResults: true, options: {}, ...extra,
		})[name],
		answer: (o) => {
			if (o.method === 'POST') {
				sent = o.body.people;
				return { statusCode: 202, headers: {}, body: { id: 'job-1', status: 'queued', total: sent.length, skipped: 0 } };
			}
			if (o.url.endsWith('/results')) {
				// The API returns cleaned domains and split names; two rows per page.
				const rows = sent.map((p, k) => {
					const [first, ...rest] = (p.full_name ?? '').split(' ');
					return {
						first_name: p.first_name ?? first, last_name: p.last_name ?? rest.join(' '),
						domain: p.domain.replace(/^https?:\/\/(www\.)?/, '').toLowerCase(),
						email: k % 3 === 2 ? null : `x${k}@example.com`, status: ['found', 'catch_all', 'not_found'][k % 3],
						confidence: [95, 60, 0][k % 3], pattern: k % 3 === 2 ? null : 'first.last',
					};
				});
				const page = o.qs.after === undefined ? 0 : 1;
				return ok({ results: rows.slice(page * 2, page * 2 + 2), next_after: page === 0 && rows.length > 2 ? 1 : null });
			}
			return ok({ id: 'job-1', status: statusSeq[Math.min(polls++, statusSeq.length - 1)], ...jobExtra });
		},
	});
	return ctx;
}

test('List > Find combines items into one job, dedupes, polls, pages results and pairs them back', async () => {
	waits.length = 0;
	const items = [
		{ json: { first_name: 'Maya', last_name: 'Chen', domain: 'amazon.com' } },
		{ json: { first_name: 'maya', last_name: 'CHEN', domain: 'https://www.amazon.com' } },
		{ json: { first_name: 'Jordan', last_name: 'Ortiz', domain: 'https://salesforce.com' } },
		{ json: { first_name: 'Priya', last_name: 'Nair', domain: 'hubspot.com' } },
	];
	const ctx = listCtx({ items });
	const [out] = await run(ctx);
	const post = ctx.calls.find((c) => c.method === 'POST');
	assert.equal(post.url, `${BRAND.app}/api/v1/find/bulk`);
	assert.deepEqual(post.body, {
		people: [
			{ first_name: 'Maya', last_name: 'Chen', domain: 'amazon.com' },
			{ first_name: 'Jordan', last_name: 'Ortiz', domain: 'https://salesforce.com' },
			{ first_name: 'Priya', last_name: 'Nair', domain: 'hubspot.com' },
		],
		name: 'Trade show leads',
	});
	assert.equal(out.length, 3);
	assert.equal(out[0].json.job_id, 'job-1');
	assert.deepEqual(out.map((o) => o.pairedItem.item), [0, 2, 3]);
	assert.deepEqual(out.map((o) => o.json.status), ['found', 'catch_all', 'not_found']);
	assert.ok(waits.length >= 2, 'polled at least twice');
	assert.equal(waits[0], 10000);
});

test('List > Find works with full names', async () => {
	const items = [
		{ json: { full_name: 'Maya Chen', domain: 'amazon.com' } },
		{ json: { full_name: 'Jordan Ortiz', domain: 'salesforce.com' } },
	];
	const ctx = listCtx({ items, format: 'fullName' });
	const [out] = await run(ctx);
	assert.deepEqual(ctx.calls[0].body.people, [{ full_name: 'Maya Chen', domain: 'amazon.com' }, { full_name: 'Jordan Ortiz', domain: 'salesforce.com' }]);
	assert.deepEqual(out.map((o) => o.pairedItem.item), [0, 1]);
});

test('List > Find skips items without a name or domain and can return only chosen statuses', async () => {
	const items = [
		{ json: { first_name: 'Maya', last_name: 'Chen', domain: 'amazon.com' } },
		{ json: { first_name: 'Jordan', last_name: '', domain: 'salesforce.com' } },
		{ json: { first_name: 'Priya', last_name: 'Nair', domain: 'hubspot.com' } },
		{ json: { first_name: 'Sam', last_name: 'Lee', domain: 'shopify.com' } },
	];
	const ctx = listCtx({ items, extra: { options: { statuses: ['found'] } } });
	const [out] = await run(ctx);
	assert.equal(ctx.calls[0].body.people.length, 3);
	assert.ok(out.length > 0);
	assert.ok(out.every((o) => o.json.status === 'found'));
});

test('List > Find without waiting returns the job', async () => {
	const ctx = listCtx({ items: [{ json: PEOPLE[0] }], extra: { waitForResults: false } });
	const [out] = await run(ctx);
	assert.equal(out.length, 1);
	assert.equal(out[0].json.id, 'job-1');
	assert.equal(ctx.calls.length, 1);
});

test('List > Find stops with the job id when Max Wait is over', async () => {
	const realNow = Date.now;
	let t = 0;
	Date.now = () => (t += 61_000);
	try {
		const ctx = listCtx({ items: [{ json: PEOPLE[0] }], extra: { options: { maxWaitMinutes: 1 } }, statusSeq: ['running'] });
		await assert.rejects(run(ctx), /not done yet \(job job-1\)/);
	} finally {
		Date.now = realNow;
	}
});

test('List > Find stops at once when the list waits for a plan', async () => {
	const ctx = listCtx({ items: [{ json: PEOPLE[0] }], statusSeq: ['waiting'], jobExtra: { waiting_reason: 'Free finds used up. Choose a plan to finish this list.' } });
	await assert.rejects(run(ctx), (e) => /waiting for a plan \(job job-1\)/.test(e.message) && /Every plan is unlimited/.test(e.description));
});

test('List > Find with no usable people fails before any call and says which field is missing', async () => {
	const ctx = listCtx({ items: [{ json: { first_name: 'Maya', last_name: 'Chen', domain: '' } }] });
	await assert.rejects(run(ctx), (e) => /No people found/.test(e.message) && /Company Domain is empty on item 1/.test(e.description));
	assert.equal(ctx.calls.length, 0);
});

test('List > Find with Continue On Fail returns the error on every item', async () => {
	const items = PEOPLE.map((json) => ({ json }));
	const ctx = fakeContext({
		items,
		continueOnFail: true,
		params: (name, i) => ({ resource: 'list', operation: 'find', nameFormat: 'firstLast', firstName: PEOPLE[i].first_name, lastName: PEOPLE[i].last_name, domain: PEOPLE[i].domain, waitForResults: true, options: {} })[name],
		answer: () => fail(402, 'payment_required', 'Choose a plan to keep finding.'),
	});
	const [out] = await run(ctx);
	assert.equal(out.length, 2);
	assert.match(out[1].json.error, /Choose a plan/);
});

test('List > Get Job and Get Results with a limit', async () => {
	let ctx = fakeContext({ params: { resource: 'list', operation: 'getJob', jobId: 'job-9' }, answer: () => ok({ id: 'job-9', status: 'done', counts: { found: 1, catch_all: 0, not_found: 0 } }) });
	let [out] = await run(ctx);
	assert.equal(ctx.calls[0].url, `${BRAND.app}/api/v1/jobs/job-9`);
	assert.equal(out[0].json.counts.found, 1);

	const row = { first_name: 'Maya', last_name: 'Chen', domain: 'amazon.com', email: FOUND.email, status: 'found', confidence: 96, pattern: 'first.last' };
	ctx = fakeContext({
		params: { resource: 'list', operation: 'getResults', jobId: 'job-9', returnAll: false, limit: 1, options: {} },
		answer: () => ok({ results: [row, { ...row, first_name: 'Sam' }], next_after: null }),
	});
	[out] = await run(ctx);
	assert.equal(out.length, 1);
	assert.equal(ctx.calls[0].url, `${BRAND.app}/api/v1/jobs/job-9/results`);
	assert.equal(ctx.calls[0].qs.format, 'json');
});

test('Account > Get reads the account', async () => {
	const ctx = fakeContext({ params: { resource: 'account', operation: 'get' }, answer: () => ok({ plan: 'pro', limits: { finds_per_minute: 25 } }) });
	const [out] = await run(ctx);
	assert.equal(ctx.calls[0].url, `${BRAND.app}/api/v1/account`);
	assert.equal(out[0].json.plan, 'pro');
});

test('the node is usable as an AI tool and the credential tests /api/v1/account', () => {
	assert.equal(node.description.usableAsTool, true);
	assert.equal(node.description.name, BRAND.node);
	assert.equal(node.description.credentials[0].name, BRAND.credential);
	const cred = credential();
	assert.equal(cred.name, BRAND.credential);
	assert.equal(cred.test.request.baseURL, BRAND.app);
	assert.equal(cred.test.request.url, '/api/v1/account');
	assert.equal(cred.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
	assert.equal(cred.properties[0].placeholder, `${BRAND.keyPrefix}...`);
});

test('every Find field shows for both Email > Find and List > Find', () => {
	for (const name of ['nameFormat', 'firstName', 'lastName', 'fullName', 'domain']) {
		const p = node.description.properties.find((x) => x.name === name);
		assert.deepEqual(p.displayOptions.show.resource, ['email', 'list'], name);
		assert.deepEqual(p.displayOptions.show.operation, ['find'], name);
	}
});
