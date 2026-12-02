import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { apiRequest, BILLING_URL, readResults, waitForJob } from './shared/transport';
import { personKey, readPerson, type PersonInput } from './shared/input';

export const MAX_JOB_ROWS = 100_000;

const STATUS_OPTIONS = [
	{ name: 'Found', value: 'found', description: 'A work email was found for this person' },
	{
		name: 'Catch-All',
		value: 'catch_all',
		description: 'The company accepts every address, so the email is the most likely one, with a lower confidence',
	},
	{ name: 'Not Found', value: 'not_found', description: 'No email was found for this person' },
];

const show = (resource: string, operation: string[]) => ({
	displayOptions: { show: { resource: [resource], operation } },
});

const FIND_ON = { resource: ['email', 'list'], operation: ['find'] };

/** The person fields, shared by Email > Find and List > Find. */
const personProperties: INodeProperties[] = [
	{
		displayName: 'Name Format',
		name: 'nameFormat',
		type: 'options',
		options: [
			{ name: 'First and Last Name', value: 'firstLast', description: 'Two fields, like Maya and Chen' },
			{ name: 'Full Name', value: 'fullName', description: 'One field, like Maya Chen' },
		],
		default: 'firstLast',
		description: 'How the name of the person comes in',
		displayOptions: { show: FIND_ON },
	},
	{
		displayName: 'First Name',
		name: 'firstName',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Maya',
		description: 'The first name of the person. In a list, map the field of each input item.',
		displayOptions: { show: { ...FIND_ON, nameFormat: ['firstLast'] } },
	},
	{
		displayName: 'Last Name',
		name: 'lastName',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Chen',
		description: 'The last name of the person. Accents and names like van der Berg are fine.',
		displayOptions: { show: { ...FIND_ON, nameFormat: ['firstLast'] } },
	},
	{
		displayName: 'Full Name',
		name: 'fullName',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Maya Chen',
		description: 'The whole name of the person. Titles like Dr. are dropped.',
		displayOptions: { show: { ...FIND_ON, nameFormat: ['fullName'] } },
	},
	{
		displayName: 'Company Domain',
		name: 'domain',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. amazon.com',
		description: 'The company domain, like amazon.com. A website link or any address at the company works too.',
		displayOptions: { show: FIND_ON },
	},
];

const emailProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['email'] } },
		options: [
			{
				name: 'Find',
				value: 'find',
				action: 'Find an email address',
				description:
					'Find the work email of one person from the name and the company domain. Returns the email, a status (found, catch_all, not_found) and a confidence from 0 to 100. Runs once per input item. Every plan is unlimited.',
			},
		],
		default: 'find',
	},
];

const listProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['list'] } },
		options: [
			{
				name: 'Find',
				value: 'find',
				action: 'Find emails for a list of people',
				description:
					'Send the people of all input items as one list (up to 100,000), wait for the results and return one item per person. Every plan is unlimited.',
			},
			{
				name: 'Get Job',
				value: 'getJob',
				action: 'Get the status of a list',
				description: 'Read the status and counts of a list you sent before',
			},
			{
				name: 'Get Results',
				value: 'getResults',
				action: 'Get the results of a list',
				description: 'Read the result rows of a list, one item per person',
			},
		],
		default: 'find',
	},
	{
		displayName: 'List Name',
		name: 'name',
		type: 'string',
		default: '',
		placeholder: 'e.g. Trade show leads November',
		description: 'A name to find the list again in the Unlimited Email Finder app',
		...show('list', ['find']),
	},
	{
		displayName: 'Wait for Results',
		name: 'waitForResults',
		type: 'boolean',
		default: true,
		description:
			'Whether to wait until the list is done and return one item per person. Off returns the job at once; read it later with Get Job and Get Results.',
		...show('list', ['find']),
	},
	{
		displayName: 'Job ID',
		name: 'jobId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. 8f2c41d0-5b7e-4c1a-9e3f-2a6d1b0c7e94',
		description: 'The ID returned by List > Find',
		...show('list', ['getJob', 'getResults']),
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: true,
		description: 'Whether to return all results or only up to a given limit',
		...show('list', ['getResults']),
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: { show: { resource: ['list'], operation: ['getResults'], returnAll: [false] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		...show('list', ['find', 'getResults']),
		options: [
			{
				displayName: 'Only Statuses',
				name: 'statuses',
				type: 'multiOptions',
				options: STATUS_OPTIONS,
				default: [],
				description: 'Return only people with these statuses. Empty returns every person.',
			},
			{
				displayName: 'Max Wait (Minutes)',
				name: 'maxWaitMinutes',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 240 },
				default: 30,
				description:
					'How long List > Find waits for the list to finish. If it is not done by then, the node stops with the job ID so you can read it later.',
			},
			{
				displayName: 'Check Every (Seconds)',
				name: 'pollSeconds',
				type: 'number',
				typeOptions: { minValue: 5, maxValue: 300 },
				default: 10,
				description: 'How often List > Find asks whether the list is done',
			},
		],
	},
];

const accountProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				action: 'Get the account',
				description: 'Your plan and its speed per minute',
			},
		],
		default: 'get',
	},
];

export function filterStatuses(rows: IDataObject[], statuses: string[] | undefined): IDataObject[] {
	if (!statuses || !statuses.length) return rows;
	const keep = new Set(statuses);
	return rows.filter((r) => keep.has(String(r.status)));
}

export class UnlimitedEmailFinder implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Unlimited Email Finder',
		name: 'unlimitedEmailFinder',
		icon: { light: 'file:../../icons/unlimitedemailfinder.svg', dark: 'file:../../icons/unlimitedemailfinder.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Find a work email from a name and a company domain with Unlimited Email Finder, one person or a whole list. Every plan is unlimited; plans differ only in speed.',
		defaults: {
			name: 'Unlimited Email Finder',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'unlimitedEmailFinderApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account', description: 'Plan and speed' },
					{ name: 'Email', value: 'email', description: 'Find the email of one person' },
					{ name: 'List', value: 'list', description: 'Find the emails of many people as one job' },
				],
				default: 'email',
			},
			...accountProperties,
			...emailProperties,
			...listProperties.slice(0, 1),
			...personProperties,
			...listProperties.slice(1),
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;

		if (resource === 'list' && operation === 'find') {
			try {
				return [await findList.call(this, items)];
			} catch (caught) {
				const error = asNodeError(this, caught);
				if (this.continueOnFail()) {
					return [items.map((_, item) => ({ json: { error: error.message }, pairedItem: { item } }))];
				}
				throw error;
			}
		}

		const out: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			try {
				const rows = await runItem.call(this, resource, operation, i);
				for (const json of rows) out.push({ json, pairedItem: { item: i } });
			} catch (caught) {
				const error = asNodeError(this, caught, i);
				if (this.continueOnFail()) {
					out.push({ json: { error: error.message }, pairedItem: { item: i } });
					continue;
				}
				throw error;
			}
		}
		return [out];
	}
}

function personParams(this: IExecuteFunctions, i: number) {
	const format = this.getNodeParameter('nameFormat', i, 'firstLast') as string;
	return readPerson(format, {
		firstName: format === 'fullName' ? undefined : this.getNodeParameter('firstName', i, ''),
		lastName: format === 'fullName' ? undefined : this.getNodeParameter('lastName', i, ''),
		fullName: format === 'fullName' ? this.getNodeParameter('fullName', i, '') : undefined,
		domain: this.getNodeParameter('domain', i, ''),
	});
}

async function runItem(
	this: IExecuteFunctions,
	resource: string,
	operation: string,
	i: number,
): Promise<IDataObject[]> {
	if (resource === 'email' && operation === 'find') {
		const read = personParams.call(this, i);
		if ('missing' in read) throw new NodeOperationError(this.getNode(), read.missing, { itemIndex: i });
		const answer = (await apiRequest.call(this, 'POST', '/api/v1/find', {
			body: read.person as unknown as IDataObject,
		})) as IDataObject;
		const names: IDataObject = {};
		for (const k of ['first_name', 'last_name', 'full_name'] as const) {
			if (read.person[k] !== undefined) names[k] = read.person[k];
		}
		return [{ ...names, ...answer }];
	}
	if (resource === 'list' && operation === 'getJob') {
		const jobId = String(this.getNodeParameter('jobId', i)).trim();
		return [await apiRequest.call(this, 'GET', `/api/v1/jobs/${encodeURIComponent(jobId)}`)];
	}
	if (resource === 'list' && operation === 'getResults') {
		const jobId = String(this.getNodeParameter('jobId', i)).trim();
		const returnAll = this.getNodeParameter('returnAll', i) as boolean;
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const statuses = options.statuses as string[] | undefined;
		const filtered = !!(statuses && statuses.length);
		const limit = returnAll ? undefined : (this.getNodeParameter('limit', i) as number);
		const rows = filterStatuses(await readResults.call(this, jobId, filtered ? undefined : limit), statuses);
		return limit === undefined ? rows : rows.slice(0, limit);
	}
	if (resource === 'account' && operation === 'get') {
		return [await apiRequest.call(this, 'GET', '/api/v1/account')];
	}
	throw new NodeOperationError(this.getNode(), `The operation "${operation}" is not known for "${resource}"`, {
		itemIndex: i,
	});
}

/** List > Find: all input items become one job; optionally waits and returns one item per person. */
async function findList(this: IExecuteFunctions, items: INodeExecutionData[]): Promise<INodeExecutionData[]> {
	const owner = new Map<string, number>();
	const people: PersonInput[] = [];
	let firstMissing = '';
	for (let i = 0; i < items.length; i++) {
		const read = personParams.call(this, i);
		if ('missing' in read) {
			firstMissing ||= `${read.missing} on item ${i + 1}`;
			continue;
		}
		if (owner.has(read.key)) continue;
		owner.set(read.key, i);
		people.push(read.person);
	}
	if (!people.length) {
		throw new NodeOperationError(this.getNode(), 'No people found in the input', {
			description: `Each person needs a first and last name (or a full name) and the company domain. Map the fields of each input item, for example {{ $json.first_name }}.${firstMissing ? ` ${firstMissing}.` : ''}`,
		});
	}
	if (people.length > MAX_JOB_ROWS) {
		throw new NodeOperationError(this.getNode(), `The input has ${people.length} people`, {
			description: 'One list takes up to 100,000 people. Split the input with a Loop Over Items node.',
		});
	}
	const name = String(this.getNodeParameter('name', 0, '') ?? '').trim();
	const wait = this.getNodeParameter('waitForResults', 0, true) as boolean;
	const options = this.getNodeParameter('options', 0, {}) as IDataObject;
	const body: IDataObject = { people: people as unknown as IDataObject[] };
	if (name) body.name = name;
	const job = (await apiRequest.call(this, 'POST', '/api/v1/find/bulk', { body })) as IDataObject;
	if (!wait) return [{ json: job, pairedItem: items.map((_, item) => ({ item })) }];

	const node = this.getNode();
	const later = (jobId: string) =>
		`Read it later with List > Get Job and List > Get Results, job ID ${jobId}.`;
	await waitForJob.call(
		this,
		job,
		{
			maxWaitMs: Number(options.maxWaitMinutes ?? 30) * 60_000,
			pollMs: Math.max(5, Number(options.pollSeconds ?? 10)) * 1000,
		},
		{
			notDone: (jobId) =>
				new NodeOperationError(node, `The list is not done yet (job ${jobId})`, {
					description: `It keeps running in Unlimited Email Finder. ${later(jobId)} Or raise Max Wait.`,
				}),
			failed: (jobId) =>
				new NodeOperationError(node, `The list stopped and could not be finished (job ${jobId})`, {
					description: 'Send the list again. If it stops again, contact Unlimited Email Finder support with the job ID.',
				}),
			waiting: (jobId, reason) =>
				new NodeOperationError(node, `The list is waiting for a plan (job ${jobId}). ${reason}`, {
					description: `Every plan is unlimited and plans differ only in speed. Choose one at ${BILLING_URL}; the list then continues by itself. ${later(jobId)}`,
				}),
		},
	);
	const jobId = String(job.id);
	const rows = filterStatuses(await readResults.call(this, jobId), options.statuses as string[] | undefined);
	return rows.map((json) => ({
		json: { ...json, job_id: jobId },
		pairedItem: {
			item: owner.get(personKey(`${json.first_name ?? ''}${json.last_name ?? ''}`, String(json.domain ?? ''))) ?? 0,
		},
	}));
}

function asNodeError(ctx: IExecuteFunctions, caught: unknown, itemIndex?: number) {
	if (caught instanceof NodeApiError || caught instanceof NodeOperationError) {
		if (itemIndex !== undefined) caught.context.itemIndex = itemIndex;
		return caught;
	}
	return new NodeOperationError(ctx.getNode(), caught as Error, { itemIndex });
}
