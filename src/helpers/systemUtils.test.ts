import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { cancelMacShutdown } from './systemUtils.js'

// The stub directory is the whole PATH, so the real sudo can never be found.
async function withFakeSudo(script: string | null, run: () => Promise<void>) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-sudo-'))
    const realPath = process.env.PATH
    try {
        if (script !== null) {
            fs.writeFileSync(
                path.join(dir, 'sudo'),
                `#!/bin/sh\necho "$@" > "${dir}/args"\n${script}\n`,
                { mode: 0o755 }
            )
        }
        process.env.PATH = dir
        await run()
        if (script !== null) {
            assert.equal(
                fs.readFileSync(path.join(dir, 'args'), 'utf8'),
                '-n /usr/bin/pkill -u 0 -x shutdown\n'
            )
        }
    } finally {
        process.env.PATH = realPath
        fs.rmSync(dir, { recursive: true, force: true })
    }
}

const skip = process.platform === 'win32' && 'the sudo stub is a shell script'

test('cancelMacShutdown resolves when a shutdown was ended', { skip }, () =>
    withFakeSudo('exit 0', () => cancelMacShutdown())
)

test('cancelMacShutdown reports when nothing is pending', { skip }, () =>
    withFakeSudo('exit 1', () =>
        assert.rejects(cancelMacShutdown(), {
            name: 'CommandError',
            statusCode: 409,
            message: 'No pending shutdown to cancel.',
        })
    )
)

test('cancelMacShutdown reports a sudo refusal and the fix', { skip }, () =>
    withFakeSudo('echo "sudo: a password is required" >&2; exit 1', () =>
        assert.rejects(cancelMacShutdown(), {
            name: 'CommandError',
            statusCode: 500,
            message:
                /a password is required.*NOPASSWD: \/usr\/bin\/pkill -u 0 -x shutdown$/,
        })
    )
)

test('cancelMacShutdown reports when sudo cannot run', { skip }, () =>
    withFakeSudo(null, () =>
        assert.rejects(cancelMacShutdown(), {
            name: 'CommandError',
            statusCode: 500,
            message: /ENOENT/,
        })
    )
)
