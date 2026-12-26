// Loaded with `node --import` before the action, so that no request leaves the machine.
import {HttpClient} from '@actions/http-client'

const {status, body} = JSON.parse(process.env.MOCK_RESPONSE);

// No stable branch exists for the version in the fixture, so the action uses master.
globalThis.fetch = async () => new Response(null, {status: 404});

HttpClient.prototype.get = async (url, headers) => {
    console.log(`GET ${url} ${JSON.stringify(headers)}`);
    return {
        message: {statusCode: status},
        readBody: async () => body,
    };
};
