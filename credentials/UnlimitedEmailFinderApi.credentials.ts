import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class UnlimitedEmailFinderApi implements ICredentialType {
	name = 'unlimitedEmailFinderApi';

	displayName = 'Unlimited Email Finder API';

	icon: Icon = { light: 'file:../icons/unlimitedemailfinder.svg', dark: 'file:../icons/unlimitedemailfinder.dark.svg' };

	documentationUrl = 'https://unlimitedemailfinder.com/docs';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'uf_...',
			description:
				'Your Unlimited Email Finder API key. Create one in Unlimited Email Finder under API keys (app.unlimitedemailfinder.com/api-keys).',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://app.unlimitedemailfinder.com',
			url: '/api/v1/account',
			method: 'GET',
		},
	};
}
