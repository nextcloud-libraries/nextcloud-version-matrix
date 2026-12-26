import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {describe, test} from 'node:test'
import {fileURLToPath} from 'node:url'

const pathOf = (path) => fileURLToPath(new URL(path, import.meta.url));

const versionCheckUrl = 'https://api.github.com/repos/nextcloud/server/contents/lib/versioncheck.php?ref=master';
const versionCheckCode = '<?php if (PHP_VERSION_ID < 80300) { exit(1); } if (PHP_VERSION_ID >= 80600) { exit(1); }';

async function runAction(response, token = '') {
    const directory = await mkdtemp(join(tmpdir(), 'version-matrix-'));
    const outputFile = join(directory, 'output');
    await writeFile(outputFile, '');
    try {
        const {code, stdout} = await new Promise(resolve => {
            execFile(process.execPath, ['--import', new URL('mock-github.mjs', import.meta.url).href, pathOf('../src/action.mjs')], {
                env: {
                    ...process.env,
                    GITHUB_OUTPUT: outputFile,
                    INPUT_FILENAME: pathOf('fixtures/info.xml'),
                    INPUT_TOKEN: token,
                    MOCK_RESPONSE: JSON.stringify(response),
                },
            }, (error, stdout) => resolve({code: error?.code ?? 0, stdout}));
        });
        return {
            code,
            stdout,
            requests: stdout.match(/^GET .+/gm) ?? [],
            output: await readFile(outputFile, 'utf8'),
        };
    } finally {
        await rm(directory, {recursive: true});
    }
}

describe('download of lib/versioncheck.php', {concurrency: true}, () => {
    test('uses the token to get the PHP versions', async () => {
        const result = await runAction({status: 200, body: versionCheckCode}, 'secret');

        assert.equal(result.code, 0, result.stdout);
        assert.equal(result.requests.length, 1);
        assert.ok(result.requests[0].startsWith(`GET ${versionCheckUrl} `));
        assert.match(result.requests[0], /"Authorization":"Bearer secret"/);
        assert.match(result.output, /\["8\.3","8\.4","8\.5"\]/);
    });

    test('works without a token', async () => {
        const result = await runAction({status: 200, body: versionCheckCode});

        assert.equal(result.code, 0, result.stdout);
        assert.doesNotMatch(result.requests[0], /Authorization/);
    });

    for (const {status, body} of [
        {status: 403, body: 'API rate limit exceeded'},
        {status: 404, body: 'Not Found'},
        {status: 429, body: 'Too Many Requests'},
        {status: 503, body: 'Service Unavailable'},
    ]) {
        test(`fails with the real error when GitHub answers ${status}`, async () => {
            const result = await runAction({status, body});

            assert.equal(result.code, 1, result.stdout);
            assert.equal(result.requests.length, 1);
            assert.ok(result.stdout.includes(`::error::Could not fetch ${versionCheckUrl}: HTTP ${status} ${body}`), result.stdout);
        });
    }
});
