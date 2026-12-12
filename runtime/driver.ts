import {createInterface} from 'node:readline';
import {database, databaseMethods} from './database.js';
import {handleLine, type Handler, type Inflight} from './rpc.js';
import {extension} from './scope.js';

const handlers = new Map<string, Handler>([
    ['initialize', async () => null],
    // Every request opens its own connection, so there is no session to keep alive.
    ['ping', async () => null],
    ['extension', extension],
    ...[...databaseMethods].map((method): [string, Handler] => [
        method,
        (params, signal) => database(method, params, signal),
    ]),
]);

// Several saved connections share this process, so one slow request must not block the others.
const pending = new Set<Promise<void>>();
const inflight: Inflight = new Map();
for await (const line of createInterface({input: process.stdin, crlfDelay: Infinity})) {
    if (pending.size >= 32) await Promise.race(pending);
    const task = handleLine(line, handlers, inflight).then((response) => {
        if (response) process.stdout.write(response);
    });
    pending.add(task);
    void task.finally(() => pending.delete(task));
}
await Promise.all(pending);
